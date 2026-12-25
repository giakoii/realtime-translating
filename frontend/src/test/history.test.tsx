import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HistoryPanel } from '../components/HistoryPanel'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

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

test('answers a question and quotes the sentences it is based on', async () => {
  const meeting = { sessionId: 'asked', title: 'Hỏi đáp', startedAt: '2026-01-01T00:00:00Z', totalMessages: 2 }
  const line = { sourceLang: 'ja', targetLang: 'vi', spokenAt: meeting.startedAt }
  let failing = false
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => ({ ok: !(init?.body && failing), json: async () => init?.body ? { answer: 'Thứ Sáu.', sources: [2], truncated: false }
    : url.includes('/transcript') ? [{ ...line, sequenceNumber: 1, originalText: 'はい', translatedText: 'Vâng' }, { ...line, sequenceNumber: 2, originalText: '金曜日', translatedText: 'Đến thứ Sáu' }]
      : url.includes('/summaries') ? [] : { items: [meeting], hasNext: false } }))
  vi.stubGlobal('fetch', fetchMock)
  const { container } = render(<HistoryPanel />)
  fireEvent.click(await screen.findByText('Hỏi đáp'))
  fireEvent.change(await screen.findByLabelText('Câu hỏi về cuộc họp'), { target: { value: 'Hạn khi nào?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }))
  expect(await screen.findByText('Thứ Sáu.')).toBeInTheDocument()
  const quotes = container.querySelectorAll('blockquote')
  expect(quotes).toHaveLength(1)
  expect(quotes[0]).toHaveTextContent('金曜日')
  const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1]!
  expect(url).toContain('/api/sessions/asked/questions')
  expect(JSON.parse(String(init!.body))).toEqual({ question: 'Hạn khi nào?' })
  failing = true
  fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Không trả lời được')
  expect(screen.queryByText('Thứ Sáu.')).not.toBeInTheDocument()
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
