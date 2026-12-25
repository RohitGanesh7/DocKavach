import { useRef, useState } from 'react'

/** A large drop area with the envelope lining around it. */
export function Dropzone({ accept, many, title, note, disabled, onFiles, children }: {
  accept?: string[]; many?: boolean; title: string; note: string; disabled?: boolean; onFiles(f: File[]): void; children?: React.ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return <div className={over ? 'drop over' : 'drop'}
    onDragOver={e => { e.preventDefault(); setOver(true) }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
    onDrop={e => { e.preventDefault(); e.stopPropagation(); setOver(false); if (!disabled && e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]) }}>
    <div className="drop-in">
      <input ref={input} type="file" hidden multiple={many} accept={accept?.map(a => '.' + a).join()} onChange={e => { if (e.target.files!.length) onFiles([...e.target.files!]); e.target.value = '' }} />
      <svg className="letter" viewBox="0 0 120 96" aria-hidden="true">
        <path className="leaf" d="M32 6h42l14 14v52H32z" /><path d="M74 6v14h14M44 30h24M44 40h32M44 50h20" />
        <path className="pocket" d="M10 46 60 74l50-28v44H10z" /><path d="m10 90 42-24m58 24L68 66" />
      </svg>
      <p className="drop-title">{title}</p>
      <small>{note}</small>
      <button type="button" className="primary" disabled={disabled} onClick={() => input.current!.click()}>Choose {many ? 'files' : 'a file'}</button>
      {children}
    </div>
  </div>
}
