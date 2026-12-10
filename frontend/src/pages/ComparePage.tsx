import { useState, type CSSProperties } from 'react'
import { GitCompareArrows, Plus, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useRequest } from '../app/useRequest'
import { useAuth } from '../app/AuthContext'
import { useWorkspace } from '../app/workspace'
import { AddressSearch } from '../components/AddressSearch'
import SaveAccess from '../components/SaveAccess'
import { ShortlistAdvisor } from '../components/ShortlistAdvisor'
import { RatingEditor } from '../components/RatingEditor'
import { DiscoveryPriorityReminder } from '../components/DiscoveryPriorityReminder'
import { EmptyState, ErrorPanel, GradeBadge, ReportLink, Skeleton } from '../components/ui'
import { categories, categoryLabels, formatDate, locality, type Building, type BuildingComparison, type BuildingReport } from '../domain'
import { samplePreviews } from '../services/mock'
import { defaultPreferences } from '../services/preferences'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import { ratingForReport } from '../services/discovery-model'
import { RatingMetrics } from '../components/OverallRating'
import { compareBuildingRatings } from '../../../shared/discovery'
import { rankShortlist } from '../../../src/lib/scoring'

const sampleIds = samplePreviews.map(({ building }) => building.id)

export default function ComparePage() {
  const { housing, cloudSaved, savedIds, savedLoading, savedError, retrySaved, compareIds, setCompareIds, preferences } = useWorkspace()
  const { user, loading } = useAuth()
  const { preferences: discoveryPreferences } = useDiscoveryPreferences()
  const [params, setParams] = useSearchParams()
  const linkedIds = housing.mode === 'api' ? params.get('ids')?.split(',') : undefined
  const linkedSelection = linkedIds && linkedIds.length <= 3 && linkedIds.every(id => /^nyc-[a-f0-9]{24}$/.test(id))
    ? [...new Set(linkedIds)] : undefined
  const accountMode = housing.mode === 'api' && !!user
  const selectedIds = linkedSelection ?? compareIds
  const ready = !loading
  const [saveAccess, setSaveAccess] = useState(false)
  const [replace, setReplace] = useState<string>()
  const [error, setError] = useState('')
  const [saveNotice, setSaveNotice] = useState('')
  const [savingComparison, setSavingComparison] = useState(false)

  async function saveComparison() {
    if (!cloudSaved || savingComparison) return
    if (!user) {setSaveAccess(true); return}
    setSavingComparison(true)
    setSaveNotice('')
    setError('')
    try {
      await cloudSaved.saveComparison(selectedIds, user.id)
      retrySaved()
      setSaveNotice('Comparison saved.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save this comparison.')
    } finally {
      setSavingComparison(false)
    }
  }
  const inputPreferences = housing.mode === 'api' ? defaultPreferences(housing.scoring) : preferences
  const { state, retry } = useRequest<BuildingComparison | BuildingReport>(
    signal => selectedIds.length === 1 ? housing.getBuildingReport(selectedIds[0], signal) : housing.compareBuildings(selectedIds, inputPreferences, signal),
    JSON.stringify([selectedIds, inputPreferences]), ready && selectedIds.length > 0,
  )
  const { state: savedState, retry: retrySavedReports } = useRequest(
    signal => Promise.allSettled(savedIds.map(id => housing.getBuildingReport(id, signal))),
    JSON.stringify(savedIds), accountMode && ready && savedIds.length > 0,
  )
  const result = state.status === 'success' ? state.data : undefined
  const original = result && 'reports' in result ? result : undefined
  const comparison = original?.details && original.method === 'relative_shortlist' ? (() => {
    const ranked = rankShortlist(original.reports.map(report => report.building.id), original.details.categories.map(detail => ({
      ...detail, close: detail.close ?? false, values: detail.values.map(value => ({
        id: value.id, burden: value.burden, evidenceIds: value.evidenceIds,
      })),
    })), preferences.weights)
    return {...original, details: ranked.details, weighted: ranked.ranked, recommendedId: ranked.recommendedBuildingId}
  })() : original
  const reports = comparison?.reports ?? (result && 'building' in result ? [result] : [])
  const ratedReports = compareBuildingRatings(reports.map(report => ({
    id: report.building.id, address: report.building.address, report, rating: ratingForReport(report, discoveryPreferences),
  }))).ordered
  const useBuildingRatings = reports.every(report => !report.building.sample && report.discoveryEvidence)
  const shortlistDetails = comparison?.method === 'relative_shortlist' && reports.length > 1 ? comparison.details ?? undefined : undefined
  const canAdd = selectedIds.length < 3 || !!replace
  const replacement = reports.find(report => report.building.id === replace)

  function update(ids: string[]) {
    setError('')
    try {
      setCompareIds(ids)
      setReplace(undefined)
      setSaveNotice('')
      if (params.has('ids')) {
        const next = new URLSearchParams(params)
        next.delete('ids')
        setParams(next, { replace: true })
      }
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not update your shortlist.') }
  }

  async function add(building: Building, signal: AbortSignal) {
    const resolved = await housing.resolveBuilding(building, signal)
    signal.throwIfAborted()
    if (selectedIds.includes(resolved.id)) throw new Error('That building is already in your comparison.')
    update(replace ? selectedIds.map(id => id === replace ? resolved.id : id) : [...selectedIds, resolved.id])
  }

  if (loading) return <div className="container page"><Skeleton variant="rows" label="Loading your shortlist" /></div>

  return <div className="container page">
    <div className="page-heading"><p className="eyebrow"><GitCompareArrows size={15} /> Your shortlist</p>
      <h1>Compare buildings</h1><p>Review the available records for two or three buildings side by side.</p></div>
    <DiscoveryPriorityReminder />
    <RatingEditor />
    {error && <ErrorPanel message={error} />}
    {cloudSaved && comparison && reports.every(report => !report.building.sample) && <div className="action-row">
      <button type="button" className="button secondary" disabled={savingComparison} aria-busy={savingComparison}
        onClick={() => void saveComparison()}>{savingComparison ? 'Saving…' : 'Save comparison'}</button>
      {saveNotice && <p role="status">{saveNotice}</p>}
    </div>}
    {saveAccess && <SaveAccess target={{kind:'comparison', ids:selectedIds}} close={() => setSaveAccess(false)} />}
    {canAdd && <section className="panel compare-picker" aria-labelledby="compare-picker-title">
      <div className="panel-heading"><h2 id="compare-picker-title">{replace ? 'Replace ' + (replacement?.building.address ?? 'building') : 'Add a building'}</h2>
        {replace ? <button className="button secondary small" onClick={() => setReplace(undefined)}>Cancel replacement</button> : <span>{selectedIds.length} of 3 selected</span>}
      </div>
      {accountMode && savedIds.length > 0 && (savedState.status === 'loading' ? <Skeleton variant="rows" label="Loading saved buildings" count={1} />
          : savedState.status === 'error' ? <ErrorPanel message={savedState.error.message} retry={retrySavedReports} />
            : <div className="action-row">{savedState.data.flatMap(item => item.status === 'fulfilled' ? [item.value] : [])
              .filter(report => !selectedIds.includes(report.building.id))
              .map(report => <button key={report.building.id} className="button secondary small" onClick={() =>
                update(replace ? selectedIds.map(id => id === replace ? report.building.id : id) : [...selectedIds, report.building.id])}>
                {report.building.address}</button>)}
              <Link className="button secondary small" to="/saved">Manage saved buildings</Link></div>)}
        {savedError && <ErrorPanel message={savedError} retry={retrySaved} />}
        <><AddressSearch key={replace ?? 'add'} label={replace ? 'Replacement address' : 'Address to compare'} button={replace ? 'Replace' : 'Add building'} placeholder="e.g. 150 W 10th St" onChoose={add} />
          <p className="muted">Choose an address from the suggestions or add a building from <Link to="/saved">Saved</Link>.</p></>
    </section>}
    {selectedIds.length === 0 ? <EmptyState title="Your comparison is empty"
      action={housing.mode === 'mock' ? <button className="button primary" onClick={() => update(sampleIds)}><Plus size={16} /> Compare two sample buildings</button> : undefined}>
      Add at least two buildings to compare their reports.
    </EmptyState> : state.status === 'loading' ? <Skeleton variant="compare" label="Loading building comparison" count={selectedIds.length} /> :
      state.status === 'error' ? <><ErrorPanel message={state.error.message} retry={retry} /><div className="action-row">
        <button className="button secondary" onClick={() => update([])}>Clear selection</button>
      </div></> : <>
        {reports.length === 1 && <p className="compare-notice">Add another building to compare.</p>}
        {comparison?.method === 'relative_shortlist' && comparison.details && <section className="panel compare-summary" aria-labelledby="compare-summary-title">
          <h2 id="compare-summary-title">Record-by-record comparison</h2>
          <p>{comparison.details.reason}</p>
          {comparison.details.priorities && comparison.details.priorities.totalWeight > 0 && <p><strong>Your priorities used:</strong>{' '}
            {Math.round(comparison.details.priorities.share * 100)}% of your priority weight could be compared
            {comparison.details.priorities.excluded.length > 0 && <> (not {comparison.details.priorities.excluded
              .map(category => categoryLabels[category]).join(', ')})</>}.</p>}
          <p><strong>Compared:</strong> {comparison.sharedCategories.length
            ? comparison.sharedCategories.map(category => categoryLabels[category]).join(', ') : 'No categories with comparable records'}.</p>
          {comparison.missingCategories.length > 0 && <p><strong>Left out:</strong> {comparison.missingCategories
            .map(category => categoryLabels[category]).join(', ')}. Open the calculation details to see why.</p>}
          {comparison.details.status === 'ranked' && <ol>{[...comparison.weighted].filter(row => row.value !== null)
            .sort((a, b) => a.value! - b.value!).map(row => <li key={row.id}>
              <Link to={'/building/' + encodeURIComponent(row.id)}>{reports.find(report => report.building.id === row.id)?.building.address ?? row.id}</Link>
            </li>)}</ol>}
          <div className="grade-legend">
            <div className="grade-legend-heading"><strong>Shortlist grades</strong>
              <span className="grade-legend-badges">{(['A', 'B', 'C', 'D', 'F'] as const).map(letter => <GradeBadge key={letter} letter={letter} />)}</span>
            </div>
            <p>Grades compare these buildings with each other only, in five even bands. A is the best of your shortlist and F the worst. An F is not a citywide grade.</p>
          </div>
          <p className="muted">Rankings compare available records. Fewer records do not mean fewer problems or a safer building.</p>
          <details className="ranking-details"><summary>Ranking details</summary>
            {comparison.details.categories.map(detail => <section className="ranking-category" key={detail.category}>
              <h3>{categoryLabels[detail.category]}{detail.comparable && detail.close && <span className="muted"> · about the same</span>}</h3>
              {!detail.comparable ? <p>{detail.reason ?? 'Not enough comparable data.'}</p> : <>
                {detail.reason && <p>{detail.reason}</p>}
                <p className="ranking-metric">{detail.measure === 'per_100_units' ? 'Recorded issue burden per 100 units' : 'Recorded nearby noise within 200 meters'} · {detail.sources.join(', ')}</p>
                {detail.values.map(value => {
                  const report = reports.find(item => item.building.id === value.id)
                  const issues = value.evidenceIds.flatMap(id => report?.issues.find(issue => issue.id === id) ?? [])
                  return <div className="ranking-building-evidence" key={value.id}>
                    <div className="ranking-building-heading"><strong>{report?.building.address ?? value.id}</strong>
                      <span className="ranking-burden">{value.burden?.toFixed(1) ?? 'Unavailable'}</span></div>
                    {issues.length ? <ul>{issues.slice(0, 3).map(issue => <li key={issue.id}>{issue.description} · <time dateTime={issue.date}>{formatDate(issue.date)}</time> · {issue.source.url
                      ? <a href={issue.source.url} target="_blank" rel="noreferrer">{issue.source.label}</a> : issue.source.label}</li>)}</ul>
                      : <p className="muted">No matching records. Issues may still exist.</p>}
                    {issues.length > 3 && <p className="muted">Showing three of {issues.length} supporting records. <Link to={'/building/' + encodeURIComponent(value.id)}>View the full report</Link>.</p>}</div>
                })}
              </>}
            </section>)}
          </details>
        </section>}
        {comparison && reports.length >= 2 && reports.length <= 3 &&
          <ShortlistAdvisor accountId={user?.id} comparison={comparison} preferences={preferences} service={housing}
            ratingPriorities={useBuildingRatings ? discoveryPreferences : undefined} />}
        {comparison && comparison.method !== 'relative_shortlist' && <div className="compare-notice">
          <p>{comparison.sharedCategories.length ? 'Comparable categories: ' + comparison.sharedCategories.map(key => categoryLabels[key]).join(', ') + '.' : 'Comparable category scores are unavailable.'}</p>
          {comparison.missingCategories.length > 0 && <p>Missing comparable data: {comparison.missingCategories.map(key => categoryLabels[key]).join(', ')}.</p>}
        </div>}
        <div className="compare-grid" style={{ '--columns': reports.length, '--value-rows': comparison ? 10 : 9 } as CSSProperties}>
          {ratedReports.map(({ report, rating }) => <article className="panel compare-building" key={report.building.id}>
            <div className="compare-building-header">
              {report.building.sample && <span className="eyebrow">Sample building</span>}
              <h2>{report.building.address}</h2><p className="muted">{locality(report.building)}</p>
              <RatingMetrics rating={rating} />
              <ReportLink id={report.building.id} />
            </div>
            <dl className="comparison-values">
              {shortlistDetails ? <>
                {!useBuildingRatings && <div><dt>Shortlist grade</dt><dd>{(() => {
                  const grade = comparison!.weighted.find(row => row.id === report.building.id)?.grade
                  return grade ? <GradeBadge letter={grade} /> : <span className="muted">Not graded</span>
                })()}</dd></div>}
                {categories.map(category => <div key={category}><dt>{categoryLabels[category]}</dt>
                  <dd><ShortlistCell detail={shortlistDetails.categories.find(row => row.category === category)} id={report.building.id} /></dd></div>)}
              </> : <>
                {categories.map(category => <div key={category}><dt>{categoryLabels[category]}</dt>
                  <dd><GradeBadge letter={report.grades.find(grade => grade.category === category)?.letter ?? null} /></dd></div>)}
              </>}
              {comparison && !useBuildingRatings && <div><dt>{comparison.method === 'relative_shortlist' ? 'Shortlist order' : comparison.scoreLabel}</dt><dd><strong>
                {comparison.method === 'relative_shortlist' ? comparison.details?.status === 'ranked'
                  ? (() => { const position = [...comparison.weighted].filter(row => row.value !== null).sort((a, b) => a.value! - b.value!)
                    .findIndex(row => row.id === report.building.id); return position < 0 ? 'Unavailable' : `${position + 1} of ${reports.length}` })()
                  : 'No clear order' : comparison.weighted.find(row => row.id === report.building.id)?.value?.toFixed(1) ?? 'Unavailable'}</strong></dd></div>}
              <div><dt>Proximity</dt><dd>{report.proximity ?? 'Unavailable'}</dd></div>
              <div className="comparison-recent"><dt>Recent issues</dt><dd>{report.issues.length ? <ul>{report.issues.slice(0, 2).map(issue =>
                <li key={issue.id}>{issue.title} <time dateTime={issue.date}>{formatDate(issue.date)}</time></li>)}</ul> : 'No recent issues supplied'}</dd></div>
            </dl>
            <div className="action-row compare-card-actions">
              <button className="button secondary small" onClick={() => {
                setReplace(report.building.id)
                requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.compare-picker input')?.focus())
              }}>Replace<span className="sr-only"> {report.building.address}</span></button>
              <button className="button secondary small" onClick={() => update(selectedIds.filter(id => id !== report.building.id))}>
                <X size={14} /> Remove<span className="sr-only"> {report.building.address}</span></button>
            </div>
          </article>)}
        </div>
      </>}
  </div>
}

type ShortlistCategory = NonNullable<BuildingComparison['details']>['categories'][number]

function ShortlistCell({ detail, id }: { detail?: ShortlistCategory; id: string }) {
  const grade = detail?.values.find(value => value.id === id)?.grade
  if (grade) return <GradeBadge letter={grade} />
  return <span className="muted">{!detail?.comparable ? 'Not compared' : detail.close ? 'About the same' : 'Not a priority'}</span>
}
