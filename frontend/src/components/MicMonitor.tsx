import type { AudioInputDevice } from '../hooks/useVad'
import type { SessionState } from '../hooks/useAudioSession'

interface MicMonitorProps {
  devices: AudioInputDevice[]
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
    <div className="mic-bar">
      <label className="mic-select-wrap">
        <span>Micro</span>
        <select
          aria-label="Thiết bị micro"
          value={selectedDeviceId}
          onChange={(e) => onSelectDevice(e.target.value)}
          disabled={disabled}
        >
          <option value="">Mặc định trình duyệt</option>
          {devices.map((device) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label}
            </option>
          ))}
        </select>
      </label>
      <div className="mic-meter-wrap">
        <div className="mic-meter" role="progressbar" aria-label="Mức âm lượng micro" aria-valuenow={micLevel} aria-valuemin={0} aria-valuemax={100}>
          <div className={`mic-meter-fill ${isSpeaking ? 'speaking' : ''}`} style={{ width: `${micLevel}%` }} />
        </div>
        <span className={`mic-hint ${isSpeaking ? 'speaking' : ''}`}>{statusText}</span>
      </div>
    </div>
  )
}
