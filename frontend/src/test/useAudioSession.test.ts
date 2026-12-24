import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAudioSession } from '../hooks/useAudioSession'

const vadMock = vi.hoisted(() => ({ onSpeechEnd: null as ((audio: Float32Array) => void) | null, failWith: '' }))
vi.mock('../hooks/useVad', () => ({
  useVad: (onSpeechEnd: (audio: Float32Array) => void) => {
    vadMock.onSpeechEnd = onSpeechEnd
    const start = async () => { if (vadMock.failWith) throw new Error(vadMock.failWith) }
    return { start, pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), error: vadMock.failWith }
  },
}))

class FakeWebSocket {
  static OPEN = 1
  static CONNECTING = 0
  static last: FakeWebSocket
  readyState = FakeWebSocket.CONNECTING
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  sent: string[] = []
  constructor() { FakeWebSocket.last = this }
  open() { this.readyState = FakeWebSocket.OPEN; this.onopen?.(new Event('open')) }
  send(value: string) { this.sent.push(value) }
  closeFromServer() { this.readyState = 3; this.onclose?.({} as CloseEvent) }
  close() { this.readyState = 3; this.onclose?.({} as CloseEvent) }
}

const audioFrames = () => FakeWebSocket.last.sent.map((value) => JSON.parse(value)).filter((value) => value.type === 'AUDIO_CHUNK')

describe('useAudioSession close lifecycle', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('finishes visibly if the socket closes before SESSION_CLOSED arrives', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const { result } = renderHook(() => useAudioSession())
    await act(async () => { await result.current.start() })
    act(() => FakeWebSocket.last.open())
    act(() => result.current.end())
    act(() => FakeWebSocket.last.closeFromServer())
    expect(result.current.state).toBe('closed')
    expect(result.current.notice).toContain('ngắt trước')
  })

  it('times out a missing close acknowledgement', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const { result } = renderHook(() => useAudioSession())
    await act(async () => { await result.current.start() })
    act(() => FakeWebSocket.last.open())
    act(() => result.current.end())
    expect(result.current.state).toBe('closing')
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(result.current.state).toBe('closed')
    expect(result.current.notice).toContain('chưa xác nhận')
  })

  it('drops sub-200ms audio and splits speech over the batch limit into ordered chunks', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const { result } = renderHook(() => useAudioSession())
    await act(async () => { await result.current.start() })
    act(() => FakeWebSocket.last.open())
    act(() => {
      vadMock.onSpeechEnd?.(new Float32Array(3_199))
      vadMock.onSpeechEnd?.(new Float32Array(31 * 16_000))
    })
    const frames = audioFrames()
    expect(frames).toHaveLength(2)
    expect(frames.map((frame) => frame.sequenceNumber)).toEqual([0, 1])
    expect(frames.every((frame) => atob(frame.data).length <= 20 * 32_000)).toBe(true)
    expect(Date.parse(frames[1].capturedAt) - Date.parse(frames[0].capturedAt)).toBeGreaterThan(14_000)
  })

  it('sends audio still waiting in a batch before closing the session', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const { result } = renderHook(() => useAudioSession())
    await act(async () => { await result.current.start() })
    act(() => FakeWebSocket.last.open())
    act(() => { vadMock.onSpeechEnd?.(new Float32Array(16_000)) })
    expect(audioFrames()).toHaveLength(0)
    act(() => result.current.end())
    const types = FakeWebSocket.last.sent.map((value) => JSON.parse(value).type)
    expect(types).toEqual(['AUDIO_CHUNK', 'CLOSE_SESSION'])
    act(() => FakeWebSocket.last.closeFromServer())
  })
})

describe('useAudioSession errors and reconnect', () => {
  afterEach(() => { vadMock.failWith = ''; vi.useRealTimers(); vi.unstubAllGlobals() })

  const receive = (frame: object) => FakeWebSocket.last.onmessage?.({ data: JSON.stringify(frame) } as MessageEvent)
  const line = { type: 'TRANSLATION', sessionId: 's', sequenceNumber: 0, originalText: 'こんにちは', translatedText: 'Xin chào', sourceLang: 'ja', targetLang: 'vi', timestamp: '2026-01-01T00:00:00Z' }

  async function startSession() {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const hook = renderHook(() => useAudioSession())
    await act(async () => { await hook.result.current.start() })
    act(() => FakeWebSocket.last.open())
    return hook
  }

  it('keeps subtitles on screen when the connection drops and reconnects', async () => {
    const { result } = await startSession()
    act(() => receive(line))
    const firstSession = result.current.sessionId
    act(() => FakeWebSocket.last.closeFromServer())
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    act(() => FakeWebSocket.last.open())
    expect(result.current.sessionId).not.toBe(firstSession)
    expect(result.current.lines).toHaveLength(1)
    expect(result.current.notice).toContain('kết nối lại')
    expect(result.current.state).toBe('live')
  })

  it('clears subtitles when the user starts a new session', async () => {
    const { result } = await startSession()
    act(() => receive(line))
    await act(async () => { await result.current.start() })
    expect(result.current.lines).toHaveLength(0)
  })

  it('hides a passing error after a while but keeps a fatal one', async () => {
    const { result } = await startSession()
    act(() => receive({ type: 'ERROR', code: 'STT_FAILED', message: 'thử lại', retryable: true }))
    expect(result.current.error).toBe('thử lại')
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(result.current.error).toBe('')
    act(() => receive({ type: 'ERROR', code: 'SESSION_ENDED', message: 'đã kết thúc', retryable: false }))
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(result.current.error).toBe('đã kết thúc')
  })

  it('leaves the microphone reason as the message shown', async () => {
    vadMock.failWith = 'Đã chặn quyền dùng micro.'
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const { result } = renderHook(() => useAudioSession())
    await act(async () => { await result.current.start() })
    expect(result.current.error).toBe('')
    expect(result.current.micError).toBe('Đã chặn quyền dùng micro.')
    expect(result.current.state).toBe('error')
  })
})
