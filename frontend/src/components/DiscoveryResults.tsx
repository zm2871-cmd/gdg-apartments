import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DISCOVERY_CATEGORIES, DISCOVERY_LABELS } from '../../../shared/discovery'
import { GradeBadge } from './ui'
import type { RatedCandidate } from '../services/discovery-model'

export type { RatedCandidate } from '../services/discovery-model'

export function CandidatePreview({ row, onSelect, selected = false, expanded = true, actions }: {
  row: RatedCandidate; onSelect?: (id: string) => void; selected?: boolean; expanded?: boolean; actions?: ReactNode
}) {
  const { candidate, rating, eligibility } = row
  const address = [candidate.neighborhood, candidate.borough].filter(Boolean).join(' · ')
  return <article className={'panel discovery-candidate' + (selected ? ' is-selected' : '')}>
    <div className="discovery-candidate-heading">
      <div><h3>{onSelect ? <button type="button" className="text-link candidate-select" aria-pressed={selected}
        onClick={() => onSelect(candidate.id)}>{candidate.address}</button> : candidate.address}</h3>
        <p className="muted">{address || 'New York City'}</p></div>
      <GradeBadge letter={rating.grade === 'N/A' ? null : rating.grade} />
    </div>
    <p className="discovery-evidence-note">{rating.score === null
      ? `Rating unavailable · ${Math.round(rating.coverage * 100)}% source coverage`
      : `Provisional score ${Math.round(rating.score)}/100 · ${Math.round(rating.confidence * 100)}% confidence`}</p>
    {expanded && <>
      <p className="discovery-evidence-note muted">{rating.score !== null && `${Math.round(rating.coverage * 100)}% source coverage · `}
        {candidate.availability === 'unknown' ? 'Rental availability unknown' : 'Verified rental'}</p>
      {eligibility === 'unknown' && <p className="discovery-evidence-note muted">Some dealbreakers could not be checked with available evidence.</p>}
      {rating.warnings.length > 0 && <p className="inline-error">{rating.warnings.length} unresolved hazard {rating.warnings.length === 1 ? 'warning' : 'warnings'}</p>}
      <details><summary>Rating evidence</summary><dl className="discovery-evidence-list">
      {DISCOVERY_CATEGORIES.map(category => {
        const item = rating.categories[category]
        return <div key={category}><dt>{DISCOVERY_LABELS[category]}</dt>
          <dd>{item ? Math.round(item.score) + '/100 · ' + item.sources.join(', ') : 'Unavailable'}</dd></div>
      })}
      </dl></details>
      {candidate.reportId ? <Link className="text-link" to={'/building/' + encodeURIComponent(candidate.reportId)}>
        Open report <ArrowRight size={16} aria-hidden="true" />
      </Link> : actions}
    </>}
  </article>
}
