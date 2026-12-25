import { useCallback, useEffect, useState } from 'react'
import { MicVAD } from '@ricky0123/vad-web'
import { useSpeechDetection, type OpenDetector } from './useSpeechDetection'

export interface AudioDevice {
  deviceId: string
  label: string
}

async function listAudioInputs(): Promise<AudioDevice[]> {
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

const openMicrophone: OpenDetector = (options, deviceId) =>
  MicVAD.new({ ...options, additionalAudioConstraints: deviceId ? { deviceId: { exact: deviceId } } : undefined })

function microphoneError(e: unknown): string {
  const name = e instanceof Error ? e.name : ''
  if (name === 'NotAllowedError') return 'Đã chặn quyền dùng micro. Hãy cho phép micro trong trình duyệt.'
  if (name === 'NotFoundError') return 'Không tìm thấy micro trên thiết bị.'
  return `Không thể khởi động micro: ${e instanceof Error ? e.message : 'lỗi không xác định'}`
}

/** Finds speech in the microphone. */
export function useVad(onSpeechEnd: (audio: Float32Array) => void, onSpeechActivity: (speaking: boolean) => void, maxSpeechSeconds: number) {
  const { start: startDetection, pause, resume, stop, level, isSpeaking } = useSpeechDetection(openMicrophone, { onSpeechEnd, onSpeechActivity }, maxSpeechSeconds)
  const [error, setError] = useState('')
  const [devices, setDevices] = useState<AudioDevice[]>([])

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
    try {
      const started = await startDetection(deviceId)
      if (started) void refreshDevices() // Names are hidden until the microphone is allowed.
      return started
    } catch (e) {
      setError(microphoneError(e))
      throw e
    }
  }, [refreshDevices, startDetection])

  return { start, pause, resume, stop, error, devices, micLevel: level, isSpeaking }
}
