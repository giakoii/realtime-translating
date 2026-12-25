import { memo, useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { speakerLabel, type Speaker } from '../contract'
import { apiUrl } from '../lib/apiUrl'
import { MeetingQuestions } from './MeetingQuestions'

type Meeting = { sessionId: string; title: string | null; startedAt: string; totalMessages: number; transcriptExpired: boolean }
type Page = { items: Meeting[]; hasNext: boolean }
type Line = { sequenceNumber: number; originalText: string; translatedText: string; sourceLang: string; targetLang: string; spokenAt: string; speaker?: Speaker | null; important?: boolean }
type Summary = { content: string; actionItems: string | null; generatedAt: string }
type ActionItem = { who: string | null; what: string; deadline: string | null }
type Detail = { meeting: Meeting; transcript: Line[]; summaries: Summary[] }

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(apiUrl(url))
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json() as Promise<T>
}

function actionItems(summary: Summary): ActionItem[] {
  try {
    const items: unknown = JSON.parse(summary.actionItems || '[]')
    return Array.isArray(items) ? items.filter((item): item is ActionItem =>
      !!item && typeof item === 'object' && typeof item.what === 'string') : []
  } catch {
    return []
  }
}

function documentText(detail: Detail, markdown: boolean): string {
  const lines = detail.transcript.map(line => `[${new Date(line.spokenAt).toLocaleTimeString()}] ${line.important ? '★ ' : ''}${line.speaker ? `${speakerLabel(line.speaker)} · ` : ''}${line.sourceLang.toUpperCase()} → ${line.targetLang.toUpperCase()}\n${line.originalText}\n${line.translatedText}`).join('\n\n')
  const summaries = detail.summaries.map(summary => [summary.content, ...actionItems(summary).map(item => `- ${item.what}${item.who ? ` — ${item.who}` : ''}${item.deadline ? ` (${item.deadline})` : ''}`)].join('\n')).join('\n\n')
  return `${markdown ? '# ' : ''}${detail.meeting.title || 'Cuộc họp'}\n${new Date(detail.meeting.startedAt).toLocaleString()}\n\n${markdown ? '## ' : ''}Nội dung\n\n${lines}\n\n${markdown ? '## ' : ''}Tóm tắt\n\n${summaries}\n`
}

function download(content: string, sessionId: string, extension: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${sessionId}.${extension}`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** The list reloads whenever `refreshKey` changes. */
export const HistoryPanel = memo(function HistoryPanel({ refreshKey }: { refreshKey?: string }) {
  const [page, setPage] = useState(0)
  const [history, setHistory] = useState<Page | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [importantOnly, setImportantOnly] = useState(false)
  const latestOpen = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    fetch(apiUrl(`/api/sessions?page=${page}&size=20`), { signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error(); return response.json() as Promise<Page> })
      .then(data => { setHistory(data); setError('') })
      .catch(() => { if (!controller.signal.aborted) setError('Không thể tải lịch sử cuộc họp.') })
    return () => controller.abort()
  }, [page, refreshKey])

  async function open(meeting: Meeting) {
    setError('')
    setNotice('')
    const request = ++latestOpen.current
    try {
      const id = encodeURIComponent(meeting.sessionId)
      const [transcript, summaries] = await Promise.all([
        getJson<Line[]>(`/api/sessions/${id}/transcript`),
        getJson<Summary[]>(`/api/sessions/${id}/summaries`),
      ])
      // The user may have opened another meeting while this one was loading.
      if (request === latestOpen.current) {
        setImportantOnly(false)
        setDetail({ meeting, transcript, summaries })
      }
    } catch {
      if (request === latestOpen.current) setError('Không thể tải nội dung cuộc họp.')
    }
  }

  async function copy() {
    if (!detail) return
    try {
      await navigator.clipboard.writeText(documentText(detail, false))
      setNotice('Đã sao chép nội dung.')
    } catch {
      setError('Không thể sao chép. Hãy kiểm tra quyền clipboard.')
    }
  }

  return <section className="history-panel" aria-label="Lịch sử cuộc họp">
    <h2>Lịch sử cuộc họp</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {detail ? <>
      <button onClick={() => setDetail(null)}>← Danh sách</button>
      <h3>{detail.meeting.title || 'Cuộc họp'}</h3>
      <p>{new Date(detail.meeting.startedAt).toLocaleString()}</p>
      <div className="history-actions">
        <button onClick={copy}>Sao chép</button>
        <button onClick={() => download(documentText(detail, false), detail.meeting.sessionId, 'txt')}>Tải TXT</button>
        <button onClick={() => download(documentText(detail, true), detail.meeting.sessionId, 'md')}>Tải Markdown</button>
        <button onClick={() => window.print()}>In / lưu PDF</button>
      </div>
      {detail.transcript.length > 0 && <MeetingQuestions key={detail.meeting.sessionId} sessionId={detail.meeting.sessionId} transcript={detail.transcript} />}
      <div className="history-print">
        <h3>{detail.meeting.title || 'Cuộc họp'}</h3>
        {detail.meeting.transcriptExpired && <p>Một phần hoặc toàn bộ transcript đã hết thời hạn lưu 90 ngày.</p>}
        {detail.transcript.some(line => line.important) && <label className="history-filter"><input type="checkbox" checked={importantOnly} onChange={event => setImportantOnly(event.target.checked)} /> Chỉ hiện câu đã đánh dấu ★</label>}
        {detail.transcript.filter(line => line.important || !importantOnly).map(line => <article key={line.sequenceNumber} className="history-line">
          <small>{line.important && '★ '}{new Date(line.spokenAt).toLocaleTimeString()} · {line.speaker && `${speakerLabel(line.speaker)} · `}{line.sourceLang.toUpperCase()} → {line.targetLang.toUpperCase()}</small>
          <p>{line.originalText}</p><p>{line.translatedText}</p>
        </article>)}
        {detail.summaries.map((summary, i) => <div key={`${summary.generatedAt}-${i}`}><h3>Tóm tắt</h3><ReactMarkdown>{summary.content}</ReactMarkdown>{actionItems(summary).length > 0 && <ul>{actionItems(summary).map((item, index) => <li key={index}>{item.what}{item.who && ` — ${item.who}`}{item.deadline && ` (${item.deadline})`}</li>)}</ul>}</div>)}
      </div>
    </> : <>
      {history?.items.length === 0 && <p>Chưa có cuộc họp đã kết thúc.</p>}
      <ul className="history-list">{history?.items.map(meeting => <li key={meeting.sessionId}>
        <button onClick={() => void open(meeting)}><strong>{meeting.title || 'Cuộc họp'}</strong><span>{new Date(meeting.startedAt).toLocaleString()} · {meeting.totalMessages} câu</span></button>
      </li>)}</ul>
      <div className="history-actions"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Trang trước</button><button disabled={!history?.hasNext} onClick={() => setPage(page + 1)}>Trang sau</button></div>
    </>}
  </section>
})
