import { describe, expect, it } from 'vitest'
import { categories, type BuildingReport, type Grade, type Issue } from '../src/domain'
import { landlordQuestions, questionsText } from '../src/lib/landlord-questions'

const hpd = { id: 'hpd', label: 'HPD violations' }
const sr = { id: '311', label: '311 nearby noise' }
let n = 0
const issue = (fields: Partial<Issue>): Issue => ({
  id: 'i' + n++, category: 'maintenance', title: 'Housing violation', date: '2026-10-01', status: 'unknown',
  source: hpd, description: 'Class B · leaking pipe', scope: 'building', ...fields,
})
const grades = (unavailable: string[] = []): Grade[] => categories.map(category => ({
  category, letter: null, description: '', sources: [], subcategories: [],
  coverage: unavailable.includes(category) ? 'unavailable' : 'available',
}))
const report = (issues: Issue[], unavailable?: string[]): BuildingReport => ({
  building: { id: 'nyc-1', address: '560 W 165 St', borough: 'Manhattan', sample: false },
  checkedAt: '2026-12-01T00:00:00Z', summary: null, grades: grades(unavailable), overall: null, issues,
  coverage: [], confidence: '', nearby: [], changes: null, questions: null,
})

describe('landlordQuestions', () => {
  it('asks about open problems first, citing their source', () => {
    const questions = landlordQuestions(report([
      issue({ category: 'heat', status: 'open', date: '2026-11-20', description: 'No heat · apartment 4B' }),
      issue({ category: 'pests', status: 'open' }), issue({ category: 'pests', status: 'open', date: '2026-11-01' }),
    ]))
    expect(questions[0]).toMatchObject({ id: 'open-heat', basis: 'Based on 1 open record from HPD violations' })
    expect(questions[0].question).toContain('Nov 20, 2026')
    expect(questions[1].question).toContain('2 open pest records')
    expect(questions.some(item => item.id === 'pests-pattern')).toBe(false)
  })

  it('counts only the past year for heat and pest patterns', () => {
    const questions = landlordQuestions(report([
      issue({ category: 'heat', date: '2026-02-01' }), issue({ category: 'heat', date: '2024-01-01' }),
    ]))
    expect(questions.find(item => item.id === 'heat-pattern')?.question).toContain('was 1 heat or hot water record')
  })

  it('treats nearby noise as neighborhood context and never as a building record', () => {
    const nearby = Array.from({ length: 4 }, () => issue({ category: 'noise', scope: 'nearby', source: sr }))
    const questions = landlordQuestions(report(nearby))
    expect(questions.find(item => item.id === 'noise-nearby')?.basis).toContain('neighborhood context')
    expect(questions.some(item => item.id.startsWith('open-') || item.id === 'repairs-fixed')).toBe(false)
  })

  it('asks directly when a category could not be checked', () => {
    const questions = landlordQuestions(report([], ['pests']))
    expect(questions.find(item => item.id === 'gap-pests')?.basis).toBe("We couldn't check pest records for this building")
  })

  it('always includes the bedbug disclosure and a repairs question, and caps the list', () => {
    const empty = landlordQuestions(report([]))
    expect(empty.map(item => item.id)).toEqual(['bedbug-disclosure', 'repairs-process'])
    const busy = landlordQuestions(report([
      ...(['heat', 'pests', 'bedbugs', 'maintenance'] as const).map(category => issue({ category, status: 'open' })),
      issue({ status: 'resolved' }), ...Array.from({ length: 5 }, () => issue({ category: 'noise', scope: 'nearby', source: sr })),
    ], ['heat']))
    expect(busy).toHaveLength(7)
    expect(new Set(busy.map(item => item.id)).size).toBe(7)
  })

  it('formats a numbered plain-text list for sharing', () => {
    const text = questionsText('560 W 165 St', landlordQuestions(report([])))
    expect(text.split('\n')[0]).toBe('Questions to ask the landlord: 560 W 165 St')
    expect(text).toContain('1. Can you give me the bedbug history disclosure form')
  })
})
