import { memo, useLayoutEffect, useRef } from 'react'
import { speakerLabel } from '../contract'
import type { Subtitle } from '../hooks/useAudioSession'

export const SubtitleList = memo(function SubtitleList({ lines, sessionId = '', onMark }: {
  lines: Subtitle[]
  /** Only sentences of this running session can still be marked. */
  sessionId?: string
  onMark?: (sequenceNumber: number, important: boolean) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const latest = lines[lines.length - 1]
  const latestKey = latest && `${latest.sessionId}-${latest.sequenceNumber}`

  useLayoutEffect(() => {
    const container = containerRef.current
    if (container) container.scrollTop = container.scrollHeight
  }, [latestKey])

  if (!lines.length) return <div className="empty"><span className="wave">〰</span><h2>Phụ đề sẽ hiện ở đây</h2><p>Bắt đầu phiên và nói tự nhiên. Câu mới nhất sẽ được làm nổi bật.</p></div>

  return (
    <div ref={containerRef} className="subtitles" aria-live="polite">
      {lines.map((line, i) => (
        <article key={`${line.sequenceNumber}-${i}`} className={`subtitle ${i === lines.length - 1 ? 'newest' : ''} ${line.important ? 'important' : ''}`}>
          <div className="line-meta"><span>{line.speaker && <strong className={`speaker ${line.speaker}`}>{speakerLabel(line.speaker)}</strong>}{line.sourceLang.toUpperCase()} → {line.targetLang.toUpperCase()}</span><span><time>{new Date(line.timestamp).toLocaleTimeString()}</time>{onMark && <button type="button" className="mark" aria-pressed={!!line.important} disabled={line.sessionId !== sessionId} aria-label="Đánh dấu quan trọng" title="Đánh dấu quan trọng (Ctrl+Alt+M cho câu mới nhất)" onClick={() => onMark(line.sequenceNumber, !line.important)}>{line.important ? '★' : '☆'}</button>}</span></div>
          <p>{line.originalText}</p>
          <p className="translated">{line.translatedText || 'Chưa có bản dịch cho câu này.'}</p>
        </article>
      ))}
    </div>
  )
})
