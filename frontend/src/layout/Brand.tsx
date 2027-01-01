import { BRAND } from '../lib/brand'

export function Brand() {
  return <a className="brand" href="#/"><svg viewBox="0 0 32 24" aria-hidden="true"><path d="M16 1 26 4.500V11c0 6-4 10-10 12C10 21 6 17 6 11V4.500z" /><path d="m11.500 11.500 3.500 3.500 6-6.500" /></svg>{BRAND}</a>
}
