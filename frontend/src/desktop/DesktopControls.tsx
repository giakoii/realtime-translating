import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { emit, listen } from '@tauri-apps/api/event'
import type { SessionState, Subtitle } from '../hooks/useAudioSession'
import { CONTENT_EVENT, isDesktop, OVERLAY_LINES, READY_EVENT, type OverlayContent } from './messages'
import { useOverlayStatus } from './useOverlayStatus'
import './desktop.css'

/** Desktop app only: sends subtitles to the floating window and controls it. Renders nothing in a browser. */
export function DesktopControls({ state, lines }: { state: SessionState; lines: Subtitle[] }) {
  const status = useOverlayStatus()
  const [error, setError] = useState('')
  const content = useRef<OverlayContent>({ state, lines: [] })

  useEffect(() => {
    content.current = { state, lines: lines.slice(-OVERLAY_LINES) }
    if (isDesktop()) void emit(CONTENT_EVENT, content.current)
  }, [state, lines])

  useEffect(() => {
    if (!isDesktop()) return
    // The subtitle window may finish loading after the first lines were sent.
    const unlisten = listen(READY_EVENT, () => void emit(CONTENT_EVENT, content.current))
    return () => { void unlisten.then(stop => stop()) }
  }, [])

  if (!isDesktop()) return null

  const run = (command: 'overlay_toggle_visible' | 'overlay_toggle_locked') => {
    setError('')
    invoke(command).catch(reason => setError(`Không điều khiển được phụ đề nổi: ${String(reason)}`))
  }

  return (
    <div className="desktop-bar" role="group" aria-label="Phụ đề nổi">
      <strong>Phụ đề nổi</strong>
      <button type="button" disabled={!status} onClick={() => run('overlay_toggle_visible')}>
        {status?.visible ? 'Ẩn' : 'Hiện'}
      </button>
      <button type="button" disabled={!status} aria-pressed={status?.locked ?? false} onClick={() => run('overlay_toggle_locked')}>
        {status?.locked ? 'Mở khoá' : 'Khoá (chuột xuyên qua)'}
      </button>
      <span className="desktop-hint">
        {status && !status.shortcuts ? 'Phím tắt đang bị chương trình khác dùng.' : 'Ctrl+Alt+S ẩn/hiện · Ctrl+Alt+L khoá · Ctrl+Alt+M đánh dấu câu'}
      </span>
      {error && <span role="alert">{error}</span>}
    </div>
  )
}
