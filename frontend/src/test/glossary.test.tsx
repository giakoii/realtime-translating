import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GlossaryPanel } from '../components/GlossaryPanel'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const tanaka = { id: 'id-1', japanese: '田中', vietnamese: 'Tanaka' }

function serve(reply: (method: string, url: string) => { status: number; body?: unknown }) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const { status, body } = reply(init?.method ?? 'GET', url)
    return { ok: status < 300, status, json: async () => body }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function type(japanese: string, vietnamese: string) {
  fireEvent.change(screen.getByLabelText('Tiếng Nhật'), { target: { value: japanese } })
  fireEvent.change(screen.getByLabelText('Tiếng Việt'), { target: { value: vietnamese } })
}

test('loads when opened, then adds and removes a term', async () => {
  const fetchMock = serve(method => method === 'GET' ? { status: 200, body: [] } : method === 'POST' ? { status: 201, body: tanaka } : { status: 204 })
  render(<GlossaryPanel />)
  expect(fetchMock).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Mở' }))
  expect(await screen.findByText('Chưa có thuật ngữ nào.')).toBeInTheDocument()

  type('田中', ' ')
  expect(screen.getByRole('button', { name: 'Thêm' })).toBeDisabled()
  type('田中', 'Tanaka')
  fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))
  expect(await screen.findByText('Tanaka')).toBeInTheDocument()
  expect(JSON.parse(String(fetchMock.mock.calls[1]![1]!.body))).toEqual({ japanese: '田中', vietnamese: 'Tanaka' })
  expect(screen.getByLabelText('Tiếng Nhật')).toHaveValue('')

  fireEvent.click(screen.getByRole('button', { name: 'Xóa 田中' }))
  await waitFor(() => expect(screen.queryByText('Tanaka')).not.toBeInTheDocument())
  expect(fetchMock.mock.calls[2]![0]).toBe('/api/glossary/id-1')
})

test('keeps what was typed when the term already exists', async () => {
  serve(method => method === 'GET' ? { status: 200, body: [tanaka] } : { status: 409 })
  render(<GlossaryPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Mở' }))
  await screen.findByText('Tanaka')
  type('田中', 'Điền Trung')
  fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('đã có trong từ điển')
  expect(screen.getByLabelText('Tiếng Việt')).toHaveValue('Điền Trung')
})

test('keeps the term when removing fails and hides the form when the glossary is full', async () => {
  const full = Array.from({ length: 100 }, (_, index) => ({ id: String(index), japanese: `語${index}`, vietnamese: `từ ${index}` }))
  serve(method => method === 'GET' ? { status: 200, body: full } : { status: 500 })
  render(<GlossaryPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Mở' }))
  expect(await screen.findByText(/đã đủ 100 cặp/)).toBeInTheDocument()
  expect(screen.queryByLabelText('Tiếng Nhật')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Xóa 語0' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Không thể xóa')
  expect(screen.getByText('từ 0')).toBeInTheDocument()
})

test('reports a failed load and tries again when reopened', async () => {
  let failing = true
  serve(() => failing ? { status: 500 } : { status: 200, body: [tanaka] })
  render(<GlossaryPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Mở' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Không thể tải từ điển')
  failing = false
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
  fireEvent.click(screen.getByRole('button', { name: 'Mở' }))
  expect(await screen.findByText('Tanaka')).toBeInTheDocument()
})
