import { useCallback, useEffect, useRef, useState } from 'react'
import { MicVAD } from '@ricky0123/vad-web'
import { SAMPLE_RATE } from '../lib/audioBatcher'

export interface AudioInputDevice {
  deviceId: string
  label: string
}

const ortModuleUrl = new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs', import.meta.url).href
const ortWasmUrl = new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm', import.meta.url).href

function computeMicLevel(frame?: Float32Array): number {
  if (!frame || frame.length === 0) return 0
  let sumSquares = 0
  for (let i = 0; i < frame.length; i++) {
    const sample = frame[i] ?? 0
    sumSquares += sample * sample
  }
  const rms = Math.sqrt(sumSquares / frame.length)
  return Math.min(100, Math.round(Math.sqrt(rms) * 220))
}

async function listAudioInputs(): Promise<AudioInputDevice[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return []
  try {
    const all = await navigator.mediaDevices.enumerateDevices()
    return all
      .filter((device) => device.kind === 'audioinput' && device.deviceId)
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Micro ${index + 1}`,
      }))
  } catch {
    return []
  }
}

/** `onSpeechEnd` also gets the part spoken so far when the microphone is paused or stopped, and every `maxSpeechSeconds`. */
export function useVad(onSpeechEnd: (audio: Float32Array) => void, onSpeechActivity: (speaking: boolean) => void, maxSpeechSeconds: number) {
  const cb = useRef(onSpeechEnd); cb.current = onSpeechEnd
  const activity = useRef(onSpeechActivity); activity.current = onSpeechActivity
  const vad = useRef<Awaited<ReturnType<typeof MicVAD.new>> | null>(null)
  const generation = useRef(0)
  const [error, setError] = useState('')
  const [devices, setDevices] = useState<AudioInputDevice[]>([])
  const [micLevel, setMicLevel] = useState(0)
  const [isSpeaking, setIsSpeaking] = useState(false)

  const refreshDevices = useCallback(async () => {
    setDevices(await listAudioInputs())
  }, [])

  useEffect(() => {
    void refreshDevices()
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return
    const handleDeviceChange = () => { void refreshDevices() }
    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange)
    return () => navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange)
  }, [refreshDevices])

  /** Resolves to false when stopped or started again before the microphone was ready. */
  const start = useCallback(async (deviceId?: string): Promise<boolean> => {
    setError('')
    setMicLevel(0)
    setIsSpeaking(false)
    const ownGeneration = ++generation.current
    let speechSamples: number | null = null // Length of the speech in progress.
    try {
      const instance = await MicVAD.new({
        additionalAudioConstraints: deviceId ? { deviceId: { exact: deviceId } } : undefined,
        positiveSpeechThreshold: 0.65,
        negativeSpeechThreshold: 0.45,
        minSpeechFrames: 5,
        submitUserSpeechOnPause: true,
        onFrameProcessed: (_probs, frame) => {
          if (ownGeneration !== generation.current) return
          setMicLevel(computeMicLevel(frame))
          if (speechSamples === null) return
          speechSamples += frame.length
          if (speechSamples >= maxSpeechSeconds * SAMPLE_RATE) {
            // Someone talking without a break would otherwise get no subtitles until they stop.
            instance.pause()
            instance.start()
          }
        },
        onSpeechStart: () => {
          if (ownGeneration !== generation.current) return
          speechSamples = 0
          setIsSpeaking(true)
          activity.current(true)
        },
        onVADMisfire: () => {
          if (ownGeneration !== generation.current) return
          speechSamples = null
          setIsSpeaking(false)
          activity.current(false)
        },
        onSpeechEnd: (audio) => {
          if (ownGeneration !== generation.current) return
          speechSamples = null
          setIsSpeaking(false)
          cb.current(audio)
        },
        modelURL: '/vad/silero_vad.onnx',
        workletURL: '/vad/vad.worklet.bundle.min.js',
        ortConfig: (runtime) => {
          runtime.env.wasm.wasmPaths = { mjs: ortModuleUrl, wasm: ortWasmUrl }
        },
      })
      if (ownGeneration !== generation.current) { instance.destroy(); return false }
      vad.current = instance
      instance.start()
      void refreshDevices()
      return true
    } catch (e) {
      if (ownGeneration !== generation.current) return false
      const name = e instanceof Error ? e.name : ''
      setError(name === 'NotAllowedError' ? 'Đã chặn quyền dùng micro. Hãy cho phép micro trong trình duyệt.' : name === 'NotFoundError' ? 'Không tìm thấy micro trên thiết bị.' : `Không thể khởi động micro: ${e instanceof Error ? e.message : 'lỗi không xác định'}`)
      throw e
    }
  }, [maxSpeechSeconds, refreshDevices])

  const pause = useCallback(() => {
    vad.current?.pause()
    setIsSpeaking(false)
    setMicLevel(0)
  }, [])

  const resume = useCallback(() => vad.current?.start(), [])

  const stop = useCallback(() => {
    vad.current?.destroy() // First, so the speech in progress is still handed over.
    generation.current++
    vad.current = null
    setIsSpeaking(false)
    setMicLevel(0)
  }, [])

  useEffect(() => () => { generation.current++; vad.current?.destroy() }, [])

  return { start, pause, resume, stop, error, devices, refreshDevices, micLevel, isSpeaking }
}
