// Problems per 12-month period, to answer "is this building getting better or worse?".
// Reports cover 3 years, so there are three periods, oldest first.
import type { BuildingReport, GradeCategory } from '../domain'
import { isProblem } from './record-facts'

const DAY = 86_400_000
export const trendCategories = ['maintenance', 'heat', 'pests', 'bedbugs'] as const satisfies readonly GradeCategory[]

export type TrendPeriod = { label: string; count: number; complete: boolean }
export type Verdict = 'worse' | 'better' | 'steady' | 'none' | 'unclear'
export type CategoryTrend = { category: GradeCategory; periods: TrendPeriod[]; verdict: Verdict }

const labels = ['24–36 months ago', '12–24 months ago', 'Past 12 months']

/** Same thresholds as the summary: a change counts when it is at least 3 records and 25%. */
export function verdict(previous: number, latest: number): Verdict {
  if (!previous && !latest) return 'none'
  const change = latest - previous
  if (Math.abs(change) < 3 || Math.abs(change) < 0.25 * Math.max(previous, latest)) return 'steady'
  return change > 0 ? 'worse' : 'better'
}

export function buildingTrends(report: BuildingReport): CategoryTrend[] {
  const end = Date.parse(report.checkedAt) || Date.now()
  const bounds = [3, 2, 1].map(yearsAgo => ({ start: end - yearsAgo * 365 * DAY, end: end - (yearsAgo - 1) * 365 * DAY }))
  // Sources capped at their newest records are missing older ones. Periods that start before the
  // oldest record we have from a capped source are incomplete, so they can't show a real trend.
  const capped = new Set(report.coverage.filter(row => row.status === 'truncated').map(row => row.source.id))
  const own = report.issues.filter(issue => issue.scope !== 'nearby')
  return trendCategories.map(category => {
    const issues = own.filter(issue => issue.category === category)
    const sources = new Set([...report.grades.find(grade => grade.category === category)?.sources ?? [], ...issues.map(issue => issue.source)].map(source => source.id))
    const cappedDates = own.filter(issue => capped.has(issue.source.id) && sources.has(issue.source.id)).map(issue => Date.parse(issue.date))
    const oldest = cappedDates.length ? Math.min(...cappedDates) : -Infinity
    const problems = issues.filter(isProblem).map(issue => Date.parse(issue.date))
    const periods = bounds.map(({ start, end }, index) => ({
      label: labels[index],
      count: problems.filter(date => date >= start && date < end).length,
      complete: start >= oldest,
    }))
    // Compare the past year with the average of the earlier complete years, so one quiet year
    // between two busier ones (e.g. 9, 0, 4) doesn't read as "getting worse".
    const earlier = periods.slice(0, 2).filter(period => period.complete)
    const latest = periods[2].count
    const baseline = earlier.reduce((sum, period) => sum + period.count, 0) / (earlier.length || 1)
    return { category, periods, verdict: periods[1].complete ? verdict(baseline, latest) : 'unclear' }
  })
}
