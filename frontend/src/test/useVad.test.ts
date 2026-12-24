import { act, renderHook } from '@testing-library/react'
import { FrameProcessor } from '@ricky0123/vad-web/dist/frame-processor'
import { beforeEach, expect, it, vi } from 'vitest'
import { useVad } from '../hooks/useVad'

type ProcessorOptions = ConstructorParameters<typeof FrameProcessor>[2]
type Options = Omit<ProcessorOptions, 'preSpeechPadFrames' | 'redemptionFrames' | 'frameSamples'> & {
  onFrameProcessed: (probs: unknown, frame: Float32Array) => void
  onSpeechStart: () => void
  onSpeechEnd: (audio: Float32Array) => void
  onVADMisfire: () => void
}
type Event = Awaited<ReturnType<FrameProcessor['process']>>
const FRAME = 1536
const mic = vi.hoisted(() => ({ say: null as ((frames: number) => Promise<void>) | null }))

// The library's real speech segmentation, with every frame counted as speech.
vi.mock('@ricky0123/vad-web', () => ({
  MicVAD: {
    new: async (options: Options) => {
      const processor = new FrameProcessor(async () => ({ isSpeech: 1, notSpeech: 0 }), () => {}, {
        preSpeechPadFrames: 1, redemptionFrames: 8, frameSamples: FRAME, ...options,
      })
      const handle = (event: Partial<Event>) => {
        if (event.probs) options.onFrameProcessed(event.probs, event.frame!)
        if (event.msg === 'SPEECH_START') options.onSpeechStart()
        if (event.msg === 'SPEECH_END') options.onSpeechEnd(event.audio!)
        if (event.msg === 'VAD_MISFIRE') options.onVADMisfire()
      }
      mic.say = async (frames) => { for (let i = 0; i < frames; i++) handle(await processor.process(new Float32Array(FRAME))) }
      const pause = () => handle(processor.pause())
      return { start: processor.resume, pause, destroy: pause }
    },
  },
}))

const seconds = (frames: number) => (frames * FRAME) / 16_000
let heard: number[]
beforeEach(() => { heard = [] })

async function startVad(maxSpeechSeconds = 21) {
  const onSpeechEnd = (audio: Float32Array) => heard.push(audio.length / 16_000)
  const { result } = renderHook(() => useVad(onSpeechEnd, () => {}, maxSpeechSeconds))
  await act(async () => { expect(await result.current.start()).toBe(true) })
  return result
}

it.each(['pause', 'stop'] as const)('hands over the sentence in progress on %s', async (action) => {
  const result = await startVad()
  await act(async () => { await mic.say!(30) })
  expect(heard).toEqual([])
  act(() => result.current[action]())
  expect(heard).toEqual([seconds(30)])
})

it('hands over speech without breaks in parts, losing nothing', async () => {
  const result = await startVad(5)
  await act(async () => { await mic.say!(200) })
  expect(heard.length).toBeGreaterThanOrEqual(3)
  expect(Math.max(...heard)).toBeLessThan(5.3)
  act(() => result.current.stop())
  expect(heard.reduce((total, part) => total + part, 0)).toBeCloseTo(seconds(200))
})
