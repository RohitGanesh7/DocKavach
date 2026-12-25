declare module 'libheif-js/wasm-bundle' {
  type HeifImage = { get_width(): number; get_height(): number; display(d: ImageData, done: (d: ImageData | null) => void): void; free(): void }
  const lib: { HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] } }
  export default lib
}
