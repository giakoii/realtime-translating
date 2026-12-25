import { memo, useLayoutEffect, useRef } from 'react'
import { speakerLabel } from '../contract'
import type { Subtitle } from '../hooks/useAudioSession'

export const SubtitleList = memo(function SubtitleList({ lines }: { lines: Subtitle[] }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const latest = lines[lines.length - 1]

  useLayoutEffect(() => {
    const container = containerRef.current
    if (container) container.scrollTop = container.scrollHeight
  }, [latest])

  if (!lines.length) return <div className="empty"><span className="wave">〰</span><h2>Phụ đề sẽ hiện ở đây</h2><p>Bắt đầu phiên và nói tự nhiên. Câu mới nhất sẽ được làm nổi bật.</p></div>

  return (
    <div ref={containerRef} className="subtitles" aria-live="polite">
      {lines.map((line, i) => (
        <article key={`${line.sequenceNumber}-${i}`} className={`subtitle ${i === lines.length - 1 ? 'newest' : ''}`}>
          <div className="line-meta"><span>{line.speaker && <strong className={`speaker ${line.speaker}`}>{speakerLabel(line.speaker)}</strong>}{line.sourceLang.toUpperCase()} → {line.targetLang.toUpperCase()}</span><time>{new Date(line.timestamp).toLocaleTimeString()}</time></div>
          <p>{line.originalText}</p>
          <p className="translated">{line.translatedText || 'Chưa có bản dịch cho câu này.'}</p>
        </article>
      ))}
    </div>
  )
})
