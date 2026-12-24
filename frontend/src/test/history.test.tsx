import { afterEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
