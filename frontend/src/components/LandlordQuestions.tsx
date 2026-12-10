import { BRAND } from '../../../shared/brand'
import { useMemo, useState } from 'react'
import { Check, Copy, Printer, Share2 } from 'lucide-react'
import type { BuildingReport } from '../domain'
import { landlordQuestions, questionsText } from '../lib/landlord-questions'

export function LandlordQuestions({ report }: { report: BuildingReport }) {
  const questions = useMemo(() => landlordQuestions(report), [report])
  const [status, setStatus] = useState('')
  const text = questionsText(report.building.address, questions)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  async function share() {
    try {
      if (canShare) {
        await navigator.share({ title: 'Questions to ask the landlord', text })
        return
      }
      await navigator.clipboard.writeText(text)
      setStatus('Questions copied.')
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') setStatus('Could not copy. Select the questions and copy them instead.')
    }
  }

  function print() {
    // Print only this list, not the whole report.
    document.documentElement.classList.add('printing-questions')
    const done = () => { document.documentElement.classList.remove('printing-questions'); window.removeEventListener('afterprint', done) }
    window.addEventListener('afterprint', done)
    window.print()
  }

  return <section className="panel landlord" aria-labelledby="landlord-title">
    <div className="panel-heading"><h2 id="landlord-title">Questions to ask the landlord</h2>
      {report.building.sample && <span>Sample questions</span>}</div>
    <p className="section-intro">Based on this building's records. Bring them to your viewing.</p>
    <p className="print-only landlord-print-address">{report.building.address}</p>
    <ol>{questions.map(item => <li key={item.id}>
      <span>{item.question}</span>
      <small>{item.basis}</small>
    </li>)}</ol>
    <div className="landlord-actions">
      <button type="button" className="button secondary small" onClick={share}>
        {canShare ? <Share2 size={15} /> : status === 'Questions copied.' ? <Check size={15} /> : <Copy size={15} />}
        {canShare ? 'Share' : 'Copy'}
      </button>
      <button type="button" className="button secondary small" onClick={print}><Printer size={15} /> Print</button>
      <span role="status" className="landlord-status">{status}</span>
    </div>
    <p className="print-only landlord-print-note">From public NYC records via {BRAND.name}. Records may be late or incomplete.</p>
  </section>
}
