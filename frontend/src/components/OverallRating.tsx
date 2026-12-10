import { DISCOVERY_CATEGORIES, DISCOVERY_LABELS, type rateDiscovery } from '../../../shared/discovery'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import type { BuildingReport } from '../domain'
import { ratingForReport } from '../services/discovery-model'
import { GradeBadge } from './ui'

type Rating = ReturnType<typeof rateDiscovery>

export function RatingMetrics({ rating, badge = true }: { rating: Rating; badge?: boolean }) {
  return <div className="overall-rating-metrics">
    <p><strong>{Math.floor(rating.score + 1e-9)}</strong><span> / 100</span>
      {badge && rating.grade !== 'N/A' && <> <GradeBadge letter={rating.grade} /></>}
      {rating.estimated && <span> · Estimated</span>}</p>
    <p>{Math.floor(rating.confidence * 100 + 1e-9)}% confidence · {rating.confidenceLabel}</p>
  </div>
}

export function OverallRating({ report }: { report: BuildingReport }) {
  const { preferences } = useDiscoveryPreferences()
  const rating = ratingForReport(report, preferences)
  return <section className="panel overall-rating" aria-labelledby="overall-rating-title">
    <h2 id="overall-rating-title">Overall rating</h2>
    <RatingMetrics rating={rating} />
    {rating.warnings.length > 0 && <p className="inline-error">{rating.warnings.length} unresolved hazard {rating.warnings.length === 1 ? 'warning' : 'warnings'}</p>}
    <details>
      <summary>Rating evidence</summary>
      {rating.estimated ? <p>{rating.estimateScope === 'baseline'
        ? 'No building evidence applies to this rating. The starting score is 75.'
        : `Based on cached ${rating.estimateScope === 'local' ? 'nearby' : rating.estimateScope === 'city' ? 'citywide' : 'borough'} comparables.`}</p>
        : <dl className="overall-rating-evidence">{DISCOVERY_CATEGORIES.map(category => {
          const observation = rating.categories[category]
          return observation && <div key={category}><dt>{DISCOVERY_LABELS[category]}</dt>
            <dd>{Math.floor(observation.score)}/100 · {observation.sources.join(', ')}</dd></div>
        })}</dl>}
      {rating.warnings.length > 0 && <ul>{rating.warnings.map(warning => <li key={warning.id}>
        {/^https:\/\//i.test(warning.url ?? '') ? <a href={warning.url} target="_blank" rel="noreferrer">{warning.description}</a> : warning.description}
      </li>)}</ul>}
    </details>
  </section>
}
