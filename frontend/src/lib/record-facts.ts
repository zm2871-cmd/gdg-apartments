// Plain facts about a category's records, shown when there is no letter grade.
import { formatDate, type Issue } from '../domain'

const YEAR = 365 * 86_400_000

export type RecordFacts = { total: number; pastYear: number; open: number; latest?: string }

export function recordFacts(issues: Issue[], checkedAt: string): RecordFacts {
  const now = Date.parse(checkedAt) || Date.now()
  const dates = issues.map(issue => Date.parse(issue.date)).filter(Number.isFinite)
  return {
    total: issues.length,
    pastYear: dates.filter(date => now - date <= YEAR).length,
    open: issues.filter(issue => issue.status === 'open').length,
    latest: dates.length ? new Date(Math.max(...dates)).toISOString() : undefined,
  }
}

/** e.g. "12 in the past year · 3 still open · latest Nov 20, 2026". */
export function factsLine(facts: RecordFacts) {
  return [
    `${facts.pastYear} in the past year`,
    facts.open ? `${facts.open} still open` : '',
    facts.latest ? `latest ${formatDate(facts.latest)}` : '',
  ].filter(Boolean).join(' · ')
}
