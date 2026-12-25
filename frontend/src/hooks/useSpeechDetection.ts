import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealTimeVADOptions } from '@ricky0123/vad-web'
import { SAMPLE_RATE } from '../lib/audioBatcher'

const ortModuleUrl = new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs', import.meta.url).href
const ortWasmUrl = new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm', import.meta.url).href

export interface SpeechDetector {
  start: () => void
  pause: () => void
  destroy: () => void
}

/** Opens one source of audio. `onLost` reports that it went away by itself. */
export type OpenDetector = (options: Partial<RealTimeVADOptions>, deviceId: string | undefined, onLost: () => void) => Promise<SpeechDetector>

export interface SpeechHandlers {
  /** Also gets the part spoken so far when the source is paused or stopped, and every `maxSpeechSeconds`. */
  onSpeechEnd: (audio: Float32Array) => void
  onSpeechActivity: (speaking: boolean) => void
  onLost?: () => void
}

function computeLevel(frame?: Float32Array): number {
  if (!frame || frame.length === 0) return 0
  let sumSquares = 0
  for (let i = 0; i < frame.length; i++) {
    const sample = frame[i] ?? 0
    sumSquares += sample * sample
  }
  const rms = Math.sqrt(sumSquares / frame.length)
  return Math.min(100, Math.round(Math.sqrt(rms) * 220))
}

/** Finds speech in one source of audio. `open` must keep its identity between renders. */
export function useSpeechDetection(open: OpenDetector, handlers: SpeechHandlers, maxSpeechSeconds: number) {
  const latest = useRef(handlers); latest.current = handlers
  const detector = useRef<SpeechDetector | null>(null)
  const generation = useRef(0)
  const [level, setLevel] = useState(0)
  const [isSpeaking, setIsSpeaking] = useState(false)

  const stop = useCallback(() => {
    detector.current?.destroy() // First, so the speech in progress is still handed over.
    generation.current++
    detector.current = null
    setIsSpeaking(false)
    setLevel(0)
  }, [])

  /** Resolves to false when stopped or started again before the source was ready. */
  const start = useCallback(async (deviceId?: string): Promise<boolean> => {
    setLevel(0)
    setIsSpeaking(false)
    const ownGeneration = ++generation.current
    let speechSamples: number | null = null // Length of the speech in progress.
    try {
      const instance = await open({
        positiveSpeechThreshold: 0.65,
        negativeSpeechThreshold: 0.45,
        minSpeechFrames: 5,
        submitUserSpeechOnPause: true,
        onFrameProcessed: (_probs, frame) => {
          if (ownGeneration !== generation.current) return
          setLevel(computeLevel(frame))
          if (speechSamples === null) return
          speechSamples += frame.length
          if (speechSamples >= maxSpeechSeconds * SAMPLE_RATE) {
            // Someone talking without a break would otherwise get no subtitles until they stop.
            instance.pause()
            instance.start()
          }
        },
        onSpeechStart: () => {
          if (ownGeneration !== generation.current) return
          speechSamples = 0
          setIsSpeaking(true)
          latest.current.onSpeechActivity(true)
        },
        onVADMisfire: () => {
          if (ownGeneration !== generation.current) return
          speechSamples = null
          setIsSpeaking(false)
          latest.current.onSpeechActivity(false)
        },
        onSpeechEnd: (audio) => {
          if (ownGeneration !== generation.current) return
          speechSamples = null
          setIsSpeaking(false)
          latest.current.onSpeechEnd(audio)
        },
        modelURL: '/vad/silero_vad.onnx',
        workletURL: '/vad/vad.worklet.bundle.min.js',
        ortConfig: (runtime) => {
          runtime.env.wasm.wasmPaths = { mjs: ortModuleUrl, wasm: ortWasmUrl }
        },
      }, deviceId, () => {
        if (ownGeneration !== generation.current) return
        stop()
        latest.current.onLost?.()
      })
      if (ownGeneration !== generation.current) { instance.destroy(); return false }
      detector.current = instance
      instance.start()
      return true
    } catch (e) {
      if (ownGeneration !== generation.current) return false
      throw e
    }
  }, [maxSpeechSeconds, open, stop])

  const pause = useCallback(() => {
    detector.current?.pause()
    setIsSpeaking(false)
    setLevel(0)
  }, [])

  const resume = useCallback(() => detector.current?.start(), [])

  useEffect(() => () => { generation.current++; detector.current?.destroy() }, [])

  return { start, pause, resume, stop, level, isSpeaking }
}
