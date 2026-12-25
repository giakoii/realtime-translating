import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { apiUrl } from '../lib/apiUrl'
import { getSettings, serverOrigin } from '../lib/settings'
import { isDesktop } from './messages'
import './desktop.css'

const CHECKS_AFTER_START = 10
const ERRORS: Record<string, string> = {
  'not-bundled': 'Bản này không kèm backend. Hãy tự chạy backend rồi thử lại.',
  'no-key': 'Chưa có API key. Mở mục "Cài đặt" bên dưới, chọn dịch vụ AI và dán key.',
  'port-busy': 'Cổng của backend đang bị chương trình khác dùng. Hãy đổi địa chỉ trong mục "Cài đặt", ví dụ localhost:8090.',
  'no-docker': 'Không tìm thấy Docker để chạy database. Hãy cài Docker Desktop, hoặc tự chạy PostgreSQL ở cổng 5432.',
  'docker-stopped': 'Không bật được Docker Desktop. Hãy mở Docker Desktop rồi thử lại.',
  database: 'Không khởi động được database.',
  exited: 'Backend dừng ngay khi khởi động.',
  timeout: 'Backend khởi động quá lâu.',
}

async function isReachable(): Promise<boolean> {
  try {
    return (await fetch(apiUrl('/api/glossary'), { signal: AbortSignal.timeout(3_000) })).ok
  } catch {
    return false
  }
}

function startError(reason: unknown): string {
  const { code, log } = (reason ?? {}) as { code?: string; log?: string }
  const message = ERRORS[code ?? ''] ?? 'Không khởi động được backend.'
  return log && ['database', 'exited', 'timeout', 'failed'].includes(code ?? '') ? `${message} Xem nhật ký: ${log}` : message
}

/**
 * Desktop app only: starts the backend when nothing answers at its address, and says so
 * meanwhile. `onStarted` lets the page load what it could not load before.
 */
export function BackendStatus({ onStarted }: { onStarted: () => void }) {
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const started = useRef(onStarted)
  useEffect(() => { started.current = onStarted })
  const active = useRef(true)

  const ensure = useCallback(async () => {
    setError('')
    if (await isReachable()) return
    if (!active.current) return
    const { protocol, hostname, port } = new URL(serverOrigin())
    if (protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(hostname)) {
      setError(`Không kết nối được backend ở ${serverOrigin()}.`)
      return
    }
    setStarting(true)
    try {
      await invoke('backend_start', { port: Number(port || 80), provider: getSettings().provider })
      let reachable = false
      for (let i = 0; i < CHECKS_AFTER_START && active.current && !reachable; i++) {
        reachable = await isReachable()
        if (!reachable) await new Promise(resolve => setTimeout(resolve, 500))
      }
      if (!active.current) return
      if (reachable) started.current()
      else setError('Backend đã chạy nhưng không trả lời. Hãy thử lại.')
    } catch (reason) {
      if (active.current) setError(startError(reason))
    } finally {
      if (active.current) setStarting(false)
    }
  }, [])

  useEffect(() => {
    active.current = true
    if (isDesktop()) void ensure()
    return () => { active.current = false }
  }, [ensure])

  if (starting) return <div className="desktop-bar" role="status">Đang khởi động database và backend… Lần đầu có thể mất vài phút.</div>
  if (error) return <div className="desktop-bar"><span role="alert">{error}</span><button type="button" onClick={() => void ensure()}>Thử lại</button></div>
  return null
}
