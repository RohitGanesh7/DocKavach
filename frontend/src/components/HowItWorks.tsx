import { useState } from 'react'
import drop from '../assets/how/drop.webp'
import options from '../assets/how/options.webp'
import result from '../assets/how/result.webp'
import chat from '../assets/how/chat.webp'

const STEPS = [
  { name: 'Add your file', text: 'Drop it on the dashboard and only the tools that can open it are offered.', img: drop, alt: 'Dashboard with a PDF added and a list of matching tools' },
  { name: 'Set it up', text: 'Each tool shows a preview of your file beside a few plain options.', img: options, alt: 'Watermark tool showing a page preview and its options' },
  { name: 'Download', text: 'Save the result, or pass it straight to another tool without adding it again.', img: result, alt: 'Finished result with a download button and next tools' },
  { name: 'Ask for help', text: 'The chat page finds the right tool. With AI switched on, it can also answer questions about a PDF.', img: chat, alt: 'Chat page suggesting tools for a question' },
]

export function HowItWorks() {
  const [at, setAt] = useState(0)
  const step = STEPS[at]
  return <section className="how" aria-labelledby="how">
    <h2 id="how">How it works</h2>
    <div className="how-grid">
      <ol>{STEPS.map((s, i) => <li key={s.name}><button aria-pressed={i === at} onClick={() => setAt(i)}>
        <b>{i + 1}</b><span><strong>{s.name}</strong><small>{s.text}</small></span></button></li>)}</ol>
      <figure><div className="chrome"><i /><i /><i /></div><img key={at} src={step.img} alt={step.alt} width="1200" height="750" /></figure>
    </div>
  </section>
}
