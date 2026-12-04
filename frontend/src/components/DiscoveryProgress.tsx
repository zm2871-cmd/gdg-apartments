import { areaDiscoveryEvidence, rateDiscovery, type DiscoveryPreferences } from '../../../shared/discovery'
import type { DiscoveryArea, DiscoveryProgress as SearchProgress } from '../services/discovery'

function completion(reason?: string, canContinue = false) {
  if (reason === 'Search request budget reached' || reason === 'Search time budget reached' || reason === 'Search limit reached') {
    return canContinue ? 'Search limit reached. Continue to look for more buildings.' : 'Search limit reached.'
  }
  if (reason === 'No matching NYC search area') return 'No matching area was found in NYC.'
  if (reason === 'This continuation expired. Start a new search.') return 'This search expired. Start again to look for more buildings.'
  return ''
}

export function DiscoveryProgress({ areas, progress, phase, preferences, evaluatedCount, ratedCount, averageConfidence, averageCoverage, onCancel }: {
  areas: DiscoveryArea[]; progress?: SearchProgress; phase: 'idle' | 'running' | 'done' | 'cancelled' | 'error'
  preferences: DiscoveryPreferences; evaluatedCount: number; ratedCount: number; averageConfidence: number; averageCoverage: number; onCancel: () => void
}) {
  if (phase === 'idle') return null
  const location = areas.filter(area => (area.level === 'neighborhood' || area.level === 'borough') &&
    (phase === 'running' || area.status !== 'investigating'))
    .sort((a, b) => Number(a.status === 'investigating') - Number(b.status === 'investigating')).slice(0, 6)
  const completionMessage = phase === 'done' ? completion(progress?.reason, Boolean(progress?.cursor)) : ''
  return <section className="discovery-live" aria-labelledby="discovery-live-title">
    <div className="discovery-live-head"><div><h2 id="discovery-live-title">{phase === 'running' ? 'Searching NYC buildings' : phase === 'cancelled' ? 'Search canceled' : phase === 'done' ? 'Search finished' : 'Search interrupted'}</h2>
      <p role="status">{evaluatedCount || progress || phase !== 'running'
        ? `${evaluatedCount} ${evaluatedCount === 1 ? 'building' : 'buildings'} evaluated · ${ratedCount} with a personalized rating`
        : 'Looking for buildings in your chosen area…'}</p></div>
      {phase === 'running' && <button type="button" className="button secondary small" onClick={onCancel}>Cancel search</button>}</div>
    {location.length > 0 && <div className="discovery-live-areas"><h3>{location.some(area => area.status === 'investigating') ? 'Areas being investigated' : 'Areas investigated'}</h3><ul>{location.map(area => {
      const rating = rateDiscovery(areaDiscoveryEvidence(area.stats), preferences)
      return <li key={area.id}><span>{area.label}</span><strong>{rating.score === null
        ? area.status === 'investigating' ? 'Investigating' : 'Rating unavailable' : `${Math.round(rating.score)}/100`}</strong></li>
    })}</ul></div>}
    {ratedCount > 0 && <p className="discovery-live-measures">Current results: {Math.round(averageCoverage * 100)}% average evidence coverage · {Math.round(averageConfidence * 100)}% average confidence.</p>}
    <p className="discovery-live-coverage">{progress?.exact ? 'Search coverage complete for this area.' : 'Search coverage is partial; more buildings may qualify.'}
      {completionMessage && ` ${completionMessage}`}</p>
  </section>
}
