import { memo, useState, type FormEvent } from 'react'
import { apiUrl } from '../lib/apiUrl'

type Reply = { japanese: string; reading: string | null; note: string | null }

/** Turns a Vietnamese idea into Japanese sentences to say; the running session is the context. */
export const ReplyPanel = memo(function ReplyPanel({ sessionId }: { sessionId: string }) {
  const [text, setText] = useState('')
  const [replies, setReplies] = useState<Reply[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  async function suggest(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setCopied('')
    try {
      const response = await fetch(apiUrl('/api/replies'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sessionId || null, text }),
      })
      if (!response.ok) throw new Error()
      setReplies(await response.json() as Reply[])
    } catch {
      setError('Không tạo được gợi ý. Dịch vụ AI có thể đang bận, hãy thử lại.')
    } finally {
      setBusy(false)
    }
  }

  async function copy(reply: Reply) {
    try {
      await navigator.clipboard.writeText(reply.japanese)
      setCopied(reply.japanese)
    } catch {
      setError('Không thể sao chép. Hãy kiểm tra quyền clipboard.')
    }
  }

  return <section className="reply-panel" aria-label="Gợi ý câu trả lời">
    <h3>Gợi ý câu trả lời</h3>
    <form className="inline-form" onSubmit={event => void suggest(event)}>
      <input aria-label="Ý bạn muốn nói" placeholder="Gõ ý bạn muốn nói bằng tiếng Việt" maxLength={1000} value={text} onChange={event => setText(event.target.value)} />
      <button disabled={busy || !text.trim()}>{busy ? 'Đang gợi ý…' : 'Gợi ý tiếng Nhật'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {replies.length > 0 && <ul>{replies.map((reply, index) => <li key={index}>
      <div>
        <p className="reply-japanese" lang="ja">{reply.japanese}</p>
        {reply.reading && <p>{reply.reading}</p>}
        {reply.note && <small>{reply.note}</small>}
      </div>
      <button type="button" onClick={() => void copy(reply)}>{copied === reply.japanese ? 'Đã chép' : 'Sao chép'}</button>
    </li>)}</ul>}
  </section>
})
