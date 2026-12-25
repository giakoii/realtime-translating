import { useEffect, useState } from 'react'
import { Channel, invoke } from '@tauri-apps/api/core'
import { AudioNodeVAD } from '@ricky0123/vad-web'
import { useSpeechDetection, type OpenDetector, type SpeechHandlers } from '../hooks/useSpeechDetection'
import type { AudioDevice } from '../hooks/useVad'
import { isDesktop } from './messages'

function samplesOf(pcm16: ArrayBuffer): Float32Array {
  return Float32Array.from(new Int16Array(pcm16), sample => sample / 32768)
}

/** Without a device, the shell follows the Windows default. */
const openSystemAudio: OpenDetector = async (options, deviceId, onLost) => {
  const context = new AudioContext()
  let detector: AudioNodeVAD | undefined
  let id: number | undefined
  const destroy = () => {
    detector?.pause()
    detector?.destroy()
    if (id !== undefined) void invoke('system_audio_stop', { id })
    void context.close()
  }
  try {
    const vad = detector = await AudioNodeVAD.new(context, options)
    let processed = Promise.resolve()
    const onFrame = new Channel<ArrayBuffer | string>()
    onFrame.onmessage = message => {
      if (typeof message === 'string') onLost()
      // One at a time: the detector depends on the order. The frames are already the size it expects.
      else processed = processed.then(() => vad.processFrame(samplesOf(message))).catch(error => console.error('Meeting audio frame failed', error))
    }
    id = await invoke<number>('system_audio_start', { deviceId, onFrame })
    return { start: vad.start, pause: vad.pause, destroy }
  } catch (error) {
    destroy()
    throw error
  }
}

/** Finds speech in what the computer plays: the other side of an online meeting. */
export function useSystemAudio(handlers: SpeechHandlers, maxSpeechSeconds: number) {
  const detection = useSpeechDetection(openSystemAudio, handlers, maxSpeechSeconds)
  const [devices, setDevices] = useState<AudioDevice[]>([])

  useEffect(() => {
    if (!isDesktop()) return
    const refresh = () => {
      invoke<{ id: string; name: string }[]>('system_audio_devices')
        .then(found => setDevices(found.map(({ id, name }) => ({ deviceId: id, label: name }))))
        .catch(error => console.error('Cannot list the output devices', error))
    }
    refresh()
    navigator.mediaDevices?.addEventListener('devicechange', refresh)
    return () => navigator.mediaDevices?.removeEventListener('devicechange', refresh)
  }, [])

  return { ...detection, devices }
}
