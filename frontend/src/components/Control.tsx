import type { Field } from '../engine/registry'

export function Control({ f, value, set }: { f: Field; value: string; set(v: string): void }) {
  const id = `f-${f.key}`
  return <div className="field">
    <label htmlFor={id}>{f.label}{f.type === 'range' && <b>{value}%</b>}</label>
    {f.type === 'select'
      ? <select id={id} value={value} onChange={e => set(e.target.value)}>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      : f.type === 'textarea' ? <textarea id={id} rows={3} value={value} onChange={e => set(e.target.value)} />
      : f.type === 'csv' ? <input id={id} type="file" accept=".csv,text/csv" onChange={e => { const file = e.target.files![0]; if (file && file.size < 1_000_000) file.text().then(set); else set('') }} />
      : <input id={id} type={f.type} value={value} min={f.min} max={f.max} required={!f.optional && f.key !== 'buyerGstin'} autoComplete={f.type === 'password' ? 'new-password' : 'off'} onChange={e => set(e.target.value)} />}
    {f.hint && <small>{f.hint}</small>}
  </div>
}

