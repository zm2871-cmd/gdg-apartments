import { categoryLabels, formatDate, type Issue } from '../domain'
import { SourceLabel } from './Grades'

export function RecentIssues({ issues, sample }: { issues: Issue[]; sample: boolean }) {
  return <section className="panel recent-issues" aria-labelledby="recent-title">
    <div className="panel-heading"><h2 id="recent-title">Recent issues</h2><span>{sample ? 'Sample timeline' : 'Recorded events'}</span></div>
    {issues.length === 0 ? <p className="muted">No recent issues available.</p> : <>
      <p className="timeline-count">{issues.length} recorded {issues.length === 1 ? 'issue' : 'issues'} · Scroll to review</p>
      <div className="timeline-scroll" role="region" aria-label="Recent issue records" tabIndex={0}>
      <ol className="timeline">{issues.map(issue => <li key={issue.id}>
        <div className="issue-heading"><h3>{issue.description || issue.title}</h3><span className={'issue-status status-' + issue.status}>
          {issue.status === 'unknown' ? 'Status unknown' : issue.status === 'open' ? 'Open' : 'Resolved'}
        </span></div>
        <p className="issue-kind">{issue.title}</p>
        <div className="issue-meta"><time dateTime={issue.date}>{formatDate(issue.date)}</time>
          <span>{categoryLabels[issue.category]}</span><SourceLabel source={issue.source} /></div>
      </li>)}</ol>
      </div>
    </>}
  </section>
}
