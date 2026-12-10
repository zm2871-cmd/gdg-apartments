import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { MessageSquare, X } from 'lucide-react'
import type { BuildingComparison, RatingPreferences, ShortlistAdvice } from '../domain'
import type { HousingDataProvider } from '../services/contracts'
import type { DiscoveryPreferences } from '../../../shared/discovery'
import { ErrorPanel, Skeleton } from './ui'

type Result = {key: string} & ({status: 'loading'} | {status: 'success'; advice: ShortlistAdvice} | {status: 'error'; message: string})
export function ShortlistAdvisor({comparison, preferences, service, accountId, ratingPriorities}: {
  comparison: BuildingComparison; preferences: RatingPreferences; service: HousingDataProvider; accountId?: string; ratingPriorities?: DiscoveryPreferences
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const [situation, setSituation] = useState('')
  const [result, setResult] = useState<Result>()
  const pending = useRef<AbortController | null>(null)
  const comparisonKey = useMemo(() => JSON.stringify([comparison, preferences, accountId, ratingPriorities]), [comparison, preferences, accountId, ratingPriorities])
  const key = comparisonKey + situation
  const current = result?.key === key ? result : undefined
  useEffect(() => {
    pending.current?.abort()
    setSituation('')
    setResult(undefined)
  }, [accountId])
  useEffect(() => {
    setResult(undefined)
    return () => {pending.current?.abort()}
  }, [key, service])
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
  }, [open])
  useEffect(() => {
    if (!closing) return
    const timeout = window.setTimeout(() => {
      dialog.current?.close(); setOpen(false); setClosing(false); launcher.current?.focus()
    }, 220)
    return () => window.clearTimeout(timeout)
  }, [closing])
  if (comparison.reports.length < 2 || comparison.reports.length > 3 || !service.explainShortlist) return null

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (current?.status === 'loading' || situation.trim().length > 300) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setResult({key, status: 'loading'})
    try {
      const advice = await service.explainShortlist!({comparison, preferences, accountId, ratingPriorities, situation: situation.trim() || undefined}, controller.signal)
      if (!controller.signal.aborted) setResult({key, status: 'success', advice})
    } catch (error) {
      if (!controller.signal.aborted) setResult({key, status: 'error', message: error instanceof Error ? error.message : 'Shortlist answer unavailable. Try again.'})
    } finally {
      if (pending.current === controller) pending.current = null
    }
  }
  const advice = current?.status === 'success' ? current.advice : undefined
  const addresses = new Map(comparison.reports.map(report => [report.building.id, report.building.address]))
  return <>
    <button ref={launcher} className="button primary assistant-launcher" aria-haspopup="dialog" aria-controls={id + '-dialog'} aria-expanded={open}
      onClick={() => setOpen(true)}><MessageSquare size={18} /> Shortlist assistant</button>
    <dialog ref={dialog} id={id + '-dialog'} className={'assistant-drawer shortlist-drawer' + (closing ? ' is-closing' : '')}
      aria-labelledby={id + '-title'} onCancel={event => {event.preventDefault(); setClosing(true)}}
      onClick={event => {if (event.target === dialog.current) setClosing(true)}}>
      <div className="assistant-drawer-inner">
        <header className="assistant-drawer-header"><div><h2 id={id + '-title'}><MessageSquare size={19} /> Shortlist assistant</h2><p>Your building comparison</p></div>
          <button className="assistant-close" aria-label="Close shortlist assistant" onClick={() => setClosing(true)}><X size={21} /></button>
        </header>
        <div className="shortlist-drawer-content shortlist-advisor">
    <p className="section-intro">{ratingPriorities ? 'Explain the building ratings using your priorities and the available records.' : 'Explain the record comparison and its data gaps.'}</p>
    <form onSubmit={submit}>
      <label htmlFor={id + '-situation'}>Anything about your situation? <span className="muted">(optional)</span></label>
      <textarea id={id + '-situation'} maxLength={300} rows={2} value={situation}
        placeholder="e.g. light sleeper, work from home, have a dog"
        aria-describedby={id + '-hint ' + id + '-count'} onChange={event => {
          pending.current?.abort(); setResult(undefined); setSituation(event.target.value)
        }} />
      <div className="shortlist-input-notes"><p id={id + '-hint'}>Describe your needs, not personal details such as religion, ethnicity or family status.</p>
        <span id={id + '-count'}>{situation.length}/300</span></div>
      <button className="button primary" type="submit" disabled={current?.status === 'loading'}>Ask about this shortlist</button>
    </form>
    {current?.status === 'loading' && <Skeleton label="Preparing your shortlist answer" variant="rows" count={2} />}
    {current?.status === 'error' && <ErrorPanel message={current.message} />}
    {advice && <div className="shortlist-answer" aria-live="polite">
      {advice.mode !== 'ai' && <p className="shortlist-mode">{advice.mode === 'example' ? 'Example — not AI-generated.' : 'AI unavailable. Showing the ranking explanation.'}</p>}
      <p className="shortlist-summary">{advice.summary}</p>
      <div className="shortlist-advice-grid">{advice.buildings.map(building => <article key={building.id} className="shortlist-advice-card">
        <div className="shortlist-card-heading"><h3>{addresses.get(building.id)}</h3>
          {building.fit && advice.mode !== 'fallback' && <span className={'shortlist-fit grade-' + ({great: 'A', ok: 'C', poor: 'D'} as const)[building.fit]}>
            {({great: 'Great fit', ok: 'OK fit', poor: 'Poor fit'} as const)[building.fit]}</span>}</div>
        <ul>{building.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
      </article>)}</div>
      {(advice.watchOuts.length > 0 || advice.dataGaps.length > 0) && <div className="shortlist-notes">
        {advice.watchOuts.length > 0 && <div><h3>Watch outs</h3><ul>{advice.watchOuts.map(note => <li key={note}>{note}</li>)}</ul></div>}
        {advice.dataGaps.length > 0 && <div><h3>Data gaps</h3><ul>{advice.dataGaps.map(note => <li key={note}>{note}</li>)}</ul></div>}
      </div>}
      <p className="shortlist-footer">{advice.mode === 'ai' ? 'AI-generated from public records. Check the records above before deciding. Not legal advice.'
        : advice.mode === 'example' ? 'Fictional sample records. Not a real-building recommendation.' : 'Based on ranking calculations and public records. Check the records above before deciding. Not legal advice.'}</p>
    </div>}
        </div>
      </div>
    </dialog>
  </>
}
