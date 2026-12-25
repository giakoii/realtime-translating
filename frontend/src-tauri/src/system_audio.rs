//! Captures what an output device is playing, so the other side of an online meeting can be translated.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::State;
use wasapi::{
    initialize_mta, AudioCaptureClient, AudioClient, Device, DeviceEnumerator, Direction,
    SampleType, StreamMode, WasapiError, WaveFormat,
};

const SAMPLE_RATE: usize = 16_000;
const BYTES_PER_SAMPLE: usize = 2;
/// One frame of the page's speech detector, as 16-bit samples.
const FRAME_BYTES: usize = 1536 * BYTES_PER_SAMPLE;
const POLL: Duration = Duration::from_millis(20);
/// Windows sends nothing at all while nothing is playing. Longer gaps than this become silence.
const MAX_GAP: Duration = Duration::from_millis(200);
const DEVICE_CHECK: Duration = Duration::from_secs(1);
/// How often to look for a default device again after losing it, one second apart.
const MAX_REOPENS: u32 = 10;

#[derive(serde::Serialize)]
pub struct OutputDevice {
    id: String,
    name: String,
}

/// The running capture; starting another one replaces it.
#[derive(Default)]
pub struct Running {
    id: u32,
    stop: Arc<AtomicBool>,
}

pub type SharedRunning = Mutex<Running>;

#[tauri::command(async)]
pub fn system_audio_devices() -> Result<Vec<OutputDevice>, String> {
    // A thread of its own, because Windows ties the audio interfaces to how a thread was set up.
    thread::spawn(|| list_devices().map_err(|error| error.to_string()))
        .join()
        .map_err(|_| "Listing the output devices failed".to_string())?
}

/// Sends 16 kHz mono frames until stopped. A text message instead of a frame means the device is gone.
/// Without a device it follows the Windows default. Returns the id that stops this capture.
#[tauri::command(async)]
pub fn system_audio_start(
    device_id: Option<String>,
    on_frame: Channel<InvokeResponseBody>,
    running: State<'_, SharedRunning>,
) -> Result<u32, String> {
    let stop = Arc::new(AtomicBool::new(false));
    let id = {
        let mut current = running.lock().map_err(|error| error.to_string())?;
        current.stop.store(true, Ordering::Relaxed);
        *current = Running {
            id: current.id.wrapping_add(1),
            stop: stop.clone(),
        };
        current.id
    };
    let (ready, opened) = mpsc::channel();
    thread::spawn(move || {
        let source = match Source::open(device_id) {
            Ok(source) => source,
            Err(error) => {
                let _ = ready.send(Err(error.to_string()));
                return;
            }
        };
        let _ = ready.send(Ok(()));
        if let Err(error) = source.run(&stop, &on_frame) {
            eprintln!("System audio stopped: {error}");
            let _ = on_frame.send(InvokeResponseBody::Json("\"lost\"".into()));
        }
    });
    opened
        .recv()
        .map_err(|_| "The audio capture did not start".to_string())??;
    Ok(id)
}

/// Does nothing when a newer capture has already replaced this one.
#[tauri::command]
pub fn system_audio_stop(id: u32, running: State<'_, SharedRunning>) -> Result<(), String> {
    let current = running.lock().map_err(|error| error.to_string())?;
    if current.id == id {
        current.stop.store(true, Ordering::Relaxed);
    }
    Ok(())
}

fn list_devices() -> Result<Vec<OutputDevice>, WasapiError> {
    initialize_mta().ok()?;
    let devices = DeviceEnumerator::new()?.get_device_collection(Direction::Render)?;
    (0..devices.get_nbr_devices()?)
        .map(|index| {
            let device = devices.get_device_at_index(index)?;
            Ok(OutputDevice {
                id: device.get_id()?,
                name: device.get_friendlyname()?,
            })
        })
        .collect()
}

struct Stream {
    device_id: String,
    client: AudioClient,
    reader: AudioCaptureClient,
}

impl Stream {
    fn open(device: &Device) -> Result<Self, WasapiError> {
        let mut client = device.get_iaudioclient()?;
        let format = WaveFormat::new(16, 16, SampleType::Int, SAMPLE_RATE, 1, None);
        // Capturing from an output device is what makes this a loopback stream.
        client.initialize_client(
            &format,
            Direction::Capture,
            StreamMode::PollingShared {
                autoconvert: true,
                buffer_duration_hns: 5_000_000,
            },
            None,
        )?;
        let reader = client.get_audiocaptureclient()?;
        client.start_stream()?;
        Ok(Self {
            device_id: device.get_id()?,
            client,
            reader,
        })
    }

    /// Returns whether anything was playing.
    fn read(&self, into: &mut VecDeque<u8>) -> Result<bool, WasapiError> {
        let before = into.len();
        while self.reader.get_next_packet_size()?.unwrap_or(0) > 0 {
            self.reader.read_from_device_to_deque(into)?;
        }
        Ok(into.len() > before)
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        let _ = self.client.stop_stream();
    }
}

struct Source {
    devices: DeviceEnumerator,
    follows_default: bool,
    stream: Stream,
}

impl Source {
    fn open(device_id: Option<String>) -> Result<Self, WasapiError> {
        initialize_mta().ok()?;
        let devices = DeviceEnumerator::new()?;
        let device = match &device_id {
            Some(id) => devices.get_device(id)?,
            None => devices.get_default_device(Direction::Render)?,
        };
        Ok(Self {
            stream: Stream::open(&device)?,
            devices,
            follows_default: device_id.is_none(),
        })
    }

    fn run(
        mut self,
        stop: &AtomicBool,
        on_frame: &Channel<InvokeResponseBody>,
    ) -> Result<(), WasapiError> {
        let mut frames = Frames::new(Instant::now());
        let mut checked = Instant::now();
        while !stop.load(Ordering::Relaxed) {
            thread::sleep(POLL);
            match self.stream.read(&mut frames.pending) {
                Ok(played) => frames.fill_gap(played, Instant::now()),
                Err(error) if self.follows_default => self.reopen(stop, error)?,
                Err(error) => return Err(error),
            }
            if self.follows_default && checked.elapsed() >= DEVICE_CHECK {
                checked = Instant::now();
                self.follow_default(stop)?;
            }
            while let Some(frame) = frames.next() {
                if on_frame.send(InvokeResponseBody::Raw(frame)).is_err() {
                    return Ok(()); // The page is gone.
                }
            }
        }
        Ok(())
    }

    /// Someone plugged in a headset, for example: capture what they hear now.
    fn follow_default(&mut self, stop: &AtomicBool) -> Result<(), WasapiError> {
        // Without any device for a moment, the current stream fails by itself.
        let Ok(device) = self.devices.get_default_device(Direction::Render) else {
            return Ok(());
        };
        if device.get_id()? == self.stream.device_id {
            return Ok(());
        }
        match Stream::open(&device) {
            Ok(stream) => self.stream = stream,
            Err(error) => self.reopen(stop, error)?,
        }
        Ok(())
    }

    fn reopen(&mut self, stop: &AtomicBool, mut error: WasapiError) -> Result<(), WasapiError> {
        for _ in 0..MAX_REOPENS {
            if stop.load(Ordering::Relaxed) {
                return Ok(());
            }
            let opened = self
                .devices
                .get_default_device(Direction::Render)
                .and_then(|device| Stream::open(&device));
            match opened {
                Ok(stream) => {
                    self.stream = stream;
                    return Ok(());
                }
                Err(failure) => error = failure,
            }
            thread::sleep(DEVICE_CHECK);
        }
        Err(error)
    }
}

/// Cuts the captured bytes into frames and keeps time running while nothing plays,
/// because the speech detector needs to hear the silence after a sentence.
struct Frames {
    pending: VecDeque<u8>,
    filled_until: Instant,
}

impl Frames {
    fn new(now: Instant) -> Self {
        Self {
            pending: VecDeque::new(),
            filled_until: now,
        }
    }

    fn fill_gap(&mut self, played: bool, now: Instant) {
        let gap = now.duration_since(self.filled_until);
        // Once in a gap, every poll adds its share, so frames keep coming evenly.
        if !played {
            if gap < MAX_GAP {
                return;
            }
            let samples = (gap - MAX_GAP).as_micros() as usize * SAMPLE_RATE / 1_000_000;
            let length = self.pending.len() + samples * BYTES_PER_SAMPLE;
            self.pending.resize(length, 0);
            self.filled_until = now - MAX_GAP;
            return;
        }
        self.filled_until = now;
    }

    fn next(&mut self) -> Option<Vec<u8>> {
        (self.pending.len() >= FRAME_BYTES).then(|| self.pending.drain(..FRAME_BYTES).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_keeps_frames_coming_in_real_time() {
        let start = Instant::now();
        let mut frames = Frames::new(start);
        for tick in 1..=150 {
            frames.fill_gap(false, start + POLL * tick);
        }
        let mut count = 0;
        while let Some(frame) = frames.next() {
            assert!(frame.iter().all(|byte| *byte == 0));
            count += 1;
        }
        // 3 seconds less the first 200 ms, in frames of 96 ms.
        assert_eq!(count, 29);
    }

    #[test]
    fn short_gaps_inside_speech_are_not_padded() {
        let start = Instant::now();
        let mut frames = Frames::new(start);
        for tick in 1..=50 {
            let played = tick % 5 == 0;
            if played {
                frames.pending.extend([1u8; 3200]);
            }
            frames.fill_gap(played, start + POLL * tick);
        }
        assert_eq!(frames.pending.len(), 32_000);
        assert!(frames.pending.iter().all(|byte| *byte == 1));
    }

    #[test]
    fn frames_have_the_size_the_page_expects_and_keep_the_rest() {
        let mut frames = Frames::new(Instant::now());
        frames.pending.extend(vec![7u8; FRAME_BYTES + 10]);
        assert_eq!(frames.next().map(|frame| frame.len()), Some(FRAME_BYTES));
        assert!(frames.next().is_none());
        assert_eq!(frames.pending.len(), 10);
    }
}
