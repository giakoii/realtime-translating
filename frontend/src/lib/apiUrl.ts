import { getSettings, serverOrigin } from './settings'

/**
 * The URL for a REST call. A browser and `tauri dev` load the page from Vite, which
 * proxies /api to the backend. The installed desktop app has no proxy, and neither
 * does an address chosen in the settings, so those call the backend directly.
 */
export function apiUrl(path: string, page: Pick<Location, 'protocol' | 'hostname'> = window.location): string {
  const installed = page.protocol === 'tauri:' || page.hostname === 'tauri.localhost'
  return installed || getSettings().server ? new URL(path, serverOrigin()).href : path
}
