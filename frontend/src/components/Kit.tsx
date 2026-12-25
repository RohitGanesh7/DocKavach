import { fileKey, guessRole } from '../engine/kit'
import { size } from '../lib/files'
import type { Item } from './FileList'

type Props = { items: Item[]; setItems(i: Item[]): void; roles: Record<string, string | boolean>; setRoles(r: Record<string, string | boolean>): void; locked: boolean }

/** Say what each file is. Names containing "photo" or "sign" are guessed. */
export function Kit({ items, setItems, roles, setRoles, locked }: Props) {
  return <div className="kit">
    <p className="hint">Say what each file is. Certificates are joined into one PDF, in this order.</p>
    <ul>{items.map(({ key, file }) => <li key={key}>
      <span><strong>{file.name}</strong><small>{size(file.size)}</small></span>
      <select aria-label={`${file.name} is a`} disabled={locked} value={String(roles[fileKey(file)] ?? guessRole(file))} onChange={e => setRoles({ ...roles, [fileKey(file)]: e.target.value })}>
        <option value="photo">Photo</option><option value="signature">Signature</option><option value="document">Certificate or document</option>
      </select>
      <button type="button" className="quiet" disabled={locked} onClick={() => setItems(items.filter(i => i.key !== key))}>Remove</button>
    </li>)}</ul>
  </div>
}
