import { BRAND } from '../../../shared/brand'
// Builds questions a renter can ask the landlord, from this building's own records.
// Every question says which records it comes from, so nothing is invented.
import { formatDate, type BuildingReport, type GradeCategory, type Issue } from '../domain'

export type LandlordQuestion = {
  id: string
  category: GradeCategory | 'general'
  question: string
  /** Why this question is suggested, e.g. "Based on 2 open HPD records". */
  basis: string
}

const MAX_QUESTIONS = 7
const DAY = 86_400_000
const topics: Record<GradeCategory, string> = {
  maintenance: 'repair', heat: 'heat or hot water', pests: 'pest', bedbugs: 'bedbug', noise: 'noise',
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const sources = (issues: Issue[]) => [...new Set(issues.map(issue => issue.source.label))].join(', ')
const newest = (issues: Issue[]) => [...issues].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0]

export function landlordQuestions(report: BuildingReport): LandlordQuestion[] {
  const now = Date.parse(report.checkedAt) || Date.now()
  const within = (issue: Issue, days: number) => now - Date.parse(issue.date) <= days * DAY
  const own = report.issues.filter(issue => issue.scope !== 'nearby')
  const questions: LandlordQuestion[] = []
  const add = (question: LandlordQuestion) => { if (!questions.some(item => item.id === question.id)) questions.push(question) }
  const of = (category: GradeCategory) => own.filter(issue => issue.category === category)

  // 1. Open problems come first: they are what a renter would move in with.
  for (const category of ['heat', 'pests', 'bedbugs', 'maintenance'] as const) {
    const open = of(category).filter(issue => issue.status === 'open')
    if (!open.length) continue
    const latest = newest(open)
    add({
      id: 'open-' + category, category,
      question: open.length === 1
        ? `There is an open ${topics[category]} record from ${formatDate(latest.date)}. What is being done about it, and when will it be fixed?`
        : `There are ${open.length} open ${topics[category]} records, the latest from ${formatDate(latest.date)}. What is the plan and timeline to fix them?`,
      basis: `Based on ${plural(open.length, 'open record')} from ${sources(open)}`,
    })
  }

  // 2. Patterns in the past year, with a category-specific follow-up.
  // Skip a pattern question when it would only repeat the open-record question above.
  const adds = (issues: Issue[]) => issues.some(issue => issue.status !== 'open')
  const heat = of('heat').filter(issue => within(issue, 365))
  if (adds(heat)) add({
    id: 'heat-pattern', category: 'heat',
    question: `There ${heat.length === 1 ? 'was 1 heat or hot water record' : `were ${heat.length} heat or hot water records`} in the past year. When was the boiler last serviced, and how quickly are outages usually fixed?`,
    basis: `Based on ${plural(heat.length, 'record')} from ${sources(heat)}`,
  })
  const pests = of('pests').filter(issue => within(issue, 365))
  if (adds(pests)) add({
    id: 'pests-pattern', category: 'pests',
    question: `${plural(pests.length, 'pest record')} ${pests.length === 1 ? 'was' : 'were'} filed in the past year. How often does an exterminator visit, and when was the last treatment?`,
    basis: `Based on ${plural(pests.length, 'record')} from ${sources(pests)}`,
  })
  const repairs = of('maintenance').filter(issue => within(issue, 3 * 365))
  const fixed = repairs.filter(issue => issue.status === 'resolved')
  if (fixed.length) {
    const latest = newest(fixed)
    add({
      id: 'repairs-fixed', category: 'maintenance',
      question: `A repair record from ${formatDate(latest.date)} is marked resolved. What work was done, and can you share documentation?`,
      basis: `Based on ${plural(fixed.length, 'resolved repair record')} in the past 3 years`,
    })
  }

  // 3. Bedbugs: NYC requires landlords to give a one-year bedbug history to new tenants.
  const bedbugs = of('bedbugs').filter(issue => within(issue, 365))
  add({
    id: 'bedbug-disclosure', category: 'bedbugs',
    question: 'Can you give me the bedbug history disclosure form for this building and unit, covering the past year?',
    basis: bedbugs.length ? `Based on ${plural(bedbugs.length, 'bedbug record')} in the past year` : 'NYC requires landlords to provide this form to new tenants',
  })

  // 4. Nearby noise is neighborhood context, not a building condition.
  const noise = report.issues.filter(issue => issue.category === 'noise' && issue.scope === 'nearby' && within(issue, 365))
  if (noise.length >= 3) add({
    id: 'noise-nearby', category: 'noise',
    question: `There were ${noise.length} noise complaints near the building in the past year. Which side of the building is this unit on, and how well do the windows block street noise?`,
    basis: `Based on ${plural(noise.length, 'nearby complaint')} (neighborhood context, not the building itself)`,
  })

  // 5. Where records couldn't be checked, ask directly instead of assuming none.
  for (const grade of report.grades) {
    if (grade.category === 'noise' || grade.coverage !== 'unavailable') continue
    add({
      id: 'gap-' + grade.category, category: grade.category,
      question: `Have there been any ${topics[grade.category]} problems in the building in the past two years?`,
      basis: `We couldn't check ${topics[grade.category]} records for this building`,
    })
  }

  // 6. Always worth asking.
  add({
    id: 'repairs-process', category: 'general',
    question: 'How do I request repairs, and how quickly are they usually handled?',
    basis: 'A good question for any building',
  })
  return questions.slice(0, MAX_QUESTIONS)
}

/** Plain-text version for copying or sharing. */
export function questionsText(address: string, questions: LandlordQuestion[]) {
  return [`Questions to ask the landlord: ${address}`, '', ...questions.map((item, index) => `${index + 1}. ${item.question}`),
    '', `From public NYC records via ${BRAND.name}. Records may be late or incomplete.`].join('\n')
}
