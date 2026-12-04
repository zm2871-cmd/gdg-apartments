import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bookmark, GitCompareArrows } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { DISCOVERY_CATEGORIES, DISCOVERY_LABELS } from '../../../shared/discovery'
import { useAuth } from '../app/AuthContext'
import { useWorkspace } from '../app/workspace'
import type { RatedCandidate } from '../services/discovery-model'
import { prepareDiscoveryReport } from '../services/discovery'
import SaveAccess from './SaveAccess'
import { GradeBadge } from './ui'

type Action = 'report' | 'compare' | 'save'
export function DiscoveryPropertyResult({ row, rank, synthetic = false }: { row: RatedCandidate; rank?: number; synthetic?: boolean }) {
  const { candidate } = row
  const { discovery, compareIds, setCompareIds, savedIds, savedLoading, savedError, saveBuilding } = useWorkspace()
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const [preparedId, setPreparedId] = useState(candidate.reportId)
  const [pending, setPending] = useState<Action>()
  const [error, setError] = useState('')
  const [access, setAccess] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const id = candidate.reportId ?? preparedId
  const comparing = !!id && compareIds.includes(id)
  const saved = !!id && savedIds.includes(id)

  async function resolve(signal: AbortSignal): Promise<string> {
    if (id) return id
    if (!discovery || !candidate.bbl) throw new Error('A building report is not available yet.')
    const reportId = await prepareDiscoveryReport(discovery, candidate.bbl, signal)
    signal.throwIfAborted()
    setPreparedId(reportId)
    return reportId
  }
  async function act(action: Action) {
    if (active.current) return
    if (action === 'save' && synthetic) return
    const controller = new AbortController()
    active.current = controller
    setError('')
    setPending(action)
    try {
      const reportId = await resolve(controller.signal)
      controller.signal.throwIfAborted()
      if (action === 'report') navigate('/building/' + encodeURIComponent(reportId))
      if (action === 'compare') setCompareIds(comparing ? compareIds.filter(value => value !== reportId) : [...compareIds, reportId])
      if (action === 'save') {
        if (!user) setAccess(true)
        else await saveBuilding(reportId, !saved)
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'This action could not finish.')
    } finally {
      active.current = null
      if (!controller.signal.aborted) setPending(undefined)
    }
  }

  return <DiscoveryPropertyCard row={row} rank={rank} actions={<>
    <div className="discovery-property-actions">
      <button type="button" className="button secondary small" disabled={!!pending} aria-busy={pending === 'report'} onClick={() => void act('report')}>{pending === 'report' ? 'Opening report…' : 'View report'}</button>
      <button type="button" className="button secondary small" disabled={!!pending} aria-busy={pending === 'compare'} aria-pressed={comparing} onClick={() => void act('compare')}>
        <GitCompareArrows size={15} aria-hidden="true" /> {pending === 'compare' ? 'Adding…' : comparing ? 'Remove from compare' : 'Compare'}</button>
      <button type="button" className="button secondary small" disabled={!!pending || synthetic || loading || (!!user && (savedLoading || !!savedError))}
        aria-busy={pending === 'save'} aria-pressed={saved}
        title={synthetic ? 'Fictional properties cannot be saved.' : savedError || undefined} onClick={() => void act('save')}>
        <Bookmark size={15} aria-hidden="true" /> {pending === 'save' ? 'Saving…' : saved ? 'Saved' : 'Save'}</button>
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {access && id && <SaveAccess target={{ kind: 'building', id }} close={() => setAccess(false)} />}
  </>} />
}

export function DiscoveryPropertyCard({ row, rank, actions }: { row: RatedCandidate; rank?: number; actions?: ReactNode }) {
  const { candidate, rating, eligibility } = row
  const categories = DISCOVERY_CATEGORIES.flatMap(key => rating.categories[key] ? [{ key, value: rating.categories[key]! }] : [])
    .sort((a, b) => b.value.score - a.value.score)
  const interpretable = categories.filter(item => item.key !== 'affordability' || candidate.availability === 'verified_available')
  const strengths = interpretable.filter(item => item.value.score >= 70).slice(0, 2).map(item => DISCOVERY_LABELS[item.key])
  const concerns = interpretable.filter(item => item.value.score < 60).slice(-2).map(item => DISCOVERY_LABELS[item.key])
  return <article className="discovery-property-card">
    <div className="discovery-property-rank" aria-label={rank ? `Rank ${rank}` : 'Not ranked'}>{rank ? `#${rank}` : '—'}</div>
    <div className="discovery-property-content">
      <div className="discovery-property-head"><div><h3>{candidate.address}</h3>
        <p className="muted">{[candidate.neighborhood, candidate.borough].filter(Boolean).join(' · ') || 'New York City'}</p></div>
        <GradeBadge letter={rating.grade === 'N/A' ? null : rating.grade} /></div>
      <p className="discovery-property-rating"><strong key={rating.score === null ? 'pending' : Math.round(rating.score)} className="discovery-rating-value">
        {rating.score === null ? 'Personalized rating pending more evidence' : `Personalized rating ${Math.round(rating.score)}/100`}</strong>
        <span> · {Math.round(rating.confidence * 100)}% confidence · {Math.round(rating.coverage * 100)}% coverage</span></p>
      <p className="discovery-property-availability">{candidate.availability === 'verified_available'
        ? 'Verified rental listing' : 'Recommended building · Rental availability and price unverified'}</p>
      {(strengths.length > 0 || concerns.length > 0 || rating.warnings.length > 0 || eligibility === 'unknown') &&
        <div className="discovery-property-notes">
          {strengths.length > 0 && <p><strong>Strengths:</strong> {strengths.join(', ')}</p>}
          {concerns.length > 0 && <p><strong>Concerns:</strong> {concerns.join(', ')}</p>}
          {rating.warnings.length > 0 && <p><strong>Concerns:</strong> {rating.warnings.length} unresolved hazard {rating.warnings.length === 1 ? 'warning' : 'warnings'}</p>}
          {eligibility === 'unknown' && <p>Some preferences, including any rent limit, cannot be verified with available evidence.</p>}
        </div>}
      {actions}
    </div>
  </article>
}
