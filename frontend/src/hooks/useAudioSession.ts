import { useCallback, useEffect, useRef, useState } from 'react'
import type { ActionItem, ServerFrame } from '../contract'
import { audioFrame } from '../lib/audio'
import { AudioBatcher, SAMPLE_RATE, setting } from '../lib/audioBatcher'
import { errorMessage } from '../lib/errorMessages'
import { reconnectDelay, SessionSocket } from '../lib/sessionSocket'
import { useVad } from './useVad'

export type SessionState = 'idle' | 'connecting' | 'live' | 'paused' | 'closing' | 'closed' | 'error'
export type Subtitle = Extract<ServerFrame, { type: 'TRANSLATION' }>
const url = import.meta.env.VITE_WS_URL || 'ws://localhost:8080/ws/audio'
const batchPauseMs = setting(import.meta.env.VITE_BATCH_PAUSE_MS, 1500, 0, 10_000)
const batchMaxSeconds = setting(import.meta.env.VITE_BATCH_MAX_SECONDS, 20, 3, 28) // The server accepts at most 30 s.
// The last batch is still being transcribed, and may be waiting out a rate limit, when the session ends.
const CLOSE_TIMEOUT_MS = 30_000
const ERROR_VISIBLE_MS = 8_000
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
  const socketReady = useRef(false)
  const paused = useRef(false)
  const generation = useRef(0)

  const [batcher] = useState(() => new AudioBatcher({
    pauseMs: batchPauseMs,
    maxSeconds: batchMaxSeconds,
    emit: (audio, capturedAt) => {
      if (socket.current?.readyState !== WebSocket.OPEN) return
      socket.current.send(audioFrame(session.current, sequence.current++, audio, new Date(capturedAt).toISOString()))
    },
  }))
  const onSpeechEnd = useCallback((audio: Float32Array) => {
    if (live.current) batcher.add(audio, Date.now() - (audio.length / SAMPLE_RATE) * 1000)
  }, [batcher])
  const onSpeechActivity = useCallback((speaking: boolean) => {
    if (speaking) batcher.speechStarted()
    else batcher.speechStopped()
  }, [batcher])
  const mic = useVad(onSpeechEnd, onSpeechActivity, batchMaxSeconds + 1) // Longer than a batch, so the batcher picks a quiet place to cut.
  const stopMic = mic.stop
  const pauseMic = mic.pause
  const resumeMic = mic.resume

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
      if (fatal) {
        intentional.current = true
        live.current = false
        micReady.current = false
        batcher.clear()
        stopMic()
        setState('error')
        socket.current?.close()
      }
    } else if (frame.type === 'SESSION_CLOSED') {
      intentional.current = true
      closeRequested.current = false
      if (closeTimer.current !== undefined) window.clearTimeout(closeTimer.current)
      closeTimer.current = undefined
      live.current = false
      micReady.current = false
      batcher.clear()
      stopMic()
      setState('closed')
      setNotice(frame.persisted === false
        ? `Đã kết thúc phiên (${frame.totalMessages} câu) nhưng chưa lưu được hết. Máy chủ sẽ thử lại trong ít phút, đừng tắt máy chủ.`
        : `Đã kết thúc phiên (${frame.totalMessages} câu).`)
      socket.current?.close()
    }
  }, [batcher, stopMic])

  const connect = useCallback((reconnecting: boolean) => {
    if (retryTimer.current !== undefined) window.clearTimeout(retryTimer.current)
    retryTimer.current = undefined
    const ownGeneration = ++generation.current
    batcher.clear()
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
    const currentSocket = new SessionSocket(url, {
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
        if (micReady.current && !paused.current) {
          setState('live')
          live.current = true
        } else if (paused.current) {
          setState('paused')
          live.current = false
        }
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
        batcher.clear()
        setNotice('Đã mất kết nối. Đang mở phiên mới…')
        const delay = reconnectDelay(attempts.current++)
        retryTimer.current = window.setTimeout(() => connect(true), delay)
      },
    })
    socket.current = currentSocket
  }, [batcher, onMessage])

  const start = useCallback(async () => {
    intentional.current = false
    paused.current = false
    micReady.current = false
    socketReady.current = false
    attempts.current = 0
    setError(null)
    connect(false)
    try {
      if (!(await mic.start(selectedDeviceId || undefined))) return
      micReady.current = true
      if (socketReady.current && !intentional.current) {
        if (paused.current) setState('paused')
        else { setState('live'); live.current = true }
      }
    } catch {
      intentional.current = true
      live.current = false
      micReady.current = false
      batcher.clear()
      generation.current++
      socket.current?.close()
      setConnected(false)
      setState('error')
    }
  }, [batcher, connect, mic, selectedDeviceId])

  const selectDevice = useCallback(async (deviceId: string) => {
    setSelectedDeviceId(deviceId)
    if (state !== 'live' && state !== 'paused') return
    setError(null)
    stopMic()
    batcher.flush()
    micReady.current = false
    try {
      if (!(await mic.start(deviceId || undefined))) return
      micReady.current = true
      if (paused.current) {
        pauseMic()
        live.current = false
      } else {
        live.current = socketReady.current && !intentional.current
      }
    } catch {
      // Nothing is being recorded: show that, and let the user pick another device or resume.
      paused.current = true
      live.current = false
      setState('paused')
    }
  }, [batcher, mic, pauseMic, state, stopMic])

  const pause = useCallback(() => {
    pauseMic() // Hands over the sentence in progress, so it must come before the flush.
    batcher.flush()
    paused.current = true
    live.current = false
    setState('paused')
  }, [batcher, pauseMic])
  const resume = useCallback(async () => {
    if (micReady.current) resumeMic()
    else {
      try {
        if (!(await mic.start(selectedDeviceId || undefined))) return
        micReady.current = true
      } catch {
        return
      }
    }
    paused.current = false
    live.current = true
    setState('live')
  }, [mic, resumeMic, selectedDeviceId])
  const requestSummary = useCallback(() => {
    if (socket.current?.readyState === WebSocket.OPEN) {
      batcher.flush()
      socket.current.send({ type: 'MANUAL_SUMMARY', sessionId: session.current })
      setNotice('Đang yêu cầu tóm tắt…')
    }
  }, [batcher])
  const end = useCallback(() => {
    // Before CLOSE_SESSION, so the last words are saved.
    stopMic()
    batcher.flush()
    intentional.current = true
    live.current = false
    micReady.current = false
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
  }, [batcher, stopMic])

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
    batcher.clear()
    socket.current?.close()
  }, [batcher])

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
    start,
    pause,
    resume,
    requestSummary,
    end,
  }
}
