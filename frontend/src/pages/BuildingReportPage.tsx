import { lazy, Suspense, useState } from 'react'
import { ArrowUpRight, ChevronRight, Clock3, Info, MapPin } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { useRequest } from '../app/useRequest'
import { useWorkspace } from '../app/workspace'
import { AssistantPanel } from '../components/AssistantPanel'
import { DiscoveryPriorityReminder, RecentDiscoveryRating } from '../components/DiscoveryPriorityReminder'
import { GradeRows, SourceLabel } from '../components/Grades'
import { RecentIssues } from '../components/RecentIssues'
import { BuildingActions, EmptyState, ErrorPanel, Skeleton } from '../components/ui'
import { formatDate, locality, type BuildingReport, type GradeCategory } from '../domain'
import { OpenNow } from '../components/OpenNow'
import { TrendPanel } from '../components/TrendPanel'
import { LandlordPanel } from '../components/LandlordPanel'
import { ReportLoading } from '../components/ReportLoading'
import { InteriorGallery } from '../components/InteriorGallery'
import { AtAGlance } from '../components/AtAGlance'
import { BuildingImagery } from '../components/BuildingImagery'
import { OverallRating } from '../components/OverallRating'
import { LandlordQuestions } from '../components/LandlordQuestions'
import { ServiceError } from '../services/contracts'

const NeighborhoodMap = lazy(() => import('../components/NeighborhoodMap'))

export default function BuildingReportPage() {
  const { buildingId = '' } = useParams()
  const { housing } = useWorkspace()
  const { state, retry } = useRequest(signal => housing.getBuildingReport(buildingId, signal), buildingId)
  if (state.status === 'loading') return <ReportLoading />
  if (state.status === 'error') return <div className="container page">
    {state.error instanceof ServiceError && state.error.status === 404
      ? <EmptyState title="Building report not found" action={<Link className="button primary" to="/search">Search addresses</Link>}>
        Report unavailable. Try another address.
      </EmptyState> : <ErrorPanel message={state.error.message} retry={retry} />}
  </div>
  return <Report key={buildingId} report={state.data} />
}

function Report({ report }: { report: BuildingReport }) {
  const { assistant, housing } = useWorkspace()
  const { building, checkedAt, grades, issues, coverage, changes, nearby } = report
  const [openCategory, setOpenCategory] = useState<GradeCategory | null>(null)
  const showRecords = (category: GradeCategory) => {
    setOpenCategory(category)
    requestAnimationFrame(() => document.getElementById('grade-' + category)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  return <div className="container report-page">
    <nav aria-label="Breadcrumb" className="breadcrumbs">
      <Link to="/search">Search results</Link><ChevronRight size={13} /><span>{building.borough}</span>
      <ChevronRight size={13} /><span aria-current="page">Building report</span>
    </nav>
    <div className="report-header">
      <div>
        <p className="eyebrow">Building report</p>
        <h1>{building.address}</h1>
        <div className="building-meta">
          <span><MapPin size={15} />{locality(building)}</span>
          {building.units !== undefined && <span>{building.units} residential units{building.unitScope === 'tax lot' ? ' on tax lot' : ''}</span>}
          {building.built && <span>Built {building.built}</span>}
          <span><Clock3 size={14} /> {building.sample ? 'Sample update' : 'Records checked'} {formatDate(checkedAt)}</span>
        </div>
        <OpenNow issues={issues} onSelect={showRecords} />
      </div>
      <BuildingActions building={building} />
    </div>
    <DiscoveryPriorityReminder context="report" />
    <RecentDiscoveryRating reportId={building.id} mock={housing.mode === 'mock'} />
    <AtAGlance report={report} />
    <div className="report-grid">
      <section className="panel grades-panel" aria-labelledby="grades-title">
        <div className="panel-heading"><h2 id="grades-title">Building grades</h2>
          <span>{building.sample ? 'Sample building evaluation' : report.confidence}</span></div>
        <p className="section-intro">Select a category to see records.</p>
        <GradeRows grades={grades} issues={issues} checkedAt={checkedAt} selected={openCategory} onSelect={setOpenCategory} />
        <p className="grade-footnote"><Info size={15} /> Grades depend on available records. Complaints may be unverified.</p>
      </section>
      <aside className="neighborhood-column" aria-label="Neighborhood and changes">
        <Suspense fallback={<Skeleton label="Loading neighborhood map" variant="map" count={1} />}>
          <NeighborhoodMap building={building} markers={nearby}
            noiseUnavailable={grades.find(grade => grade.category === 'noise')?.coverage === 'unavailable'} />
        </Suspense>
        <OverallRating report={report} />
        <LandlordPanel building={building} />
        <BuildingImagery key={building.id} building={building} />
        <InteriorGallery key={building.id + '-photos'} photos={report.interiorPhotos} />
        {/* Live reports have no change history yet; hide the box instead of showing an empty one. */}
        {changes && <section className="panel changes" aria-labelledby="changes-title">
          <h2 id="changes-title">What changed?</h2>
          {changes.length ? <ul>{changes.map(change => <li key={change.id}>
            <span className="change-icon"><ArrowUpRight size={17} /></span>
            <div><strong>{change.title}</strong><p>{change.description}</p><small>{change.period}</small></div>
          </li>)}</ul> : <p className="muted">No changes reported.</p>}
        </section>}
      </aside>
      <div className="report-timeline">
        <TrendPanel report={report} />
        <RecentIssues issues={issues} sample={building.sample} />
        <LandlordQuestions report={report} />
      </div>
    </div>
    <div className="report-notes">
      <details className="panel coverage-panel"><summary>Data sources and coverage <span>{coverage.length} sources</span></summary>
        {coverage.length ? <ul>{coverage.map(row => <li key={row.source.id}>
          <strong><SourceLabel source={row.source} /></strong><span className="capitalize">{row.status} · {row.count} records</span>
          {row.source.updatedAt && <span>Checked {formatDate(row.source.updatedAt)}</span>}
          {row.message && <p>{row.message}</p>}
        </li>)}</ul> : <p className="muted">Source coverage unavailable.</p>}
      </details>
      <AssistantPanel building={building} service={assistant} />
      <p className="report-disclaimer"><Info size={15} /> <span>{building.sample ? 'Sample data is fictional. ' : ''}
        Records may be late or incomplete. <Link to="/how-it-works">See data limits.</Link></span></p>
    </div>
  </div>
}
