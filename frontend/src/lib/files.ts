export const fits = (t: { accept: string[]; many?: boolean }, files: File[]) =>
  files.length > 0 && files.every(f => t.accept.includes(ext(f.name))) && (t.many || files.length === 1)

export type Part = ['same' | 'del' | 'add', string]
export type Output = { name: string; blob: Blob; note?: string; text?: string; changes?: { page: number; parts: Part[] }[] }

export const ext = (name: string) => name.split('.').pop()!.toLowerCase()
export const stem = (name: string) => name.replace(/\.[^.]+$/, '')
export const size = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

export function save(o: Output) {
  const url = URL.createObjectURL(o.blob)
  Object.assign(document.createElement('a'), { href: url, download: o.name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
