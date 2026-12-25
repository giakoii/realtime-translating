import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReplyPanel } from '../components/ReplyPanel'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function ask(text: string) {
  fireEvent.change(screen.getByLabelText('Ý bạn muốn nói'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Gợi ý tiếng Nhật' }))
}

test('shows Japanese replies with their reading and copies one', async () => {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<unknown>>(async () => ({ ok: true, json: async () => [{ japanese: '確認します。', reading: 'Kakunin shimasu.', note: 'Với đồng nghiệp' }] }))
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(<ReplyPanel sessionId="sess_1" />)
  expect(screen.getByRole('button', { name: 'Gợi ý tiếng Nhật' })).toBeDisabled()
  ask('Để tôi kiểm tra')
  expect(await screen.findByText('Kakunin shimasu.')).toBeInTheDocument()
  expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body))).toEqual({ sessionId: 'sess_1', text: 'Để tôi kiểm tra' })
  fireEvent.click(screen.getByRole('button', { name: 'Sao chép' }))
  expect(await screen.findByRole('button', { name: 'Đã chép' })).toBeInTheDocument()
  expect(writeText).toHaveBeenCalledWith('確認します。')
})

test('keeps what was typed when the service fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
  render(<ReplyPanel sessionId="" />)
  ask('Đồng ý')
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tạo được gợi ý')
  expect(screen.getByLabelText('Ý bạn muốn nói')).toHaveValue('Đồng ý')
})
