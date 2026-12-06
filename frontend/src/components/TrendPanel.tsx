import { useMemo } from 'react'
import { categoryLabels, type BuildingReport } from '../domain'
import { buildingTrends, type Verdict } from '../lib/trends'
import { categoryIcons } from './Grades'

const verdicts: Record<Verdict, string> = {
  worse: 'Getting worse', better: 'Getting better', steady: 'About the same', none: 'None on record', unclear: 'Older years incomplete',
}

/** Problems per year for the last three years, so renters can see the direction, not just a total. */
export function TrendPanel({ report }: { report: BuildingReport }) {
  const trends = useMemo(() => buildingTrends(report), [report])
  const periods = trends[0].periods.map(period => period.label)
  const anyIncomplete = trends.some(trend => trend.periods.some(period => !period.complete))
  return <section className="panel trends" aria-labelledby="trends-title">
    <div className="panel-heading"><h2 id="trends-title">Getting better or worse?</h2><span>Last 3 years</span></div>
    <p className="section-intro">Problems recorded in each 12-month period. Passed inspections don't count.</p>
    <table className="trend-table">
      <thead><tr><th scope="col"><span className="sr-only">Category</span></th>
        {periods.map(label => <th key={label} scope="col">{label}</th>)}<th scope="col">Trend</th></tr></thead>
      <tbody>{trends.map(({ category, periods: rows, verdict }) => {
        const Icon = categoryIcons[category]
        const max = Math.max(1, ...rows.map(row => row.count))
        return <tr key={category}>
          <th scope="row"><Icon size={14} aria-hidden="true" /> {categoryLabels[category]}</th>
          {rows.map(row => <td key={row.label} className={row.complete ? undefined : 'incomplete'}>
            <span className="trend-bar" aria-hidden="true"><span style={{ height: row.count ? Math.max(8, (row.count / max) * 100) + '%' : 0 }} /></span>
            <span className="trend-count">{row.count}{!row.complete && <span className="sr-only"> (incomplete)</span>}</span>
          </td>)}
          <td><span className={'trend-verdict verdict-' + verdict}>{verdicts[verdict]}</span></td>
        </tr>
      })}</tbody>
    </table>
    {anyIncomplete && <p className="detail-note">Striped bars: some sources only return their newest records, so older years may be missing problems.</p>}
  </section>
}
