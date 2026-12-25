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

  it('names the speaker only when it is known', () => {
    const line = { type: 'TRANSLATION' as const, sessionId: 's', originalText: 'はい', translatedText: 'Vâng', sourceLang: 'ja', targetLang: 'vi', timestamp: '2026-01-01T00:00:00Z' }
    render(<SubtitleList lines={[{ ...line, sequenceNumber: 0, speaker: null }, { ...line, sequenceNumber: 1, speaker: 'me' }, { ...line, sequenceNumber: 2, speaker: 'others' }]} />)
    expect(screen.getAllByText('Vâng')).toHaveLength(3)
    expect(screen.getAllByText('Bạn')).toHaveLength(1)
    expect(screen.getAllByText('Người khác')).toHaveLength(1)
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
