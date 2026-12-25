import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'
import { isDesktop, MARK_EVENT } from '../desktop/messages'

/** Ctrl+Alt+M: from anywhere in the desktop app, in a browser only while the page has the focus. */
export function useMarkShortcut(onMark: () => void) {
  const mark = useRef(onMark)
  useEffect(() => { mark.current = onMark })
  useEffect(() => {
    if (isDesktop()) {
      const unlisten = listen(MARK_EVENT, () => mark.current())
      return () => { void unlisten.then(stop => stop()) }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.altKey || event.code !== 'KeyM' || event.repeat) return
      event.preventDefault()
      mark.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
