import { useState } from 'react'
import { categoryLabels, formatDate, type Issue } from '../domain'
import { SourceLabel } from './Grades'

export function RecentIssues({ issues, sample }: { issues: Issue[]; sample: boolean }) {
  // Nearby complaints (street noise within ~200 m) can outnumber the building's own records
  // many times over, so they stay hidden unless the renter asks for them.
  const [showNearby, setShowNearby] = useState(false)
  const own = issues.filter(issue => issue.scope !== 'nearby')
  const nearbyCount = issues.length - own.length
  const shown = showNearby ? issues : own
  const noun = (count: number) => count === 1 ? 'issue' : 'issues'

  return <section className="panel recent-issues" aria-labelledby="recent-title">
    <div className="panel-heading"><h2 id="recent-title">Recent issues</h2><span>{sample ? 'Sample timeline' : 'Recorded events'}</span></div>
    {nearbyCount > 0 && <div className="timeline-controls">
      <button type="button" className="filter" aria-pressed={showNearby} onClick={() => setShowNearby(!showNearby)}>
        {showNearby ? 'Hide' : 'Show'} {nearbyCount} nearby {nearbyCount === 1 ? 'complaint' : 'complaints'}
      </button>
      <span className="muted">Nearby complaints are about the area, not this building.</span>
    </div>}
    {shown.length === 0 ? <p className="muted">No building records found. Missing records do not mean no problems.</p> : <>
      <p className="timeline-count">{showNearby
        ? `${shown.length} recorded ${noun(shown.length)}, including ${nearbyCount} nearby`
        : `${shown.length} recorded building ${noun(shown.length)}`} · Scroll to review</p>
      <div className="timeline-scroll" role="region" aria-label="Recent issue records" tabIndex={0}>
      <ol className="timeline">{shown.map(issue => <li key={issue.id}>
        <div className="issue-heading"><h3>{issue.description || issue.title}</h3><span className={'issue-status status-' + issue.status}>
          {issue.status === 'unknown' ? 'Status unknown' : issue.status === 'open' ? 'Open' : 'Resolved'}
        </span></div>
        <p className="issue-kind">{issue.scope === 'nearby' && !/nearby/i.test(issue.title) ? issue.title + ' · nearby' : issue.title}</p>
        <div className="issue-meta"><time dateTime={issue.date}>{formatDate(issue.date)}</time>
          <span>{categoryLabels[issue.category]}</span><SourceLabel source={issue.source} /></div>
      </li>)}</ol>
      </div>
    </>}
  </section>
}
