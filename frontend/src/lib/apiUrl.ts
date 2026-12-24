const wsUrl = import.meta.env.VITE_WS_URL || 'ws://localhost:8080/ws/audio'

/**
 * The URL for a REST call. A browser and `tauri dev` load the page from Vite, which
 * proxies /api to the backend. The installed desktop app has no proxy, so it calls
 * the host of the WebSocket URL directly.
 */
export function apiUrl(path: string, page: Pick<Location, 'protocol' | 'hostname'> = window.location): string {
  if (page.protocol !== 'tauri:' && page.hostname !== 'tauri.localhost') return path
  const backend = new URL(wsUrl)
  backend.protocol = backend.protocol === 'wss:' ? 'https:' : 'http:'
  return new URL(path, backend.origin).href
}
