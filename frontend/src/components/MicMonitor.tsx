import type { AudioDevice } from '../hooks/useVad'
import type { SessionState } from '../hooks/useAudioSession'
import { AudioSourceBar } from './AudioSourceBar'

interface MicMonitorProps {
  devices: AudioDevice[]
  selectedDeviceId: string
  onSelectDevice: (deviceId: string) => void
  state: SessionState
  micLevel: number
  isSpeaking: boolean
}

export function MicMonitor({ devices, selectedDeviceId, onSelectDevice, state, micLevel, isSpeaking }: MicMonitorProps) {
  const disabled = state === 'connecting' || state === 'closing'
  const statusText = state === 'live'
    ? isSpeaking
      ? 'Đang thu giọng nói…'
      : micLevel > 2
        ? 'Có tín hiệu âm thanh'
        : 'Đang chờ giọng nói…'
    : state === 'paused'
      ? 'Micro đang tạm dừng'
      : 'Chọn micro trước khi bắt đầu'

  return (
    <AudioSourceBar label="Micro" selectLabel="Thiết bị micro" value={selectedDeviceId} onChange={onSelectDevice} disabled={disabled} level={micLevel} isSpeaking={isSpeaking} status={statusText}>
      <option value="">Mặc định trình duyệt</option>
      {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
    </AudioSourceBar>
  )
}
