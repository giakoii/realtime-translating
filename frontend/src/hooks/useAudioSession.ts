import { useCallback, useEffect, useRef, useState } from 'react'
import type { ActionItem, ServerFrame, Speaker } from '../contract'
import { useSystemAudio } from '../desktop/useSystemAudio'
import { audioFrame } from '../lib/audio'
import { AudioBatcher, SAMPLE_RATE, setting } from '../lib/audioBatcher'
import { errorMessage } from '../lib/errorMessages'
import { reconnectDelay, SessionSocket } from '../lib/sessionSocket'
import { getSettings, wsUrl } from '../lib/settings'
import { useVad } from './useVad'

export type SessionState = 'idle' | 'connecting' | 'live' | 'paused' | 'closing' | 'closed' | 'error'
export type Subtitle = Extract<ServerFrame, { type: 'TRANSLATION' }> & { important?: boolean }
const batchMaxSeconds = setting(import.meta.env.VITE_BATCH_MAX_SECONDS, 20, 3, 28) // The server accepts at most 30 s.
// The last batch is still being transcribed, and may be waiting out a rate limit, when the session ends.
const CLOSE_TIMEOUT_MS = 30_000
const ERROR_VISIBLE_MS = 8_000
/** The choice in the meeting audio list that follows the Windows default device; '' is off. */
export const DEFAULT_SYSTEM_DEVICE = 'default'
const FATAL_ERRORS = ['SESSION_ENDED', 'SESSION_BUSY']

function newSessionId(): string {
  const d = new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`
  return `sess_${stamp}_${Math.random().toString(36).slice(2, 8)}`
}

export function useAudioSession() {
  const [state, setState] = useState<SessionState>('idle')
  const [sessionId, setSessionId] = useState('')
  const [connected, setConnected] = useState(false)
  const [lines, setLines] = useState<Subtitle[]>([])
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [actionItems, setActionItems] = useState<ActionItem[]>([])
  const [notice, setNotice] = useState('')
  const [error, setError] = useState<{ message: string; temporary: boolean } | null>(null)
  const [selectedDeviceId, setSelectedDeviceId] = useState('')
  const [systemDeviceId, setSystemDeviceId] = useState('')

  const socket = useRef<SessionSocket | null>(null)
  const session = useRef('')
  const sequence = useRef(0)
  const attempts = useRef(0)
  const retryTimer = useRef<number | undefined>(undefined)
  const closeTimer = useRef<number | undefined>(undefined)
  const intentional = useRef(false)
  const closeRequested = useRef(false)
  const live = useRef(false)
  const micReady = useRef(false)
  const systemReady = useRef(false)
  const socketReady = useRef(false)
  const paused = useRef(false)
  const generation = useRef(0)

  // Each side is batched on its own, so people talking at the same time stay apart.
  const [{ micBatcher, systemBatcher }] = useState(() => {
    const createBatcher = (speaker: Speaker) => new AudioBatcher({
      get pauseMs() { return getSettings().pauseMs },
      maxSeconds: batchMaxSeconds,
      emit: (audio, capturedAt) => {
        if (socket.current?.readyState !== WebSocket.OPEN) return
        // With only a microphone in the room, anyone may be speaking.
        const known = speaker === 'others' || systemReady.current ? speaker : undefined
        socket.current.send(audioFrame(session.current, sequence.current++, audio, new Date(capturedAt).toISOString(), known))
      },
    })
    return { micBatcher: createBatcher('me'), systemBatcher: createBatcher('others') }
  })
  const speechHandlers = (batcher: AudioBatcher) => ({
    onSpeechEnd: (audio: Float32Array) => {
      if (live.current) batcher.add(audio, Date.now() - (audio.length / SAMPLE_RATE) * 1000)
    },
    onSpeechActivity: (speaking: boolean) => {
      if (speaking) batcher.speechStarted()
      else batcher.speechStopped()
    },
  })
  const maxSpeechSeconds = batchMaxSeconds + 1 // Longer than a batch, so the batcher picks a quiet place to cut.
  const { onSpeechEnd, onSpeechActivity } = speechHandlers(micBatcher)
  const mic = useVad(onSpeechEnd, onSpeechActivity, maxSpeechSeconds)
  const system = useSystemAudio({
    ...speechHandlers(systemBatcher),
    onLost: () => {
      systemReady.current = false
      setSystemDeviceId('')
      setError({ message: 'Đã mất thiết bị phát nên không còn dịch âm thanh cuộc họp. Hãy chọn lại thiết bị.', temporary: false })
      if (live.current && !micReady.current) showPaused()
    },
  }, maxSpeechSeconds)
  const { start: startMicrophone, stop: stopMic, pause: pauseMic, resume: resumeMic } = mic
  const { start: startSystemAudio, stop: stopSystem, pause: pauseSystem, resume: resumeSystem } = system

  const showPaused = useCallback(() => {
    paused.current = true
    live.current = false
    setState('paused')
  }, [])
  /** Hands over the speech in progress to the batchers. */
  const stopAudio = useCallback(() => {
    stopMic()
    stopSystem()
    micReady.current = false
    systemReady.current = false
  }, [stopMic, stopSystem])
  const flushAudio = useCallback(() => {
    micBatcher.flush()
    systemBatcher.flush()
  }, [micBatcher, systemBatcher])
  const clearAudio = useCallback(() => {
    micBatcher.clear()
    systemBatcher.clear()
  }, [micBatcher, systemBatcher])

  const onMessage = useCallback((frame: ServerFrame) => {
    if (frame.type === 'TRANSLATION') setLines((current) => [...current, frame].slice(-80))
    else if (frame.type === 'SUMMARY') {
      setSummary(frame.summary.rawContent)
      setActionItems(frame.summary.actionItems ?? [])
      setNotice('Tóm tắt đã sẵn sàng.')
    } else if (frame.type === 'TITLE') setTitle(frame.title)
    else if (frame.type === 'SUMMARY_SKIPPED') {
      setNotice({
        NOT_ENOUGH_CONTENT: 'Chưa có đủ nội dung để tóm tắt.',
        NO_NEW_CONTENT: 'Chưa có nội dung mới kể từ lần tóm tắt trước.',
        IN_PROGRESS: 'Đang tạo tóm tắt, vui lòng chờ.',
      }[frame.reason])
    } else if (frame.type === 'ERROR') {
      const fatal = FATAL_ERRORS.includes(frame.code)
      const message = errorMessage(frame)
      setError({ message, temporary: !fatal })
      // The summary panel is waiting for an answer only when a summary was what failed.
      if (frame.code === 'SUMMARY_FAILED') setNotice(message)
      if (frame.code === 'MARK_FAILED') {
        setLines((current) => current.map((line) => line.sessionId === session.current && line.sequenceNumber === frame.sequenceNumber
          ? { ...line, important: !line.important } : line))
      }
      if (fatal) {
        intentional.current = true
        live.current = false
        stopAudio()
        clearAudio()
        setState('error')
        socket.current?.close()
      }
    } else if (frame.type === 'SESSION_CLOSED') {
      intentional.current = true
      closeRequested.current = false
      if (closeTimer.current !== undefined) window.clearTimeout(closeTimer.current)
      closeTimer.current = undefined
      live.current = false
      stopAudio()
      clearAudio()
      setState('closed')
      setNotice(frame.persisted === false
        ? `Đã kết thúc phiên (${frame.totalMessages} câu) nhưng chưa lưu được hết. Máy chủ sẽ thử lại trong ít phút, đừng tắt máy chủ.`
        : `Đã kết thúc phiên (${frame.totalMessages} câu).`)
      socket.current?.close()
    }
  }, [clearAudio, stopAudio])

  /** Records once both the server and at least one source are ready. */
  const goLive = useCallback(() => {
    if (!socketReady.current || intentional.current || !(micReady.current || systemReady.current)) return
    live.current = !paused.current
    setState(paused.current ? 'paused' : 'live')
  }, [])

  const connect = useCallback((reconnecting: boolean) => {
    if (retryTimer.current !== undefined) window.clearTimeout(retryTimer.current)
    retryTimer.current = undefined
    const ownGeneration = ++generation.current
    clearAudio()
    session.current = newSessionId()
    setSessionId(session.current)
    sequence.current = 0
    if (!reconnecting) {
      setLines([])
      setTitle('')
      setSummary('')
      setActionItems([])
      setNotice('')
    }
    setState('connecting')
    setConnected(false)
    socketReady.current = false
    const currentSocket = new SessionSocket(wsUrl(), {
      onOpen: () => {
        if (ownGeneration !== generation.current || intentional.current) {
          currentSocket.close()
          return
        }
        socketReady.current = true
        attempts.current = 0
        setConnected(true)
        if (reconnecting) {
          setError(null)
          setNotice('Đã kết nối lại bằng phiên mới. Phụ đề trước đó vẫn được giữ trên màn hình.')
        }
        if (paused.current) showPaused()
        else goLive()
      },
      onMessage: (frame) => {
        if (ownGeneration === generation.current) onMessage(frame)
      },
      onError: () => {
        if (ownGeneration === generation.current) setNotice('Đang gặp sự cố kết nối.')
      },
      onClose: () => {
        if (ownGeneration !== generation.current) return
        setConnected(false)
        if (closeRequested.current) {
          closeRequested.current = false
          if (closeTimer.current !== undefined) window.clearTimeout(closeTimer.current)
          closeTimer.current = undefined
          setState('closed')
          setNotice('Phiên đã ngắt trước khi máy chủ xác nhận kết thúc.')
          return
        }
        if (intentional.current) return
        live.current = false
        clearAudio()
        setNotice('Đã mất kết nối. Đang mở phiên mới…')
        const delay = reconnectDelay(attempts.current++)
        retryTimer.current = window.setTimeout(() => connect(true), delay)
      },
    })
    socket.current = currentSocket
  }, [clearAudio, goLive, onMessage, showPaused])

  /** The microphone's own message says why it failed. */
  const startMic = useCallback(async (deviceId: string): Promise<'ready' | 'failed' | 'superseded'> => {
    micReady.current = false
    try {
      if (!(await startMicrophone(deviceId || undefined))) return 'superseded'
      micReady.current = true
      return 'ready'
    } catch {
      return 'failed'
    }
  }, [startMicrophone])

  /** A failure turns the meeting audio off; the microphone goes on without it. */
  const startSystem = useCallback(async (deviceId: string) => {
    systemReady.current = false
    try {
      if (!(await startSystemAudio(deviceId === DEFAULT_SYSTEM_DEVICE ? undefined : deviceId))) return
      systemReady.current = true
      if (paused.current) pauseSystem()
    } catch (e) {
      console.error('Cannot capture the meeting audio', e)
      setSystemDeviceId('')
      setError({ message: 'Không thu được âm thanh cuộc họp từ thiết bị này. Hãy chọn thiết bị khác.', temporary: false })
    }
  }, [pauseSystem, startSystemAudio])

  const start = useCallback(async () => {
    intentional.current = false
    paused.current = false
    socketReady.current = false
    attempts.current = 0
    setError(null)
    connect(false)
    const systemStart = systemDeviceId ? startSystem(systemDeviceId) : undefined
    const microphone = await startMic(selectedDeviceId)
    if (microphone === 'superseded') return
    if (microphone === 'failed') {
      await systemStart
      if (intentional.current) return
      if (!systemReady.current) {
        intentional.current = true
        live.current = false
        clearAudio()
        generation.current++
        socket.current?.close()
        setConnected(false)
        setState('error')
        return
      }
    }
    goLive()
  }, [clearAudio, connect, goLive, selectedDeviceId, startMic, startSystem, systemDeviceId])

  const selectDevice = useCallback(async (deviceId: string) => {
    setSelectedDeviceId(deviceId)
    if (state !== 'live' && state !== 'paused') return
    setError(null)
    stopMic()
    micBatcher.flush()
    const microphone = await startMic(deviceId)
    if (microphone === 'ready' && paused.current) pauseMic()
    // Nothing is being recorded: show that, and let the user pick another device or resume.
    if (microphone === 'failed' && !systemReady.current) showPaused()
  }, [micBatcher, pauseMic, showPaused, startMic, state, stopMic])

  const selectSystemDevice = useCallback(async (deviceId: string) => {
    setSystemDeviceId(deviceId)
    setError(null)
    stopSystem()
    systemBatcher.flush()
    systemReady.current = false
    if (!deviceId) {
      if (live.current && !micReady.current) showPaused()
    } else if (state === 'live' || state === 'paused') await startSystem(deviceId)
  }, [showPaused, startSystem, state, stopSystem, systemBatcher])

  const pause = useCallback(() => {
    pauseMic() // Hands over the sentence in progress, so it must come before the flush.
    pauseSystem()
    flushAudio()
    showPaused()
  }, [flushAudio, pauseMic, pauseSystem, showPaused])
  const resume = useCallback(async () => {
    if (micReady.current) resumeMic()
    else {
      const microphone = await startMic(selectedDeviceId)
      if (microphone === 'superseded' || (microphone === 'failed' && !systemReady.current)) return
    }
    if (systemReady.current) resumeSystem()
    paused.current = false
    goLive()
  }, [goLive, resumeMic, resumeSystem, selectedDeviceId, startMic])
  /** Shown at once; the server answers only when it could not keep the mark. */
  const markImportant = useCallback((sequenceNumber: number, important: boolean) => {
    if (closeRequested.current || socket.current?.readyState !== WebSocket.OPEN) return
    socket.current.send({ type: 'MARK_IMPORTANT', sessionId: session.current, sequenceNumber, important })
    setLines((current) => current.map((line) => line.sessionId === session.current && line.sequenceNumber === sequenceNumber
      ? { ...line, important } : line))
  }, [])
  const requestSummary = useCallback(() => {
    if (socket.current?.readyState === WebSocket.OPEN) {
      flushAudio()
      socket.current.send({ type: 'MANUAL_SUMMARY', sessionId: session.current })
      setNotice('Đang yêu cầu tóm tắt…')
    }
  }, [flushAudio])
  const end = useCallback(() => {
    // Before CLOSE_SESSION, so the last words are saved.
    stopMic()
    stopSystem()
    flushAudio()
    micReady.current = false
    systemReady.current = false
    intentional.current = true
    live.current = false
    paused.current = false
    closeRequested.current = false
    setState('closing')
    if (retryTimer.current !== undefined) window.clearTimeout(retryTimer.current)
    retryTimer.current = undefined
    if (socket.current?.readyState === WebSocket.OPEN) {
      closeRequested.current = true
      socket.current.send({ type: 'CLOSE_SESSION', sessionId: session.current })
      closeTimer.current = window.setTimeout(() => {
        closeRequested.current = false
        socket.current?.close()
        setConnected(false)
        setState('closed')
        setNotice('Đã ngắt kết nối. Máy chủ chưa xác nhận lưu phiên.')
      }, CLOSE_TIMEOUT_MS)
    } else {
      generation.current++
      socket.current?.close()
      setState('closed')
    }
  }, [flushAudio, stopMic, stopSystem])

  useEffect(() => {
    if (!error?.temporary) return
    const timer = window.setTimeout(() => setError(null), ERROR_VISIBLE_MS)
    return () => window.clearTimeout(timer)
  }, [error])

  useEffect(() => () => {
    intentional.current = true
    generation.current++
    if (retryTimer.current !== undefined) window.clearTimeout(retryTimer.current)
    if (closeTimer.current !== undefined) window.clearTimeout(closeTimer.current)
    clearAudio()
    socket.current?.close()
  }, [clearAudio])

  return {
    state,
    sessionId,
    connected,
    lines,
    title,
    summary,
    actionItems,
    notice,
    error: error?.message ?? '',
    micError: mic.error,
    devices: mic.devices ?? [],
    selectedDeviceId,
    selectDevice,
    micLevel: mic.micLevel ?? 0,
    isSpeaking: mic.isSpeaking ?? false,
    systemAudio: {
      devices: system.devices,
      selectedDeviceId: systemDeviceId,
      onSelectDevice: selectSystemDevice,
      level: system.level,
      isSpeaking: system.isSpeaking,
    },
    start,
    pause,
    resume,
    markImportant,
    requestSummary,
    end,
  }
}
