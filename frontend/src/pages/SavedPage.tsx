import { useState } from 'react'
import { Bookmark, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useRequest } from '../app/useRequest'
import { useAuth } from '../app/AuthContext'
import { useWorkspace } from '../app/workspace'
import { BuildingActions, EmptyState, ErrorPanel, ReportLink, Skeleton } from '../components/ui'
import { locality } from '../domain'

export default function SavedPage() {
  const { housing, cloudSaved, savedIds, savedComparisons, savedLoading, savedError, retrySaved, saveBuilding } = useWorkspace()
  const { user, loading } = useAuth()
  const [comparisonError, setComparisonError] = useState('')
  const [removing, setRemoving] = useState<string>()

  async function removeComparison(id: string) {
    if (!user || !cloudSaved || removing) return
    setRemoving(id)
    setComparisonError('')
    try {
      await cloudSaved.removeComparison(id, user.id)
      retrySaved()
    } catch (error) {
      setComparisonError(error instanceof Error ? error.message : 'Could not remove the saved comparison.')
    } finally {
      setRemoving(undefined)
    }
  }
  const { state, retry } = useRequest(signal => Promise.allSettled(savedIds.map(id => housing.getBuildingReport(id, signal))),
    JSON.stringify(savedIds), !savedLoading && savedIds.length > 0)
  const count = savedIds.length

  return <div className="container page">
    <div className="page-heading"><p className="eyebrow"><Bookmark size={15} /> Your shortlist</p>
      <h1>Saved properties</h1><p>{housing.mode === 'mock' ? 'Revisit sample buildings saved in this browser.' : 'Revisit buildings saved to your account.'}</p></div>
    {housing.mode === 'api' && !user && !loading ? <EmptyState title="Keep track of your shortlist"
      action={<div className="action-row"><Link className="button primary" to="/signup?next=%2Fsaved">Sign up</Link>
        <Link className="button secondary" to="/login?next=%2Fsaved">Log in</Link></div>}>
      A verified account lets you save properties and comparisons across devices.
    </EmptyState> : savedLoading ? <Skeleton variant="rows" label="Loading saved properties" /> :
      savedError ? <ErrorPanel message={savedError} retry={retrySaved} /> :
      !count ? <EmptyState title="No saved properties yet" action={<Link className="button primary" to="/search">Search buildings</Link>}>
        Save a building from its report to find it here.
      </EmptyState> : state.status === 'loading' ? <Skeleton variant="rows" label="Loading saved reports" count={Math.min(3, count)} /> :
      state.status === 'error' ? <ErrorPanel message={state.error.message} retry={retry} /> :
      <ul className="saved-list">{state.data.map((item, index) => item.status === 'fulfilled' ?
        <li className="panel saved-card" key={item.value.building.id}>
          <div><p className="eyebrow">{item.value.building.sample ? 'Sample building' : item.value.building.borough}</p>
            <h2>{item.value.building.address}</h2>
            <p className="saved-location muted"><MapPin size={15} />{locality(item.value.building)}</p>
            <ReportLink id={item.value.building.id} />
          </div><BuildingActions building={item.value.building} compact />
        </li> : <UnavailableBuilding key={savedIds[index]} id={savedIds[index]} retry={retry} remove={saveBuilding} />)}</ul>}
    {savedComparisons.length > 0 && <section aria-labelledby="saved-comparisons-title">
      <h2 id="saved-comparisons-title">Saved comparisons</h2>
      {comparisonError && <ErrorPanel message={comparisonError} />}
      <ul className="saved-list">{savedComparisons.map(comparison => <li key={comparison.id} className="panel saved-card">
        <Link reloadDocument className="text-link" to={'/compare?' + new URLSearchParams({ ids: comparison.buildingIds.join(',') })}>
          {comparison.name}
        </Link>
        <button type="button" className="button destructive small" disabled={!!removing} aria-busy={removing === comparison.id}
          onClick={() => void removeComparison(comparison.id)}>{removing === comparison.id ? 'Removing…' : 'Remove comparison'}</button>
      </li>)}</ul>
    </section>}
  </div>
}

function UnavailableBuilding({ id, retry, remove }: { id: string; retry: () => void; remove: (id: string, saved: boolean) => Promise<void> }) {
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  return <li className="panel saved-card">
    <div><h2>Saved report unavailable</h2><p className="muted">This building report could not be loaded.</p>
      {error && <p role="alert" className="inline-error">{error}</p>}</div>
    <div className="action-row"><button className="button secondary" onClick={retry}>Try again</button>
      <button type="button" className="button destructive" disabled={loading} aria-busy={loading} onClick={async () => {
        setLoading(true)
        try { await remove(id, false) }
        catch (error) { setError(error instanceof Error ? error.message : 'Could not remove the saved report.') }
        finally { setLoading(false) }
      }}>Remove saved</button>
    </div>
  </li>
}
