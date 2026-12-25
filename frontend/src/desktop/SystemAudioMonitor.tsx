import { AudioSourceBar } from '../components/AudioSourceBar'
import { DEFAULT_SYSTEM_DEVICE, type SessionState } from '../hooks/useAudioSession'
import type { AudioDevice } from '../hooks/useVad'
import { isDesktop } from './messages'

interface SystemAudioMonitorProps {
  devices: AudioDevice[]
  selectedDeviceId: string
  onSelectDevice: (deviceId: string) => void
  state: SessionState
  level: number
  isSpeaking: boolean
}

function statusText(state: SessionState, level: number, isSpeaking: boolean): string {
  if (state === 'paused') return 'Đang tạm dừng'
  if (state !== 'live') return 'Sẽ thu khi bắt đầu phiên'
  if (isSpeaking) return 'Có người đang nói…'
  return level > 2 ? 'Có tín hiệu âm thanh' : 'Đang chờ âm thanh…'
}

/** Desktop app only: chooses the device that plays the other side of an online meeting. */
export function SystemAudioMonitor({ devices, selectedDeviceId, onSelectDevice, state, level, isSpeaking }: SystemAudioMonitorProps) {
  if (!isDesktop()) return null
  return (
    <>
      <AudioSourceBar label="Âm thanh cuộc họp" selectLabel="Thiết bị phát âm thanh cuộc họp" value={selectedDeviceId} onChange={onSelectDevice}
        disabled={state === 'connecting' || state === 'closing'} level={level} isSpeaking={isSpeaking}
        status={selectedDeviceId ? statusText(state, level, isSpeaking) : 'Đang tắt'}>
        <option value="">Tắt</option>
        <option value={DEFAULT_SYSTEM_DEVICE}>Loa/tai nghe mặc định của Windows</option>
        {devices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
      </AudioSourceBar>
      {selectedDeviceId && <p className="system-audio-hint">Mọi âm thanh máy đang phát đều được dịch và gửi tới dịch vụ AI. Hãy báo trước cho người tham gia, và đeo tai nghe để micro không thu lại tiếng loa.</p>}
    </>
  )
}
