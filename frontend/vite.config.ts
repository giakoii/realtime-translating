import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The desktop app loads this exact port, and the backend only accepts that origin.
  server: { strictPort: true, proxy: { "/api": "http://127.0.0.1:8080" }, watch: { ignored: ["**/src-tauri/**"] } },
  // The second page is the desktop app's floating subtitle window.
  build: { rollupOptions: { input: ["index.html", "overlay.html"] } },
})
