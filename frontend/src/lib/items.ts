export type FormField = { name: string; type: 'text' | 'check' | 'choice'; value: string | boolean; options?: string[] }
export type Kind = 'text' | 'tick' | 'highlight' | 'box' | 'sign' | 'cover' | 'replace' | 'image' | 'note' | 'ellipse' | 'line' | 'arrow' | 'draw'
/** Positions and sizes are fractions of the page as the reader sees it, measured from the top left. */
export type Item = {
  id: number; page: number; kind: Kind; x: number; y: number; w: number; h: number; text?: string; image?: string; color?: string
  pts?: [number, number][]; fill?: string; size?: number; base?: number; font?: 'sans' | 'serif' | 'mono'; bold?: boolean
}

/** The two short strokes of an arrow head, in the same units as the points (which must be square). */
export function head([ax, ay]: number[], [bx, by]: number[], length: number): [number, number][] {
  const a = Math.atan2(by - ay, bx - ax)
  return [-1, 1].map(s => [bx - length * Math.cos(a + s * 0.5), by - length * Math.sin(a + s * 0.5)])
}
