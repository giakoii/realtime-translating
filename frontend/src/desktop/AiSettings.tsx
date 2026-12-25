import { useEffect, useState, type FormEvent } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getSettings, saveSettings, type Provider } from '../lib/settings'
import { isDesktop } from './messages'

/** Desktop app only: the AI service and key for the backend that the app starts. */
export function AiSettings({ locked, onSaved }: { locked: boolean; onSaved: () => void }) {
  const [provider, setProvider] = useState(() => getSettings().provider)
  const [key, setKey] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isDesktop() || !provider) return
    let active = true
    invoke<boolean>('ai_key_saved', { provider })
      .then(value => { if (active) setSaved(value) })
      .catch(reason => { if (active) setError(`Không đọc được API key đã lưu: ${String(reason)}`) })
    return () => { active = false }
  }, [provider])

  if (!isDesktop()) return null

  function choose(next: Provider) {
    setProvider(next)
    setKey('')
    setSaved(false)
    setError('')
    setMessage('')
  }

  async function apply(change: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    setMessage('Đang áp dụng…')
    try {
      await change()
      saveSettings({ ...getSettings(), provider })
      setKey('')
      const owned = await invoke<boolean>('backend_stop')
      setMessage(owned ? 'Đã lưu. Backend đang khởi động lại.' : 'Đã lưu. Nếu backend do bạn tự chạy, hãy khởi động lại nó để áp dụng.')
      onSaved()
    } catch (reason) {
      setMessage('')
      setError(`Không lưu được: ${String(reason)}`)
    } finally {
      setBusy(false)
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    void apply(async () => {
      if (!provider || !key.trim()) return
      await invoke('ai_key_save', { provider, key })
      setSaved(true)
    })
  }

  return <form className="settings-form" onSubmit={save}>
    <label>Dịch vụ AI
      <select value={provider} disabled={locked || busy} onChange={event => choose(event.target.value as Provider)}>
        <option value="">Theo biến môi trường của Windows</option>
        <option value="gemini">Gemini</option>
        <option value="groq">Groq</option>
      </select>
    </label>
    {provider && <label>API key
      <input type="password" autoComplete="off" value={key} disabled={locked || busy} placeholder={saved ? 'Đã lưu. Nhập key mới để thay.' : 'Dán API key vào đây'} onChange={event => setKey(event.target.value)} />
    </label>}
    <p className="panel-note">{locked ? 'Kết thúc phiên để đổi dịch vụ AI.' : 'Key được giữ trong Windows Credential Manager và chỉ dùng cho backend do ứng dụng này khởi động.'}</p>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="history-actions">
      <button type="submit" disabled={locked || busy}>Lưu dịch vụ AI</button>
      {provider && saved && <button type="button" disabled={locked || busy} onClick={() => void apply(async () => {
        await invoke('ai_key_save', { provider, key: '' })
        setSaved(false)
      })}>Xóa key đã lưu</button>}
    </div>
  </form>
}
