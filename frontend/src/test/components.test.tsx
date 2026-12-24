import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MicMonitor } from '../components/MicMonitor'
import { SubtitleList } from '../components/SubtitleList'
import { SummaryPanel } from '../components/SummaryPanel'

describe('transcript and summary', () => {
  it('shows empty transcript hint', () => {
    render(<SubtitleList lines={[]} />)
    expect(screen.getByText('Phụ đề sẽ hiện ở đây')).toBeTruthy()
  })

  it('renders summary and action items', () => {
    render(
      <SummaryPanel
        title="Buổi họp"
        summary="### Kết quả"
        actionItems={[{ who: 'An', what: 'Gửi bản nháp', deadline: 'mai' }]}
        notice="Xong"
      />,
    )
    expect(screen.getByText('Buổi họp')).toBeTruthy()
    expect(screen.getByText('Gửi bản nháp')).toBeTruthy()
  })

  it('renders microphone selector and live speech status', () => {
    const onSelectDevice = vi.fn()
    render(
      <MicMonitor
        devices={[{ deviceId: 'mic-1', label: 'MacBook Pro Microphone' }]}
        selectedDeviceId=""
        onSelectDevice={onSelectDevice}
        state="live"
        micLevel={42}
        isSpeaking={true}
      />,
    )
    expect(screen.getByText('Đang thu giọng nói…')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Thiết bị micro'), { target: { value: 'mic-1' } })
    expect(onSelectDevice).toHaveBeenCalledWith('mic-1')
  })
})
