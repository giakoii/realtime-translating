import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioBatcher, SAMPLE_RATE, setting } from '../lib/audioBatcher'

const seconds = (n: number) => new Float32Array(n * SAMPLE_RATE).fill(0.5)

describe('AudioBatcher', () => {
  let sent: { seconds: number; capturedAt: number }[]
  const batcher = (pauseMs = 1500, maxSeconds = 20) => new AudioBatcher({
    pauseMs,
    maxSeconds,
    emit: (samples, capturedAt) => sent.push({ seconds: samples.length / SAMPLE_RATE, capturedAt }),
  })
  beforeEach(() => { sent = []; vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('joins utterances separated by less than the pause', () => {
    const b = batcher()
    b.add(seconds(2), 100)
    vi.advanceTimersByTime(1000)
    b.speechStarted()
    vi.advanceTimersByTime(3000)
    b.add(seconds(3), 5000)
    vi.advanceTimersByTime(1500)
    expect(sent).toEqual([{ seconds: 5, capturedAt: 100 }])
  })

  it('keeps utterances apart after a longer pause', () => {
    const b = batcher()
    b.add(seconds(2), 100)
    vi.advanceTimersByTime(1500)
    b.add(seconds(3), 5000)
    vi.advanceTimersByTime(1500)
    expect(sent.map((x) => x.seconds)).toEqual([2, 3])
  })

  it('never exceeds the maximum length', () => {
    const b = batcher()
    b.add(seconds(12), 0)
    b.add(seconds(12), 0)
    expect(sent.map((x) => x.seconds)).toEqual([12])
  })

  it('does not hold finished speech longer than the maximum while the speaker continues', () => {
    const b = batcher()
    b.add(seconds(2), 0)
    b.speechStarted()
    vi.advanceTimersByTime(20_000)
    expect(sent.map((x) => x.seconds)).toEqual([2])
  })

  it('sends at once when the pause is zero', () => {
    batcher(0).add(seconds(1), 0)
    expect(sent).toHaveLength(1)
  })

  it('cuts long speech at a quiet point', () => {
    const speech = seconds(30)
    speech.fill(0, 17 * SAMPLE_RATE, 17 * SAMPLE_RATE + SAMPLE_RATE / 5)
    batcher().add(speech, 1000)
    expect(sent).toHaveLength(1)
    vi.advanceTimersByTime(1500)
    expect(sent).toHaveLength(2)
    expect(sent[0]!.seconds).toBeCloseTo(17.15, 1)
    expect(sent[0]!.seconds + sent[1]!.seconds).toBe(30)
    expect(sent[1]!.capturedAt).toBeCloseTo(1000 + sent[0]!.seconds * 1000)
  })

  it('rejoins the parts of a speech without breaks and cuts it only at quiet points', () => {
    const b = batcher()
    const part = seconds(21)
    part.fill(0, 17 * SAMPLE_RATE, 17 * SAMPLE_RATE + SAMPLE_RATE / 5)
    for (let i = 0; i < 3; i++) {
      b.add(part, i * 21_000)
      b.speechStarted()
      vi.advanceTimersByTime(21_000)
    }
    b.speechStopped()
    vi.advanceTimersByTime(1500)
    expect(sent.reduce((total, x) => total + x.seconds, 0)).toBeCloseTo(63)
    expect(sent.every((x) => x.seconds <= 20)).toBe(true)
    // Each request starts where the last one ended: nothing is lost or sent twice.
    let end = 0
    for (const x of sent) {
      expect(x.capturedAt).toBeCloseTo(end * 1000)
      end += x.seconds
    }
  })

  it('drops pending audio when cleared', () => {
    const b = batcher()
    b.add(seconds(2), 0)
    b.clear()
    vi.advanceTimersByTime(30_000)
    expect(sent).toEqual([])
  })

  it('reads settings with a fallback and limits', () => {
    expect(setting(undefined, 20, 3, 28)).toBe(20)
    expect(setting('abc', 20, 3, 28)).toBe(20)
    expect(setting('60', 20, 3, 28)).toBe(28)
    expect(setting('0', 1500, 0, 10_000)).toBe(0)
  })
})
