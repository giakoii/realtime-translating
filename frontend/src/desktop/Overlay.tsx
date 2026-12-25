import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { emit, listen } from '@tauri-apps/api/event'
import { speakerLabel } from '../contract'
import { CONTENT_EVENT, READY_EVENT, type OverlayContent } from './messages'
import { useOverlayStatus } from './useOverlayStatus'
import './overlay.css'

const PREFS_KEY = 'lingualive.overlay'
const BACKGROUNDS = [0.35, 0.6, 0.85]
const MIN_FONT = 14
const MAX_FONT = 48

type Prefs = { fontSize: number; background: number; showOriginal: boolean }
const DEFAULT_PREFS: Prefs = { fontSize: 24, background: 0.6, showOriginal: true }

const BADGES: Partial<Record<OverlayContent['state'], string>> = {
  connecting: 'Đang kết nối…',
  paused: 'Tạm dừng',
  closing: 'Đang lưu…',
  error: 'Phiên đã dừng vì lỗi',
}

function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>
    return { ...DEFAULT_PREFS, ...saved }
  } catch {
    return DEFAULT_PREFS
  }
}

/** The floating subtitle window: drag it anywhere, resize from the edges. */
export function Overlay() {
  const [content, setContent] = useState<OverlayContent>({ state: 'idle', lines: [] })
  const [prefs, setPrefs] = useState(loadPrefs)
  const status = useOverlayStatus()
  const locked = status?.locked ?? false

  useEffect(() => {
    const unlisten = listen<OverlayContent>(CONTENT_EVENT, event => setContent(event.payload))
    void unlisten.then(() => emit(READY_EVENT))
    return () => { void unlisten.then(stop => stop()) }
  }, [])

  const update = (change: Partial<Prefs>) => setPrefs(current => {
    const next = { ...current, ...change }
    localStorage.setItem(PREFS_KEY, JSON.stringify(next))
    return next
  })
  const resize = (step: number) => update({ fontSize: Math.min(MAX_FONT, Math.max(MIN_FONT, prefs.fontSize + step)) })
  const nextBackground = () => update({ background: BACKGROUNDS[(BACKGROUNDS.indexOf(prefs.background) + 1) % BACKGROUNDS.length]! })

  const badge = BADGES[content.state]

  return (
    <div
      className={`overlay ${locked ? 'locked' : ''}`}
      style={{ fontSize: prefs.fontSize, backgroundColor: `rgba(12, 24, 19, ${prefs.background})` }}
      data-tauri-drag-region
    >
      {badge && <span className="badge">{badge}</span>}
      {!locked && (
        <div className="toolbar">
          <button type="button" title="Chữ nhỏ hơn" onClick={() => resize(-2)}>A−</button>
          <button type="button" title="Chữ to hơn" onClick={() => resize(2)}>A+</button>
          <button type="button" title="Hiện câu gốc" aria-pressed={prefs.showOriginal} onClick={() => update({ showOriginal: !prefs.showOriginal })}>Gốc</button>
          <button type="button" title="Độ đậm của nền" onClick={nextBackground}>Nền</button>
          <button type="button" title="Ẩn phụ đề (Ctrl+Alt+S để hiện lại)" onClick={() => void invoke('overlay_toggle_visible')}>✕</button>
        </div>
      )}
      <div className="lines" aria-live="polite">
        {content.lines.length === 0 && <p className="hint">Phụ đề sẽ hiện ở đây · Kéo để di chuyển, kéo cạnh để đổi cỡ</p>}
        {content.lines.map((line, index) => (
          <div className={`line ${index === content.lines.length - 1 ? 'newest' : ''}`} key={`${line.sessionId}-${line.sequenceNumber}-${index}`}>
            {(line.speaker || line.important) && <span className={`speaker ${line.speaker ?? ''}`}>{line.important && '★ '}{speakerLabel(line.speaker)}</span>}
            {prefs.showOriginal && line.translatedText && <p className="original" lang={line.sourceLang}>{line.originalText}</p>}
            {line.translatedText
              ? <p className="translated" lang={line.targetLang}>{line.translatedText}</p>
              : <p className="translated" lang={line.sourceLang}>{line.originalText}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}
