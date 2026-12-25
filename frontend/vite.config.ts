import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The same backend as the audio connection, which E2E runs move to another port.
const backend = new URL(process.env.VITE_WS_URL || 'ws://127.0.0.1:8080').host

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The desktop app loads this exact port, and the backend only accepts that origin.
  server: { strictPort: true, proxy: { "/api": `http://${backend}` }, watch: { ignored: ["**/src-tauri/**"] } },
  // The second page is the desktop app's floating subtitle window.
  build: { rollupOptions: { input: ["index.html", "overlay.html"] } },
})
