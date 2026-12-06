import { describe, expect, it } from 'vitest'
import { categories, type BuildingReport, type Coverage, type Grade, type Issue } from '../src/domain'
import { buildingTrends, verdict } from '../src/lib/trends'

const hpd = { id: 'HPD violations', label: 'HPD violations' }
const rodents = { id: 'DOHMH rodent inspections', label: 'DOHMH rodent inspections' }
let n = 0
const issue = (date: string, fields: Partial<Issue> = {}): Issue => ({
  id: 'i' + n++, category: 'maintenance', title: 'Housing violation', date, status: 'resolved', source: hpd, description: 'Repair', scope: 'building', ...fields,
})
const report = (issues: Issue[], coverage: Coverage[] = []): BuildingReport => ({
  building: { id: 'nyc-1', address: 'Test', borough: 'Bronx', sample: false }, checkedAt: '2026-12-01T00:00:00Z', summary: null,
  grades: categories.map<Grade>(category => ({ category, letter: null, description: '', sources: category === 'maintenance' ? [hpd] : [], subcategories: [], coverage: 'available' })),
  overall: null, issues, coverage, confidence: '', nearby: [], changes: null, questions: null,
})

describe('buildingTrends', () => {
  it('counts problems in three 12-month periods, oldest first', () => {
    const [maintenance, , pests] = buildingTrends(report([
      issue('2024-01-15'), issue('2025-03-01'), issue('2026-02-01'), issue('2026-05-01'), issue('2026-06-01'), issue('2026-11-30'),
      issue('2026-10-01', { category: 'pests', source: rodents, problem: false }), issue('2026-10-02', { scope: 'nearby' }),
    ]))
    expect(maintenance.periods.map(period => period.count)).toEqual([1, 1, 4])
    expect(maintenance.periods.map(period => period.label)).toEqual(['24–36 months ago', '12–24 months ago', 'Past 12 months'])
    expect(maintenance.verdict).toBe('worse')
    // A passed inspection is not a problem.
    expect(pests).toMatchObject({ verdict: 'none', periods: [{ count: 0 }, { count: 0 }, { count: 0 }] })
  })

  it('compares the past year with the average of earlier years', () => {
    const dates = (year: string, count: number) => Array.from({ length: count }, () => issue(year))
    // 9, 0, 4: lower than two years ago, so not "worse" just because last year was quiet.
    expect(buildingTrends(report([...dates('2024-06-01', 9), ...dates('2026-06-01', 4)]))[0].verdict).toBe('steady')
    expect(buildingTrends(report([...dates('2024-06-01', 19), ...dates('2025-06-01', 3), ...dates('2026-06-01', 47)]))[0].verdict).toBe('worse')
  })

  it('marks periods before a capped source\'s oldest record as incomplete and gives no verdict', () => {
    const [maintenance] = buildingTrends(report([issue('2025-06-01'), issue('2026-06-01')],
      [{ source: hpd, status: 'truncated', count: 600 }]))
    expect(maintenance.periods.map(period => period.complete)).toEqual([false, false, true])
    expect(maintenance.verdict).toBe('unclear')
  })
})

describe('verdict', () => {
  it('needs a change of at least 3 records and 25% before calling a trend', () => {
    expect(verdict(10, 12)).toBe('steady')
    expect(verdict(1, 4)).toBe('worse')
    expect(verdict(20, 14)).toBe('better')
    expect(verdict(0, 0)).toBe('none')
  })
})
