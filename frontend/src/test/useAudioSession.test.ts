import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SpeechHandlers } from '../hooks/useSpeechDetection'
import { useAudioSession } from '../hooks/useAudioSession'

const vadMock = vi.hoisted(() => ({
  onSpeechEnd: null as ((audio: Float32Array) => void) | null,
  failWith: '',
  starts: 0,
  /** Speech in progress, handed over by pause and stop like the real hook does. */
  speaking: null as Float32Array | null,
  /** Holds back start() until released; resolves to false once stopped. */
  gate: null as Promise<void> | null,
  generation: 0,
}))
vi.mock('../hooks/useVad', () => ({
  useVad: (onSpeechEnd: (audio: Float32Array) => void) => {
    vadMock.onSpeechEnd = onSpeechEnd
    const start = async () => {
      const own = ++vadMock.generation
      vadMock.starts++
      await vadMock.gate
      if (vadMock.failWith) throw new Error(vadMock.failWith)
      return own === vadMock.generation
    }
    const handOver = () => { const audio = vadMock.speaking; vadMock.speaking = null; if (audio) onSpeechEnd(audio) }
    const stop = () => { handOver(); vadMock.generation++ }
    return { start, pause: handOver, resume: vi.fn(), stop, error: vadMock.failWith }
  },
}))

const systemMock = vi.hoisted(() => ({
  handlers: null as SpeechHandlers | null,
  failWith: '',
  started: [] as (string | undefined)[],
  calls: [] as string[],
  speaking: null as Float32Array | null,
}))
vi.mock('../desktop/useSystemAudio', () => ({
  useSystemAudio: (handlers: SpeechHandlers) => {
    systemMock.handlers = handlers
    const handOver = () => { const audio = systemMock.speaking; systemMock.speaking = null; if (audio) handlers.onSpeechEnd(audio) }
    return {
      start: async (deviceId?: string) => {
        systemMock.started.push(deviceId)
        if (systemMock.failWith) throw new Error(systemMock.failWith)
        return true
      },
      pause: () => { systemMock.calls.push('pause'); handOver() },
      resume: () => { systemMock.calls.push('resume') },
      stop: () => { systemMock.calls.push('stop'); handOver() },
      level: 0, isSpeaking: false, devices: [],
    }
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
    act(() => result.current.pause()) // Sends the rest without waiting for the pause between sentences.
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

describe('useAudioSession microphone', () => {
  afterEach(() => { vadMock.failWith = ''; vadMock.gate = null; vadMock.speaking = null; vi.unstubAllGlobals() })

  async function live() {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const hook = renderHook(() => useAudioSession())
    await act(async () => { await hook.result.current.start() })
    act(() => FakeWebSocket.last.open())
    return hook
  }

  it.each(['pause', 'end'] as const)('sends the sentence in progress on %s', async (action) => {
    const { result } = await live()
    vadMock.speaking = new Float32Array(16_000)
    act(() => result.current[action]())
    expect(audioFrames()).toHaveLength(1)
    expect(JSON.parse(FakeWebSocket.last.sent[0]!).type).toBe('AUDIO_CHUNK')
  })

  it('pauses when the chosen device cannot start, and resume tries again', async () => {
    const { result } = await live()
    vadMock.failWith = 'busy'
    await act(async () => { await result.current.selectDevice('bad') })
    expect(result.current.state).toBe('paused')
    await act(async () => { await result.current.resume() })
    expect(result.current.state).toBe('paused')
    vadMock.failWith = ''
    await act(async () => { await result.current.resume() })
    expect(result.current.state).toBe('live')
    act(() => vadMock.onSpeechEnd?.(new Float32Array(16_000)))
    act(() => result.current.pause())
    expect(audioFrames()).toHaveLength(1)
  })

  it('leaves the microphone off after ending while it was starting', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    let release!: () => void
    vadMock.gate = new Promise((resolve) => { release = resolve })
    const { result } = renderHook(() => useAudioSession())
    let started!: Promise<void>
    act(() => { started = result.current.start() })
    act(() => result.current.end())
    await act(async () => { release(); await started })
    const starts = vadMock.starts
    await act(async () => { await result.current.selectDevice('other') })
    expect(vadMock.starts).toBe(starts)
    expect(result.current.state).toBe('closed')
  })

  it('shows no connection after the microphone is refused', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    let release!: () => void
    vadMock.gate = new Promise((resolve) => { release = resolve })
    vadMock.failWith = 'denied'
    const { result } = renderHook(() => useAudioSession())
    let started!: Promise<void>
    act(() => { started = result.current.start() })
    act(() => FakeWebSocket.last.open())
    await act(async () => { release(); await started })
    expect(result.current.state).toBe('error')
    expect(result.current.connected).toBe(false)
  })
})

describe('useAudioSession meeting audio', () => {
  const second = () => new Float32Array(16_000)
  afterEach(() => {
    vadMock.failWith = ''
    vadMock.speaking = null
    Object.assign(systemMock, { failWith: '', started: [], calls: [], speaking: null })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  async function live(deviceId: string) {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const hook = renderHook(() => useAudioSession())
    await act(async () => { await hook.result.current.systemAudio.onSelectDevice(deviceId) })
    await act(async () => { await hook.result.current.start() })
    act(() => FakeWebSocket.last.open())
    return hook
  }

  it('is off by default and then sends no speaker', async () => {
    const { result } = await live('')
    act(() => vadMock.onSpeechEnd?.(second()))
    act(() => result.current.pause())
    expect(systemMock.started).toEqual([])
    expect(audioFrames()).toHaveLength(1)
    expect(audioFrames()[0]).not.toHaveProperty('speaker')
  })

  it.each(['pause', 'end'] as const)('sends both sides apart, with the sentences in progress, on %s', async (action) => {
    const { result } = await live('default')
    expect(systemMock.started).toEqual([undefined])
    vadMock.speaking = second()
    systemMock.speaking = second()
    act(() => result.current[action]())
    expect(audioFrames().map((frame) => [frame.sequenceNumber, frame.speaker])).toEqual([[0, 'me'], [1, 'others']])
  })

  it('pauses, resumes and stops together with the microphone', async () => {
    const { result } = await live('headset')
    expect(systemMock.started).toEqual(['headset'])
    act(() => result.current.pause())
    act(() => systemMock.handlers!.onSpeechEnd(second()))
    await act(async () => { await result.current.resume() })
    expect(result.current.state).toBe('live')
    expect(audioFrames()).toHaveLength(0)
    act(() => result.current.end())
    expect(systemMock.calls).toEqual(['stop', 'pause', 'resume', 'stop'])
  })

  it('can be turned on and off during a session', async () => {
    const { result } = await live('')
    await act(async () => { await result.current.systemAudio.onSelectDevice('default') })
    act(() => systemMock.handlers!.onSpeechEnd(second()))
    await act(async () => { await result.current.systemAudio.onSelectDevice('') })
    expect(audioFrames().map((frame) => frame.speaker)).toEqual(['others'])
    expect(result.current.state).toBe('live')
  })

  it('marks a sentence at once and takes it back when the server could not', async () => {
    const { result } = await live('')
    const receive = (frame: object) => act(() => FakeWebSocket.last.onmessage?.({ data: JSON.stringify(frame) } as MessageEvent))
    receive({ type: 'TRANSLATION', sessionId: result.current.sessionId, sequenceNumber: 4, originalText: 'はい', translatedText: 'Vâng', sourceLang: 'ja', targetLang: 'vi', timestamp: '2026-01-01T00:00:00Z' })
    act(() => result.current.markImportant(4, true))
    expect(result.current.lines[0]!.important).toBe(true)
    expect(JSON.parse(FakeWebSocket.last.sent[FakeWebSocket.last.sent.length - 1]!)).toEqual({ type: 'MARK_IMPORTANT', sessionId: result.current.sessionId, sequenceNumber: 4, important: true })
    receive({ type: 'ERROR', code: 'MARK_FAILED', message: '', retryable: true, sequenceNumber: 4 })
    expect(result.current.lines[0]!.important).toBe(false)
    expect(result.current.error).toContain('Không đánh dấu được')
  })

  it('goes on with the microphone when the meeting audio fails', async () => {
    systemMock.failWith = 'in use'
    const { result } = await live('default')
    expect(result.current.state).toBe('live')
    expect(result.current.systemAudio.selectedDeviceId).toBe('')
    expect(result.current.error).toContain('âm thanh cuộc họp')
    act(() => vadMock.onSpeechEnd?.(second()))
    act(() => result.current.pause())
    expect(audioFrames()[0]).not.toHaveProperty('speaker')
  })

  it('goes on with the meeting audio when the microphone fails, and pauses once that is lost too', async () => {
    vadMock.failWith = 'denied'
    const { result } = await live('default')
    expect(result.current.state).toBe('live')
    act(() => systemMock.handlers!.onLost?.())
    expect(result.current.state).toBe('paused')
    expect(result.current.systemAudio.selectedDeviceId).toBe('')
    expect(result.current.error).toContain('mất thiết bị')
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
    act(() => receive({ type: 'ERROR', code: 'STT_FAILED', message: 'Speech transcription failed.', retryable: true }))
    expect(result.current.error).toBe('Không nhận dạng được câu vừa rồi. Hãy nói lại.')
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(result.current.error).toBe('')
    act(() => receive({ type: 'ERROR', code: 'SESSION_ENDED', message: 'đã kết thúc', retryable: false }))
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(result.current.error).toBe('Phiên này đã kết thúc.')
  })

  it('waits one second again after each successful reconnect', async () => {
    const { result } = await startSession()
    for (let i = 0; i < 4; i++) {
      const dropped = FakeWebSocket.last
      act(() => dropped.closeFromServer())
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(FakeWebSocket.last).not.toBe(dropped)
      act(() => FakeWebSocket.last.open())
    }
    expect(result.current.state).toBe('live')
  })

  it('says so when the server could not save the whole meeting', async () => {
    const { result } = await startSession()
    act(() => receive({ type: 'SESSION_CLOSED', sessionId: 's', totalMessages: 5, persisted: false }))
    expect(result.current.notice).toContain('chưa lưu được')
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
