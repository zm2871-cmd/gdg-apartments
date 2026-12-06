import { CircleAlert, CircleCheck } from 'lucide-react'
import { categories, type GradeCategory, type Issue } from '../domain'
import { isProblem } from '../lib/record-facts'
import { categoryIcons } from './Grades'

const nouns: Record<GradeCategory, string> = {
  maintenance: 'repair', heat: 'heat or hot water', pests: 'pest', bedbugs: 'bedbug', noise: 'noise',
}

/** The building's unresolved problems, each linking to its records in the grades list. */
export function OpenNow({ issues, onSelect }: { issues: Issue[]; onSelect: (category: GradeCategory) => void }) {
  const open = issues.filter(issue => issue.scope !== 'nearby' && issue.status === 'open' && isProblem(issue))
  const groups = categories.flatMap(category => {
    const count = open.filter(issue => issue.category === category).length
    return count ? [{ category, count }] : []
  }).sort((a, b) => b.count - a.count)
  if (!groups.length) return <p className="open-now quiet"><CircleCheck size={15} aria-hidden="true" /> No open problems on record</p>
  return <div className="open-now" role="group" aria-label="Open right now">
    <span className="open-now-label"><CircleAlert size={15} aria-hidden="true" /> Open right now</span>
    {groups.map(({ category, count }) => {
      const Icon = categoryIcons[category]
      return <button key={category} type="button" className="open-chip" onClick={() => onSelect(category)}>
        <Icon size={14} aria-hidden="true" /> {count} open {nouns[category]} {count === 1 ? 'problem' : 'problems'}
      </button>
    })}
  </div>
}
