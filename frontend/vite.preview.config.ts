// Builds one self-contained HTML file for sharing a look at the design. Server tools are off in it.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

const csp = {
  name: 'csp',
  transformIndexHtml: () => [{ tag: 'meta', injectTo: 'head-prepend' as const, attrs: { 'http-equiv': 'Content-Security-Policy',
    content: "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: data:; worker-src blob: data:; style-src 'unsafe-inline'; img-src blob: data:; font-src data: blob:; connect-src data: blob:" } }],
}

export default defineConfig({
  plugins: [react(), csp, viteSingleFile()],
  publicDir: false,
  define: { 'import.meta.env.VITE_PREVIEW': '"1"' },
  build: { target: 'es2022', outDir: 'preview', assetsInlineLimit: 100_000_000 },
})
