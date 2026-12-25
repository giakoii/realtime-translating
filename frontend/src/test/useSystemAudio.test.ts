import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSystemAudio } from '../desktop/useSystemAudio'

const shell = vi.hoisted(() => ({
  invoked: [] as [string, Record<string, unknown> | undefined][],
  startFails: false,
  send: null as ((message: ArrayBuffer | string) => void) | null,
  frames: [] as Float32Array[],
}))
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class { onmessage = () => {} },
  invoke: vi.fn(async (command: string, args?: Record<string, unknown>) => {
    shell.invoked.push([command, args])
    if (command === 'system_audio_devices') return [{ id: 'id-1', name: 'Headset' }]
    if (command !== 'system_audio_start') return undefined
    if (shell.startFails) throw new Error('device is in use')
    const channel = args!.onFrame as { onmessage: (message: unknown) => void }
    shell.send = (message) => channel.onmessage(message)
    return 7
  }),
}))
vi.mock('@ricky0123/vad-web', () => ({
  AudioNodeVAD: {
    new: async () => ({ start: () => {}, pause: () => {}, destroy: () => {}, processFrame: async (frame: Float32Array) => { shell.frames.push(frame) } }),
  },
}))
const closed = vi.fn(async () => {})

beforeEach(() => {
  Object.assign(shell, { invoked: [], startFails: false, send: null, frames: [] })
  closed.mockClear()
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  vi.stubGlobal('AudioContext', class { close = closed })
})
afterEach(() => vi.unstubAllGlobals())

const commands = () => shell.invoked.map(([command]) => command)
const lastCall = () => shell.invoked[shell.invoked.length - 1]!
function hook(onLost = () => {}) {
  return renderHook(() => useSystemAudio({ onSpeechEnd: () => {}, onSpeechActivity: () => {}, onLost }, 21)).result
}

it('lists devices, turns 16-bit frames into samples and stops the capture it started', async () => {
  const result = hook()
  await waitFor(() => expect(result.current.devices).toEqual([{ deviceId: 'id-1', label: 'Headset' }]))
  await act(async () => { expect(await result.current.start('id-1')).toBe(true) })
  expect(lastCall()[1]).toMatchObject({ deviceId: 'id-1' })
  shell.send!(new Int16Array([0, 16384, -32768]).buffer)
  await waitFor(() => expect(shell.frames).toEqual([new Float32Array([0, 0.5, -1])]))
  act(() => result.current.stop())
  expect(lastCall()).toEqual(['system_audio_stop', { id: 7 }])
  expect(closed).toHaveBeenCalledTimes(1)
})

it('reports a lost device once and stops', async () => {
  const onLost = vi.fn()
  const result = hook(onLost)
  await act(async () => { await result.current.start() })
  act(() => { shell.send!('lost'); shell.send!('lost') })
  expect(onLost).toHaveBeenCalledTimes(1)
  expect(commands().filter((command) => command === 'system_audio_stop')).toHaveLength(1)
})

it('releases everything when the capture cannot start', async () => {
  shell.startFails = true
  const result = hook()
  await act(async () => { await expect(result.current.start()).rejects.toThrow('in use') })
  expect(closed).toHaveBeenCalledTimes(1)
  expect(commands()).not.toContain('system_audio_stop')
})

it('asks the shell for nothing in a browser', () => {
  vi.stubGlobal('__TAURI_INTERNALS__', undefined)
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
  hook()
  expect(commands()).toEqual([])
})
