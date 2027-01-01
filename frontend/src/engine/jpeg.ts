// Camera, location and editor blocks inside a JPEG sit between its start and the first scan (0xffda).
function segments(b: Uint8Array) {
  const out: { kind: number; from: number; to: number }[] = []
  if (b[0] !== 0xff || b[1] !== 0xd8) return out
  for (let o = 2; o + 4 <= b.length && b[o] === 0xff && b[o + 1] !== 0xda;) {
    const to = o + 2 + (b[o + 2] << 8 | b[o + 3])
    if (to > b.length || to < o + 4) break
    out.push({ kind: b[o + 1], from: o, to })
    o = to
  }
  return out
}
// 0xe1 holds EXIF and XML data, 0xed holds photo editor data. Colour information is in other blocks and is kept.
const personal = (kind: number) => kind === 0xe1 || kind === 0xed

export const hasCameraData = (b: Uint8Array) => segments(b).some(s => personal(s.kind))

export function withoutCameraData(b: Uint8Array) {
  const parts: Uint8Array[] = []
  let from = 0
  for (const s of segments(b)) if (personal(s.kind)) { parts.push(b.subarray(from, s.from)); from = s.to }
  parts.push(b.subarray(from))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** A stream is a plain JPEG when its only filter is DCTDecode, written alone or as a list of one. */
export function isJpeg(filter: unknown) {
  const s = String(filter)
  return s === '/DCTDecode' || /^\[\s*\/DCTDecode\s*\]$/.test(s)
}
