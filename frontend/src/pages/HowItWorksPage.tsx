import { ArrowRight, ClipboardList } from 'lucide-react'
import { Link } from 'react-router-dom'
import { categories, categoryLabels } from '../domain'
import { categoryIcons } from '../components/Grades'
import { useWorkspace } from '../app/workspace'

const records = [
  'Housing maintenance violations and their recorded statuses.',
  'Complaints and violations related to heat or hot water.',
  'Rodent inspection findings and pest-related complaints.',
  'Owner-filed bedbug reports for the filing period.',
  'Noise complaints recorded near the building.',
]

export default function HowItWorksPage() {
  const { housing } = useWorkspace()
  return <div className="container page narrow-page info-page">
    <div className="page-heading"><p className="eyebrow"><ClipboardList size={15} /> Sources and methodology</p><h1>How it works</h1>
      <p>Review records and data gaps.</p></div>
    <section className="panel">
      <h2>What we look at</h2>
      <ul className="info-categories">{categories.map((category, index) => {
        const Icon = categoryIcons[category]
        return <li key={category}><Icon size={20} /><div><h3>{categoryLabels[category]}</h3><p>{records[index]}</p></div></li>
      })}</ul>
    </section>
    <section className="panel"><h2>How to read the grades</h2>
      <p>Higher grades mean fewer recorded issues among comparable buildings. Grades are unavailable when data is insufficient.</p>
      <p>Set priorities to weight comparable categories.</p>
      {housing.mode === 'mock' && <p>Sample grades use fictional records.</p>}
    </section>
    <section className="panel"><h2>Data limits</h2>
      <ul className="info-limits"><li>Records can be delayed, incomplete, or matched to an entire tax lot.</li>
        <li>Complaints may be unverified; counts reflect reporting activity.</li>
        <li>Check sources and dates before comparing.</li>
        <li>Ask management about unresolved issues.</li></ul>
    </section>
    <Link className="button primary" to={housing.mode === 'mock' ? '/building/example-street' : '/search'}>
      {housing.mode === 'mock' ? 'View sample report' : 'Find a building'} <ArrowRight size={17} />
    </Link>
  </div>
}
