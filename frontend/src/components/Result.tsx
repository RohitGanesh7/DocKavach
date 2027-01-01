import { Fragment } from 'react'
import { fits, size, save, type Output } from '../lib/files'
import { TOOLS, type Tool } from '../engine/registry'

export function Result({ outs, before, compare, head, tool, go }: { outs: Output[]; before: number; compare: boolean; head: React.RefObject<HTMLHeadingElement | null>; tool: Tool; go(id: string, f: File[]): void }) {
  const after = outs.reduce((n, o) => n + o.blob.size, 0)
  const files = outs.map(o => new File([o.blob], o.name, { type: o.blob.type }))
  // A locked file can only be unlocked, so don't offer tools that would refuse it.
  const then = TOOLS.filter(t => t.id !== tool.id && fits(t, files) && (tool.id === 'protect' ? t.id === 'unlock' : t.id !== 'unlock'))
  const change = Math.round((1 - after / before) * 100)
  return <section className="result">
    <h2 tabIndex={-1} ref={head}>Ready</h2>
    {compare && <p>{size(before)} to {size(after)}, {change > 0 ? `${change}% smaller` : 'no smaller than before. Try a lower quality'}.</p>}
    <ul>{outs.map(o => <li key={o.name}><span className="name">{o.name}</span><small>{size(o.blob.size)}{o.note ? `. ${o.note}` : ''}</small>{o.text !== undefined && <><pre>{o.text}</pre><button type="button" className="quiet" onClick={e => { const b = e.currentTarget; navigator.clipboard.writeText(o.text!).then(() => { b.textContent = 'Copied' }, () => { b.textContent = "Couldn't copy. Select the text instead." }) }}>Copy the text</button></>}
      {o.changes && o.changes.length > 0 && <div className="changes">{o.changes.slice(0, 100).map((c, i) => <p key={i}><b>Page {c.page}</b>
        {c.parts.map(([k, t], j) => <Fragment key={j}>{k === 'del' ? <del>{t}</del> : k === 'add' ? <ins>{t}</ins> : t}{' '}</Fragment>)}</p>)}
        {o.changes.length > 100 && <p>Download the report to see all {o.changes.length} changes.</p>}</div>}
      <button className={outs.length === 1 ? 'primary' : 'quiet'} onClick={() => save(o)}>Download{outs.length > 1 && <span className="sr"> {o.name}</span>}</button></li>)}</ul>
    {outs.length > 1 && <button className="primary" onClick={() => outs.forEach(save)}>Download all</button>}
    {then.length > 0 && <><h3>Keep working on it</h3><ul className="chips">{then.map(t => <li key={t.id}><button className={t.where} onClick={() => go(t.id, files)}>{t.name}</button></li>)}</ul></>}
  </section>
}

