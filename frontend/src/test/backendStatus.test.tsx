import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AiSettings } from '../desktop/AiSettings'
import { BackendStatus } from '../desktop/BackendStatus'
import { DEFAULT_SETTINGS, getSettings, saveSettings } from '../lib/settings'

const shell = vi.hoisted(() => ({ invoked: [] as [string, unknown][], reply: (() => undefined) as (command: string) => unknown }))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: unknown) => { shell.invoked.push([command, args]); return shell.reply(command) }),
}))

let reachable: boolean
beforeEach(() => {
  reachable = false
  shell.invoked = []
  shell.reply = () => undefined
  saveSettings(DEFAULT_SETTINGS)
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  vi.stubGlobal('fetch', vi.fn(async () => { if (!reachable) throw new TypeError('refused'); return { ok: true } }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

test('leaves a running backend alone', async () => {
  reachable = true
  render(<BackendStatus onStarted={() => {}} />)
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  expect(shell.invoked).toEqual([])
})

test('starts the backend at the chosen port, says so, and then reloads the page data', async () => {
  saveSettings({ ...DEFAULT_SETTINGS, server: 'http://localhost:8090', provider: 'groq' })
  let finish!: () => void
  shell.reply = () => new Promise<void>(resolve => { finish = resolve })
  const onStarted = vi.fn()
  render(<BackendStatus onStarted={onStarted} />)
  expect(await screen.findByRole('status')).toHaveTextContent('Đang khởi động')
  expect(shell.invoked).toEqual([['backend_start', { port: 8090, provider: 'groq' }]])
  reachable = true
  finish()
  await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('explains why the start failed and can try again', async () => {
  shell.reply = () => Promise.reject({ code: 'exited', log: 'C:/backend.log' })
  render(<BackendStatus onStarted={() => {}} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Xem nhật ký: C:/backend.log')
  shell.reply = () => Promise.reject({ code: 'no-key', log: 'C:/backend.log' })
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Chưa có API key'))
  expect(screen.getByRole('alert')).not.toHaveTextContent('backend.log')
})

test('does not try to start a backend on another machine', async () => {
  saveSettings({ ...DEFAULT_SETTINGS, server: 'https://dich.example.com' })
  render(<BackendStatus onStarted={() => {}} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('https://dich.example.com')
  expect(shell.invoked).toEqual([])
})

test('saves the key in the shell only, then restarts the backend', async () => {
  shell.reply = command => command === 'backend_stop'
  const onSaved = vi.fn()
  render(<AiSettings locked={false} onSaved={onSaved} />)
  expect(screen.queryByLabelText('API key')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Dịch vụ AI'), { target: { value: 'groq' } })
  fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'test-key' } })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu dịch vụ AI' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
  expect(shell.invoked).toEqual([['ai_key_saved', { provider: 'groq' }], ['ai_key_save', { provider: 'groq', key: 'test-key' }], ['backend_stop', undefined]])
  expect(getSettings().provider).toBe('groq')
  expect(JSON.stringify(localStorage)).not.toContain('test-key')
  expect(screen.getByLabelText('API key')).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: 'Xóa key đã lưu' }))
  await waitFor(() => expect(shell.invoked).toContainEqual(['ai_key_save', { provider: 'groq', key: '' }]))
})

test('shows no AI settings in a browser', () => {
  vi.unstubAllGlobals()
  const { container } = render(<AiSettings locked={false} onSaved={() => {}} />)
  expect(container).toBeEmptyDOMElement()
})
