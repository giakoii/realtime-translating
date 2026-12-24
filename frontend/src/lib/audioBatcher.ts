export const SAMPLE_RATE = 16_000
const MIN_SAMPLES = 3_200 // The server rejects audio shorter than 200 ms.
const SEARCH_SAMPLES = 5 * SAMPLE_RATE
const WINDOW_SAMPLES = SAMPLE_RATE / 10

export type BatcherOptions = {
  /** Silence after an utterance before the batch is sent. 0 sends every utterance at once. */
  pauseMs: number
  /** Longest audio in one request; also the longest a finished utterance waits to be sent. */
  maxSeconds: number
  emit: (samples: Float32Array, capturedAt: number) => void
}

/** Finds the quietest 100 ms in the last 5 seconds before `limit`, so a cut is unlikely to split a word. */
function quietCut(samples: Float32Array, limit: number): number {
  let best = limit
  let bestEnergy = Infinity
  for (let start = Math.max(MIN_SAMPLES, limit - SEARCH_SAMPLES); start + WINDOW_SAMPLES <= limit; start += WINDOW_SAMPLES) {
    let energy = 0
    for (let i = start; i < start + WINDOW_SAMPLES; i++) energy += samples[i]! * samples[i]!
    if (energy <= bestEnergy) {
      bestEnergy = energy
      best = start + WINDOW_SAMPLES / 2
    }
  }
  return best
}

/**
 * Joins utterances that are close together into one request. Providers limit the
 * number of requests (Groq's free plan especially), and longer audio also gives
 * the translator whole sentences instead of fragments.
 */
export class AudioBatcher {
  private parts: Float32Array[] = []
  private length = 0
  private capturedAt = 0
  private pauseTimer: ReturnType<typeof setTimeout> | undefined
  private deadline: ReturnType<typeof setTimeout> | undefined
  private readonly maxSamples: number

  constructor(private readonly options: BatcherOptions) {
    this.maxSamples = Math.round(options.maxSeconds * SAMPLE_RATE)
  }

  add(samples: Float32Array, capturedAt: number): void {
    if (samples.length < MIN_SAMPLES) {
      this.speechStopped()
      return
    }
    if (this.length + samples.length > this.maxSamples) this.flush()
    if (samples.length > this.maxSamples) {
      this.emitInPieces(samples, capturedAt)
      return
    }
    if (this.parts.length === 0) {
      this.capturedAt = capturedAt
      this.deadline = setTimeout(() => this.flush(), this.options.maxSeconds * 1000)
    }
    this.parts.push(samples)
    this.length += samples.length
    if (this.options.pauseMs <= 0 || this.length >= this.maxSamples) this.flush()
    else this.speechStopped()
  }

  /** The speaker resumed: keep the batch open (the deadline still applies). */
  speechStarted(): void {
    clearTimeout(this.pauseTimer)
  }

  /** The speaker went quiet: send the batch unless they resume within the pause. */
  speechStopped(): void {
    clearTimeout(this.pauseTimer)
    if (this.parts.length > 0) this.pauseTimer = setTimeout(() => this.flush(), this.options.pauseMs)
  }

  flush(): void {
    if (this.parts.length === 0) return
    const samples = new Float32Array(this.length)
    let offset = 0
    for (const part of this.parts) {
      samples.set(part, offset)
      offset += part.length
    }
    const capturedAt = this.capturedAt
    this.clear()
    this.options.emit(samples, capturedAt)
  }

  clear(): void {
    clearTimeout(this.pauseTimer)
    clearTimeout(this.deadline)
    this.parts = []
    this.length = 0
  }

  private emitInPieces(samples: Float32Array, capturedAt: number): void {
    let offset = 0
    while (samples.length - offset > this.maxSamples) {
      const rest = samples.subarray(offset)
      const cut = quietCut(rest, Math.min(this.maxSamples, rest.length - MIN_SAMPLES))
      this.options.emit(rest.subarray(0, cut), capturedAt + (offset / SAMPLE_RATE) * 1000)
      offset += cut
    }
    this.options.emit(samples.subarray(offset), capturedAt + (offset / SAMPLE_RATE) * 1000)
  }
}

/** Reads a numeric Vite setting, falling back when unset or invalid and keeping it in range. */
export function setting(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = value?.trim() ? Number(value) : fallback
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback
}
