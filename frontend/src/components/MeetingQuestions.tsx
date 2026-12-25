import { useState, type FormEvent } from 'react'
import { apiUrl } from '../lib/apiUrl'

type Answer = { answer: string; sources: number[]; truncated: boolean }
type Line = { sequenceNumber: number; originalText: string; translatedText: string; spokenAt: string }

/** Answers are not saved; each shows the sentences it is based on, so the user can check it. */
export function MeetingQuestions({ sessionId, transcript }: { sessionId: string; transcript: Line[] }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function ask(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setAnswer(null)
    try {
      const response = await fetch(apiUrl(`/api/sessions/${encodeURIComponent(sessionId)}/questions`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      })
      if (!response.ok) throw new Error()
      setAnswer(await response.json() as Answer)
    } catch {
      setError('Không trả lời được. Dịch vụ AI có thể đang bận, hãy thử lại.')
    } finally {
      setBusy(false)
    }
  }

  const sources = answer ? transcript.filter(line => answer.sources.includes(line.sequenceNumber)) : []
  return <section className="meeting-questions" aria-label="Hỏi về cuộc họp">
    <form className="inline-form" onSubmit={event => void ask(event)}>
      <input aria-label="Câu hỏi về cuộc họp" placeholder="Hỏi về cuộc họp này, ví dụ: Hạn chốt là khi nào?" maxLength={500} value={question} onChange={event => setQuestion(event.target.value)} />
      <button disabled={busy || !question.trim()}>{busy ? 'Đang tìm…' : 'Hỏi'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {answer && <div role="status">
      <p className="answer">{answer.answer}</p>
      {answer.truncated && <p><small>Cuộc họp quá dài nên chỉ phần cuối được đọc để trả lời.</small></p>}
      {sources.length > 0 ? <>
        <small>Căn cứ trong cuộc họp:</small>
        {sources.map(line => <blockquote key={line.sequenceNumber}>
          <small>{new Date(line.spokenAt).toLocaleTimeString()}</small>
          <p>{line.originalText}</p><p>{line.translatedText}</p>
        </blockquote>)}
      </> : <small>Không có câu nào trong cuộc họp làm căn cứ cho câu trả lời này.</small>}
    </div>}
  </section>
}
