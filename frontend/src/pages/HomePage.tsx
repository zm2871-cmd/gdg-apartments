import { useEffect, useRef } from 'react'
import { ArrowRight, ClipboardList, GitCompareArrows, Search, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { AddressSearch } from '../components/AddressSearch'
import { StreetScene } from '../components/StreetScene'
import { GradeBadge } from '../components/ui'
import { categoryIcons } from '../components/Grades'
import { categories, categoryLabels } from '../domain'
import { samplePreviews } from '../services/mock'

const exampleNotes = ['Housing code violations', 'Reported outages', 'Inspection concerns', 'Filing history', 'Complaints on the block']

export function HomePage() {
  const home = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let observer: IntersectionObserver | undefined
    const elements = home.current?.querySelectorAll<HTMLElement>('.home-section, .hero-copy, .hero-preview')
    function configure() {
      observer?.disconnect()
      elements?.forEach(element => element.classList.remove('scroll-reveal', 'is-revealed'))
      if (motion.matches || !('IntersectionObserver' in window)) return
      observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          const element = entry.target as HTMLElement
          if (entry.isIntersecting && entry.intersectionRatio >= .12) element.classList.add('is-revealed')
          else if (!entry.isIntersecting) element.classList.remove('is-revealed')
        })
      }, { threshold: [0, .12], rootMargin: '-4% 0px -8% 0px' })
      elements?.forEach(element => { element.classList.add('scroll-reveal'); observer?.observe(element) })
    }
    configure()
    motion.addEventListener('change', configure)
    return () => { observer?.disconnect(); motion.removeEventListener('change', configure) }
  }, [])
  const { housing } = useWorkspace()
  const navigate = useNavigate()
  const mock = housing.mode === 'mock'
  return <div ref={home}>
    <section className="home-hero">
      <div className="hero-sky" aria-hidden="true"><span /><span /><span /></div>
      <StreetScene className="hero-street" />
      <div className="container hero-grid">
        <div className="hero-copy">
          <h1>Know the building <span className="gradient-text">before you sign</span> the lease.</h1>
          <p className="hero-description">Check NYC building records before you rent.</p>
          <AddressSearch onSearch={query => navigate('/search?q=' + encodeURIComponent(query))}
            onChoose={async (building, signal) => {
              const resolved = await housing.resolveBuilding(building, signal)
              signal.throwIfAborted()
              navigate('/building/' + encodeURIComponent(resolved.id))
            }} />
          {mock && <p className="hero-example">Try a sample address <Link to="/search?q=123%20Example%20Street">123 Example Street <ArrowRight size={15} /></Link></p>}
        </div>
      </div>
    </section>
    <section className="container home-section">
      <div className="section-heading"><h2>How it works</h2><p>Search. Review. Compare.</p></div>
      <div className="home-steps">
        <article className="panel"><Search size={24} /><h3>Find a building</h3><p>Enter an NYC address.</p></article>
        <article className="panel"><ClipboardList size={24} /><h3>Read the records</h3><p>Check records and sources.</p></article>
        <article className="panel"><GitCompareArrows size={24} /><h3>Compare your shortlist</h3><p>Compare up to three buildings.</p></article>
      </div>
    </section>
    <section className="container home-section home-method">
      <div>
        <h2>What we check</h2>
        <div className="method-list">{categories.map((category, index) => {
          const Icon = categoryIcons[category]
          return <div key={category}><Icon size={19} /><div><strong>{categoryLabels[category]}</strong><span>{exampleNotes[index]}</span></div></div>
        })}</div>
      </div>
      <div className="method-copy">
        <ShieldCheck size={26} /><h3>About the grades</h3>
        <p>Grades compare recorded issues when enough data is available.</p>
        <p>Records may be late, incomplete, or cover a whole tax lot. Check sources and ask management about unresolved issues.</p>
        <Link to="/how-it-works" className="text-link">How grades work <ArrowRight size={16} /></Link>
      </div>
    </section>
    <section className="container home-section">
      <div className="compare-callout">
        <div className="compare-callout-copy"><h2>Compare buildings</h2>
          <p>Compare records for your shortlist.</p>
          <Link to="/compare" className="button primary">Open comparison <ArrowRight size={17} /></Link>
        </div>
        <table className="sample-comparison">
          <caption>Sample comparison</caption>
          <thead><tr><th scope="col">Category</th>{samplePreviews.map(({ building }) =>
            <th key={building.id} scope="col">{building.address}</th>)}</tr></thead>
          <tbody>{(['maintenance', 'noise'] as const).map(category => <tr key={category}>
            <th scope="row">{categoryLabels[category]}</th>{samplePreviews.map(({ building, grades }) =>
              <td key={building.id}><GradeBadge letter={grades.find(grade => grade.category === category)?.letter ?? null} /></td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  </div>
}
