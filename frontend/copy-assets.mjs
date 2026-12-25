// Self-host the fonts, character maps and decoders PDF.js needs, so no CDN is ever contacted.
import { cpSync } from 'node:fs'
for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`node_modules/pdfjs-dist/${d}`, `public/pdfjs/${d}`, { recursive: true })
