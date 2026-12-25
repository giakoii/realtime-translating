import { setting } from './audioBatcher'

const KEY = 'lingualive.settings'
const defaultWsUrl = import.meta.env.VITE_WS_URL || 'ws://localhost:8080/ws/audio'
export const MAX_PAUSE_MS = 5_000

export type Provider = '' | 'gemini' | 'groq'
export type Settings = {
  /** Origin of the backend, such as http://localhost:8080; '' uses the address of the build. */
  server: string
  /** Silence after a sentence before it is sent. */
  pauseMs: number
  /** AI service of the backend the desktop app starts; '' follows the environment variables. */
  provider: Provider
}
export const DEFAULT_SETTINGS: Settings = {
  server: '',
  pauseMs: setting(import.meta.env.VITE_BATCH_PAUSE_MS, 1500, 0, 10_000),
  provider: '',
}

/** Accepts "localhost:8080" and http or ws URLs; returns null for anything else. */
export function parseServer(input: string): string | null {
  const text = input.trim()
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text.replace(/^ws/i, 'http') : `http://${text}`)
    const known = ['http:', 'https:'].includes(url.protocol) && ['/', '/ws/audio'].includes(url.pathname)
    return known && !url.search && !url.hash && !url.username ? url.origin : null
  } catch {
    return null
  }
}

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>
    return {
      server: (typeof saved.server === 'string' && parseServer(saved.server)) || '',
      pauseMs: typeof saved.pauseMs === 'number' ? Math.min(MAX_PAUSE_MS, Math.max(0, saved.pauseMs)) : DEFAULT_SETTINGS.pauseMs,
      provider: saved.provider === 'gemini' || saved.provider === 'groq' ? saved.provider : '',
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

let current = load()
export const getSettings = () => current
export function saveSettings(settings: Settings): void {
  current = settings
  localStorage.setItem(KEY, JSON.stringify(settings))
}

export function wsUrl(): string {
  return current.server ? `${current.server.replace(/^http/, 'ws')}/ws/audio` : defaultWsUrl
}
export function serverOrigin(): string {
  return current.server || new URL(defaultWsUrl.replace(/^ws/, 'http')).origin
}
