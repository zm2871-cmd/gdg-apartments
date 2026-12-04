import { House } from 'lucide-react'
import { useRequest } from '../app/useRequest'
import { useWorkspace } from '../app/workspace'
import type { BuildingReport } from '../domain'
import type { HousingDataProvider } from '../services/contracts'
import { Skeleton } from './ui'

export function AtAGlance({ report }: { report: BuildingReport }) {
  const workspace = useWorkspace()
  const housing: HousingDataProvider = workspace.housing
  const enabled = !report.building.sample && housing.mode === 'api' && Boolean(housing.getBuildingSummary)
  const { state, retry } = useRequest(signal => housing.getBuildingSummary!(report.building.id, signal), report.building.id + report.checkedAt, enabled)
  return <section className="panel glance" aria-labelledby="glance-title">
    <span className="glance-icon"><House size={19} /></span>
    <div><h2 id="glance-title">At a glance</h2>
      {!enabled ? <p>{report.summary || 'Not enough data for a summary.'}</p>
        : state.status === 'loading' ? <div role="status"><p className="muted">Generating summary…</p><Skeleton label="Preparing building summary" variant="rows" count={2} /></div>
        : state.status === 'error' ? <><p role="alert">Summary unavailable. You can still review the records below.</p><button className="button secondary small" onClick={retry}>Retry summary</button></>
        : <><p>{state.data.summary}</p><small className="muted">{state.data.fallback ? 'Records summary · AI unavailable' : 'AI summary · Verify against the records'}</small></>}
    </div>
  </section>
}
