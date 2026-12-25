import { memo, useEffect, useState, type FormEvent } from 'react'
import { apiUrl } from '../lib/apiUrl'

type Term = { id: string; japanese: string; vietnamese: string }
const MAX_TERMS = 100

export const GlossaryPanel = memo(function GlossaryPanel() {
  const [open, setOpen] = useState(false)
  return <section className="history-panel" aria-label="Từ điển thuật ngữ">
    <div className="glossary-head">
      <h2>Từ điển thuật ngữ</h2>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Đóng' : 'Mở'}</button>
    </div>
    {open && <GlossaryEditor />}
  </section>
})

/** Mounted only while the panel is open, so opening it again reloads the list. */
function GlossaryEditor() {
  const [terms, setTerms] = useState<Term[] | null>(null)
  const [japanese, setJapanese] = useState('')
  const [vietnamese, setVietnamese] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetch(apiUrl('/api/glossary'), { signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error(); return response.json() as Promise<Term[]> })
      .then(setTerms)
      .catch(() => { if (!controller.signal.aborted) setError('Không thể tải từ điển. Hãy kiểm tra backend rồi mở lại mục này.') })
    return () => controller.abort()
  }, [])

  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch(apiUrl('/api/glossary'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ japanese, vietnamese }),
      })
      if (response.status === 409) {
        setError('Từ tiếng Nhật này đã có trong từ điển. Hãy xóa cặp cũ trước.')
        return
      }
      if (!response.ok) throw new Error()
      const term = await response.json() as Term
      setTerms(current => [...current ?? [], term])
      setJapanese('')
      setVietnamese('')
    } catch {
      setError('Không thể thêm từ. Hãy thử lại.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(term: Term) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(apiUrl(`/api/glossary/${term.id}`), { method: 'DELETE' })
      if (!response.ok) throw new Error()
      setTerms(current => current?.filter(item => item.id !== term.id) ?? null)
    } catch {
      setError('Không thể xóa từ. Hãy thử lại.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <p className="glossary-note">Tên riêng và từ chuyên ngành cần dịch thống nhất, dùng cho cả hai chiều. Thay đổi có hiệu lực từ câu tiếp theo. Từ điển được gửi tới dịch vụ AI, đừng nhập thông tin mật.</p>
    {error && <p role="alert">{error}</p>}
    {terms && <>
      {terms.length < MAX_TERMS ? <form className="glossary-form" onSubmit={event => void add(event)}>
        <input aria-label="Tiếng Nhật" placeholder="Tiếng Nhật, ví dụ 田中" lang="ja" maxLength={100} value={japanese} onChange={event => setJapanese(event.target.value)} />
        <input aria-label="Tiếng Việt" placeholder="Tiếng Việt, ví dụ Tanaka" maxLength={100} value={vietnamese} onChange={event => setVietnamese(event.target.value)} />
        <button disabled={busy || !japanese.trim() || !vietnamese.trim()}>Thêm</button>
      </form> : <p>Từ điển đã đủ {MAX_TERMS} cặp. Hãy xóa bớt để thêm từ mới.</p>}
      {terms.length === 0 && <p>Chưa có thuật ngữ nào.</p>}
      <ul className="glossary-list">{terms.map(term => <li key={term.id}>
        <span lang="ja">{term.japanese}</span><span>{term.vietnamese}</span>
        <button disabled={busy} aria-label={`Xóa ${term.japanese}`} onClick={() => void remove(term)}>Xóa</button>
      </li>)}</ul>
    </>}
  </>
}
