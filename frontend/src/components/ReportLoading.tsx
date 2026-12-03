import { Skeleton } from './ui'

export function ReportLoading() {
  return <div className="container report-page report-loading" aria-busy="true">
    <div className="report-loading-status" role="status">
      <span className="loading-indicator" aria-hidden="true" />
      <div><strong>Building your report…</strong><p>Checking public records. Please wait.</p></div>
    </div>
    <Skeleton label="Loading building details" variant="report" />
    <div className="report-grid">
      <div className="grades-panel"><Skeleton label="Loading grades" variant="grades" count={5} /></div>
      <aside className="neighborhood-column"><Skeleton label="Loading street map" variant="map" count={1} /><Skeleton label="Loading building imagery" variant="rows" count={1} /></aside>
      <div className="report-timeline"><Skeleton label="Loading recent issues" variant="issues" count={3} /><Skeleton label="Loading landlord questions" variant="rows" count={1} /></div>
    </div>
  </div>
}
