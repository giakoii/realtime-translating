import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { isDesktop, STATUS_EVENT, type OverlayStatus } from './messages'

/** Follows the subtitle window's state, which the desktop shell owns. */
export function useOverlayStatus(): OverlayStatus | null {
  const [status, setStatus] = useState<OverlayStatus | null>(null)
  useEffect(() => {
    if (!isDesktop()) return
    let active = true
    const unlisten = listen<OverlayStatus>(STATUS_EVENT, event => setStatus(event.payload))
    // Ask only once listening, so a change in between is not missed.
    void unlisten
      .then(() => invoke<OverlayStatus>('overlay_status'))
      .then(current => { if (active) setStatus(current) })
      .catch(error => console.error('Cannot read the subtitle window state', error))
    return () => {
      active = false
      void unlisten.then(stop => stop())
    }
  }, [])
  return status
}
