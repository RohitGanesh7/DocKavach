export type FormField = { name: string; type: 'text' | 'check' | 'choice'; value: string | boolean; options?: string[] }
export type Item = { id: number; page: number; kind: 'text' | 'tick' | 'highlight' | 'box' | 'sign'; x: number; y: number; w: number; h: number; text?: string; image?: string }
