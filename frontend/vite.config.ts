import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const apiTarget = process.env.API_URL || 'http://127.0.0.1:8000'
const apiProxy = {
  '/api': {
    target: apiTarget,
    changeOrigin: true,
    timeout: 330_000,
    proxyTimeout: 330_000,
  },
}

export default defineConfig({
  plugins: [react()],
  server: { proxy: apiProxy },
  preview: { host: '0.0.0.0', port: 8080, strictPort: true, proxy: apiProxy },
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
})
