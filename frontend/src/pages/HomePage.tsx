import { ArrowRight, ClipboardList, GitCompareArrows, MapPin, Search, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { AddressSearch } from '../components/AddressSearch'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import { FeaturedPropertyShowcase } from '../components/FeaturedPropertyShowcase'
import { StreetScene } from '../components/StreetScene'
import { categoryIcons } from '../components/Grades'
import { categories, categoryLabels } from '../domain'
import { DISCOVERY_LABELS, rateDiscovery } from '../../../shared/discovery'
import featured from '../../../shared/featured-properties.json'
import type { FeaturedProperty } from '../../../shared/featured-types'
import '../styles/showcase.css'

const properties = featured as unknown as readonly FeaturedProperty[]
const featuredComparison = properties.slice(0, 2)
const exampleNotes = ['Housing code violations', 'Reported outages', 'Inspection concerns', 'Filing history', 'Complaints on the block']

export function HomePage() {
  const { housing } = useWorkspace()
  const { preferences } = useDiscoveryPreferences()
  const navigate = useNavigate()
  const mock = housing.mode === 'mock'
  const discoveryComparison = featuredComparison.map(property => ({ property, rating: rateDiscovery(property.evidence, preferences) }))
  return <>
    <section className="home-hero">
      <StreetScene className="hero-street" />
      <div className="container hero-grid">
        <div className="hero-copy">
          <p className="eyebrow"><MapPin size={15} /> NYC apartment research · all five boroughs</p>
          <h1>Know the building <span>before you sign</span> the lease.</h1>
          <p className="hero-description">Explore NYC building records, neighborhood conditions, and potential apartment concerns before deciding where to live.</p>
          <AddressSearch onSearch={query => navigate('/search?q=' + encodeURIComponent(query))}
            onChoose={async (building, signal) => {
              const resolved = await housing.resolveBuilding(building, signal)
              signal.throwIfAborted()
              navigate('/building/' + encodeURIComponent(resolved.id))
            }} />
          <p className="hero-example"><Link className="text-link" to="/discover#preferences">Customize discovery preferences <ArrowRight size={15} /></Link></p>
          {mock && <p className="hero-example">Try a sample address <Link to="/search?q=123%20Example%20Street">123 Example Street <ArrowRight size={15} /></Link></p>}
        </div>
        <FeaturedPropertyShowcase properties={properties} preferences={preferences} liveReports={!mock} />
      </div>
    </section>
    <section className="container home-section home-reveal">
      <div className="section-heading"><h2>From address to a closer look</h2><p>See what’s been recorded, then bring better questions to your next viewing.</p></div>
      <div className="home-steps">
        <article className="panel"><Search size={24} /><h3>Find a building</h3><p>Search for an NYC street address and open its building report.</p></article>
        <article className="panel"><ClipboardList size={24} /><h3>Read the records</h3><p>Open a category to see the evidence, its source, and where coverage is limited.</p></article>
        <article className="panel"><GitCompareArrows size={24} /><h3>Compare your shortlist</h3><p>Put up to three buildings side by side and adjust the weights for the issues you care about.</p></article>
      </div>
    </section>
    <section className="container home-section home-method home-reveal">
      <div>
        <h2>What goes into a report?</h2>
        <div className="method-list">{categories.map((category, index) => {
          const Icon = categoryIcons[category]
          return <div key={category}><Icon size={19} /><div><strong>{categoryLabels[category]}</strong><span>{exampleNotes[index]}</span></div></div>
        })}</div>
      </div>
      <div className="method-copy">
        <ShieldCheck size={26} /><h3>Grades depend on the evidence</h3>
        <p>Where comparable evidence is available, grades summarize recorded issues for each category. Source coverage and observation periods help you interpret the result.</p>
        <p>Public records can lag, miss unreported issues, or describe a whole tax lot. Review the underlying records and ask about anything that affects your decision.</p>
        <Link to="/how-it-works" className="text-link">How grades work <ArrowRight size={16} /></Link>
      </div>
    </section>
    <section className="container home-section">
      <div className="compare-callout">
        <div className="compare-callout-copy"><h2>See how two buildings compare</h2>
          <p>Check repairs, noise, and other categories across your shortlist.</p>
          <Link to={mock ? '/compare' : '/compare?' + new URLSearchParams({ ids: featuredComparison.map(property => property.identity.id).join(',') })}
            className="button primary">Open comparison <ArrowRight size={17} /></Link>
        </div>
        <table className="sample-comparison">
          <caption>Featured discovery scores</caption>
          <thead><tr><th scope="col">Category</th>{featuredComparison.map(({ identity, address }) =>
            <th key={identity.id} scope="col" className="showcase-comparison-address">{address.toLowerCase()}</th>)}</tr></thead>
          <tbody>{(['maintenance', 'noise'] as const).map(category => <tr key={category}>
            <th scope="row">{DISCOVERY_LABELS[category]}</th>{discoveryComparison.map(({ property, rating }) => {
              const value = rating.categories[category]?.score
              return <td key={property.identity.id}>{value === undefined ? 'Unavailable' : `${Math.round(value)}/100`}</td>
            })}
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  </>
}
