import { describe, expect, it } from 'vitest'
import type { Issue } from '../src/domain'
import { factsLine, recordFacts } from '../src/lib/record-facts'

const issue = (date: string, status: Issue['status'] = 'resolved'): Issue => ({
  id: date + status, category: 'heat', title: '311 complaint', date, status, scope: 'building',
  source: { id: '311', label: 'NYC 311 requests' }, description: 'Heat/hot water',
})

describe('recordFacts', () => {
  it('counts the past year, open records and the latest date', () => {
    const facts = recordFacts([issue('2026-11-20', 'open'), issue('2026-03-01'), issue('2024-01-01', 'open')], '2026-12-01T00:00:00Z')
    expect(facts).toMatchObject({ total: 3, pastYear: 2, open: 2 })
    expect(factsLine(facts)).toBe('2 in the past year · 2 still open · latest Nov 20, 2026')
  })

  it('ignores records that found no problem', () => {
    const passed = { ...issue('2026-11-01', 'resolved'), problem: false }
    expect(factsLine(recordFacts([passed], '2026-12-01'))).toBe('No problems found in 1 record')
    expect(recordFacts([passed, issue('2026-10-01', 'open')], '2026-12-01')).toMatchObject({ total: 2, pastYear: 1, open: 1 })
  })

  it('leaves out open records when there are none', () => {
    expect(factsLine(recordFacts([issue('2023-05-02')], '2026-12-01'))).toBe('0 in the past year · latest May 2, 2023')
  })
})
