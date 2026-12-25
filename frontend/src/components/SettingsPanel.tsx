import { useState, type FormEvent } from 'react'
import { AiSettings } from '../desktop/AiSettings'
import { DEFAULT_SETTINGS, getSettings, MAX_PAUSE_MS, parseServer, saveSettings, serverOrigin } from '../lib/settings'

/** `locked` while a session runs, because it is tied to the current backend. */
export function SettingsPanel({ locked, onServerChange }: { locked: boolean; onServerChange: () => void }) {
  const [open, setOpen] = useState(false)
  const [server, setServer] = useState(serverOrigin)
  const [pauseMs, setPauseMs] = useState(() => getSettings().pauseMs)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  function apply(nextServer: string, nextPause: number) {
    const before = serverOrigin()
    saveSettings({ ...getSettings(), server: nextServer, pauseMs: nextPause })
    setServer(serverOrigin())
    setPauseMs(nextPause)
    setError('')
    setMessage('Đã lưu cài đặt.')
    if (serverOrigin() !== before) onServerChange()
  }

  function save(event: FormEvent) {
    event.preventDefault()
    setMessage('')
    const parsed = parseServer(server)
    if (!parsed) {
      setError('Địa chỉ không hợp lệ. Ví dụ đúng: localhost:8080 hoặc https://ten-may-chu.')
      return
    }
    apply(parsed === serverOrigin() ? getSettings().server : parsed, pauseMs)
  }

  return <section className="history-panel" aria-label="Cài đặt">
    <div className="panel-head">
      <h2>Cài đặt</h2>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Đóng' : 'Mở'}</button>
    </div>
    {open && <AiSettings locked={locked} onSaved={onServerChange} />}
    {open && <form className="settings-form" onSubmit={save}>
      <label>Địa chỉ backend
        <input value={server} disabled={locked} spellCheck={false} onChange={event => setServer(event.target.value)} />
      </label>
      {locked && <p className="panel-note">Kết thúc phiên để đổi địa chỉ backend.</p>}
      <label>Chờ im lặng trước khi gửi: {(pauseMs / 1000).toLocaleString('vi-VN')} giây
        <input type="range" min={0} max={MAX_PAUSE_MS} step={250} value={pauseMs} onChange={event => setPauseMs(Number(event.target.value))} />
      </label>
      <p className="panel-note">Ngắn hơn thì phụ đề ra nhanh hơn nhưng tốn nhiều lượt gọi AI hơn và câu dễ bị cắt rời. Có hiệu lực ngay.</p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <div className="history-actions">
        <button type="submit">Lưu</button>
        <button type="button" onClick={() => apply(locked ? getSettings().server : '', Math.min(MAX_PAUSE_MS, DEFAULT_SETTINGS.pauseMs))}>Về mặc định</button>
      </div>
    </form>}
  </section>
}
