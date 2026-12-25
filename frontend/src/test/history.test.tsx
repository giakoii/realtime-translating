import { afterEach, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HistoryPanel } from '../components/HistoryPanel'

afterEach(() => vi.unstubAllGlobals())

test('loads a meeting transcript and summary with action items', async () => {
  const meeting = { sessionId: 'session-123', title: 'Họp', startedAt: '2026-01-01T00:00:00Z', totalMessages: 1 }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => {
    if (url.includes('/transcript')) return [{ sequenceNumber: 1, originalText: 'こんにちは', translatedText: 'Xin chào', sourceLang: 'ja', targetLang: 'vi', spokenAt: meeting.startedAt }]
    if (url.includes('/summaries')) return [{ content: 'Bản tóm tắt', actionItems: '[{"who":"Lan","what":"Kiểm tra","deadline":null}]', generatedAt: meeting.startedAt }]
    return { items: [meeting], hasNext: false }
  } })))
  render(<HistoryPanel />)
  fireEvent.click(await screen.findByText('Họp'))
  expect(await screen.findByText('こんにちは')).toBeInTheDocument()
  expect(screen.getByText('Xin chào')).toBeInTheDocument()
  expect(screen.getByText('Kiểm tra — Lan')).toBeInTheDocument()
  fireEvent.click(screen.getByText('← Danh sách'))
  await waitFor(() => expect(screen.getByText('Họp')).toBeInTheDocument())
})

test('can show only the marked sentences', async () => {
  const meeting = { sessionId: 'marked', title: 'Có đánh dấu', startedAt: '2026-01-01T00:00:00Z', totalMessages: 2 }
  const line = { translatedText: 'dịch', sourceLang: 'ja', targetLang: 'vi', spokenAt: meeting.startedAt }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => url.includes('/transcript')
    ? [{ ...line, sequenceNumber: 1, originalText: '普通', important: false }, { ...line, sequenceNumber: 2, originalText: '重要', important: true }]
    : url.includes('/summaries') ? [] : { items: [meeting], hasNext: false } })))
  render(<HistoryPanel />)
  fireEvent.click(await screen.findByText('Có đánh dấu'))
  fireEvent.click(await screen.findByLabelText(/Chỉ hiện câu đã đánh dấu/))
  expect(screen.getByText('重要')).toBeInTheDocument()
  expect(screen.queryByText('普通')).not.toBeInTheDocument()
})

test('reloads the list when the refresh key changes and drops an old error', async () => {
  let items: object[] = []
  let failing = true
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: !failing, json: async () => ({ items, hasNext: false }) })))
  const { rerender } = render(<HistoryPanel refreshKey="live" />)
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  failing = false
  items = [{ sessionId: 'session-456', title: 'Họp mới', startedAt: '2026-01-01T00:00:00Z', totalMessages: 2 }]
  rerender(<HistoryPanel refreshKey="closed" />)
  expect(await screen.findByText('Họp mới')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('shows the meeting clicked last when an earlier one loads slowly', async () => {
  const items = ['A', 'B'].map(id => ({ sessionId: id, title: `Họp ${id}`, startedAt: '2026-01-01T00:00:00Z', totalMessages: 1 }))
  let finishSlow!: () => void
  const slow = new Promise<void>(resolve => { finishSlow = resolve })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/A/')) await slow
    return { ok: true, json: async () => url.includes('?page') ? { items, hasNext: false } : [] }
  }))
  render(<HistoryPanel />)
  fireEvent.click(await screen.findByText('Họp A'))
  fireEvent.click(screen.getByText('Họp B'))
  expect(await screen.findByText('← Danh sách')).toBeInTheDocument()
  await act(async () => { finishSlow(); await slow; await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(screen.getAllByText('Họp B').length).toBeGreaterThan(0)
  expect(screen.queryByText('Họp A')).not.toBeInTheDocument()
})
