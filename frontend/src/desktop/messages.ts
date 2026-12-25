import type { SessionState, Subtitle } from '../hooks/useAudioSession'

// Messages between the main window, the subtitle window and the desktop shell (src-tauri).
export const CONTENT_EVENT = 'overlay-content'
export const READY_EVENT = 'overlay-ready'
export const STATUS_EVENT = 'overlay-status'
export const MARK_EVENT = 'mark-important'
export const OVERLAY_LINES = 3

export type OverlayContent = { state: SessionState; lines: Subtitle[] }
export type OverlayStatus = { visible: boolean; locked: boolean; shortcuts: boolean }

/** True inside the desktop app; the same pages also run in a normal browser. */
export const isDesktop = () => '__TAURI_INTERNALS__' in window
