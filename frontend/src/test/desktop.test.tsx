import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DesktopControls } from '../desktop/DesktopControls'
import { Overlay } from '../desktop/Overlay'
import { SystemAudioMonitor } from '../desktop/SystemAudioMonitor'
import { apiUrl } from '../lib/apiUrl'

const shell = vi.hoisted(() => ({
  listeners: new Map<string, Set<(event: { payload: unknown }) => void>>(),
  status: { visible: true, locked: false, shortcuts: true },
  invoked: [] as string[],
  emitted: [] as [string, unknown][],
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string) => { shell.invoked.push(command); return shell.status }),
}))
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(async (name: string, payload?: unknown) => {
    shell.emitted.push([name, payload])
    shell.listeners.get(name)?.forEach(handler => handler({ payload }))
  }),
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    if (!shell.listeners.has(name)) shell.listeners.set(name, new Set())
    shell.listeners.get(name)!.add(handler)
    return () => shell.listeners.get(name)!.delete(handler)
  }),
}))

const line = (sequenceNumber: number) => ({
  type: 'TRANSLATION' as const, sessionId: 'sess_12345678', sequenceNumber,
  originalText: `原文${sequenceNumber}`, translatedText: `Bản dịch ${sequenceNumber}`,
  sourceLang: 'ja', targetLang: 'vi', timestamp: '2026-01-01T00:00:00Z',
})
const send = (name: string, payload: unknown) => act(async () => {
  shell.listeners.get(name)?.forEach(handler => handler({ payload }))
})

beforeEach(() => {
  shell.listeners.clear()
  shell.invoked.length = 0
  shell.emitted.length = 0
  localStorage.clear()
  vi.stubGlobal('__TAURI_INTERNALS__', {})
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('renders nothing and sends nothing in a browser', () => {
  vi.unstubAllGlobals()
  const { container } = render(<DesktopControls state="live" lines={[line(1)]} />)
  expect(container).toBeEmptyDOMElement()
  expect(shell.emitted).toEqual([])
})

test('sends the last lines to the subtitle window, also when it loads late', async () => {
  render(<DesktopControls state="live" lines={[line(1), line(2), line(3), line(4)]} />)
  render(<Overlay />)
  expect(await screen.findByText('Bản dịch 4')).toBeInTheDocument()
  expect(screen.getByText('Bản dịch 2')).toBeInTheDocument()
  expect(screen.queryByText('Bản dịch 1')).not.toBeInTheDocument()
})

test('asks the shell to hide or lock the subtitle window', async () => {
  render(<DesktopControls state="idle" lines={[]} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Ẩn' }))
  fireEvent.click(screen.getByRole('button', { name: 'Khoá (chuột xuyên qua)' }))
  expect(shell.invoked).toEqual(['overlay_status', 'overlay_toggle_visible', 'overlay_toggle_locked'])
})

test('hides its buttons while locked and can hide the original text', async () => {
  render(<Overlay />)
  await send('overlay-content', { state: 'paused', lines: [line(1)] })
  expect(screen.getByText('Tạm dừng')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Gốc' }))
  expect(screen.queryByText('原文1')).not.toBeInTheDocument()
  expect(JSON.parse(localStorage.getItem('lingualive.overlay')!)).toMatchObject({ showOriginal: false })
  await send('overlay-status', { visible: true, locked: true, shortcuts: true })
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('offers the meeting audio only in the desktop app, with a warning once it is on', () => {
  const onSelectDevice = vi.fn()
  const bar = (selectedDeviceId: string) => <SystemAudioMonitor devices={[{ deviceId: 'id-1', label: 'Headset' }]} selectedDeviceId={selectedDeviceId} onSelectDevice={onSelectDevice} state="live" level={0} isSpeaking={false} />
  const { rerender, container } = render(bar(''))
  expect(screen.queryByText(/báo trước cho người tham gia/)).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Thiết bị phát âm thanh cuộc họp'), { target: { value: 'id-1' } })
  expect(onSelectDevice).toHaveBeenCalledWith('id-1')
  rerender(bar('id-1'))
  expect(screen.getByText(/báo trước cho người tham gia/)).toBeInTheDocument()
  vi.unstubAllGlobals()
  rerender(bar(''))
  expect(container).toBeEmptyDOMElement()
})

test('calls the backend directly only from the installed app', () => {
  expect(apiUrl('/api/sessions', { protocol: 'http:', hostname: 'localhost' })).toBe('/api/sessions')
  expect(apiUrl('/api/sessions?page=0', { protocol: 'http:', hostname: 'tauri.localhost' }))
    .toBe('http://localhost:8080/api/sessions?page=0')
})
