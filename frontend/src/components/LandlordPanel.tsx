import { Building2, TriangleAlert } from 'lucide-react'
import { useRequest } from '../app/useRequest'
import { useWorkspace } from '../app/workspace'
import { formatDate, type Building, type Landlord } from '../domain'
import type { HousingDataProvider } from '../services/contracts'

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** Who owns and manages the building, and how the same company's other buildings are doing. */
export function LandlordPanel({ building }: { building: Building }) {
  const housing: HousingDataProvider = useWorkspace().housing
  const enabled = !building.sample && housing.mode === 'api' && Boolean(housing.getLandlord)
  const { state, retry } = useRequest(signal => housing.getLandlord!(building.id, signal), building.id, enabled)
  if (!enabled) return null
  return <section className="panel landlord-panel" aria-labelledby="landlord-panel-title">
    <div className="panel-heading"><h2 id="landlord-panel-title">Who runs this building?</h2><span>HPD registration</span></div>
    {state.status === 'loading' ? <p className="muted" role="status">Looking up the landlord…</p>
      : state.status === 'error' ? <><p role="alert">Landlord lookup unavailable right now.</p>
        <button type="button" className="button secondary small" onClick={retry}>Try again</button></>
      : <LandlordDetails landlord={state.data} />}
  </section>
}

function LandlordDetails({ landlord }: { landlord: Landlord }) {
  if (!landlord.registered) return <p className="muted">No HPD registration found. Buildings with 1–2 apartments usually don't need one; otherwise, ask the landlord why it isn't registered.</p>
  const { owner, agent, portfolio } = landlord
  return <>
    <dl className="landlord-contacts">
      {owner && <div><dt>Owner</dt><dd>{owner.name}</dd></div>}
      {agent && <div><dt>Managing agent</dt><dd>{agent.name}</dd></div>}
      {landlord.registrationEnds && <div><dt>Registration</dt><dd>{landlord.registrationExpired
        ? <span className="landlord-warning"><TriangleAlert size={14} aria-hidden="true" /> Expired {formatDate(landlord.registrationEnds)}</span>
        : `Current through ${formatDate(landlord.registrationEnds)}`}</dd></div>}
    </dl>
    {landlord.registrationExpired && <p className="landlord-note">Landlords must re-register every year. Ask whether the renewal has been filed.</p>}
    {portfolio === null && <p className="muted">Couldn't load this company's other buildings right now.</p>}
    {portfolio && <div className="landlord-portfolio">
      <h3><Building2 size={15} aria-hidden="true" /> {portfolio.role === 'agent' ? 'Other buildings this company manages' : 'Other buildings this company owns'}</h3>
      {portfolio.buildings > 1
        ? <p>{portfolio.company} is listed on {portfolio.capped ? 'more than ' : ''}{plural(portfolio.buildings, 'registered building')}.
          {' '}Its other buildings average <strong>{average(portfolio.othersOpen, portfolio.buildings - 1)} open housing violations</strong> each
          ({portfolio.othersOpen} in total); this building has {portfolio.thisBuildingOpen}.</p>
        : <p>This is the only registered building listed for {portfolio.company}.</p>}
      {portfolio.others.length > 0 && <ol className="landlord-others">{portfolio.others.slice(0, 5).map(other =>
        <li key={other.address + other.borough}><span>{other.address}, {titleCase(other.borough)}</span><strong>{plural(other.openViolations, 'open violation')}</strong></li>)}
      </ol>}
      {portfolio.capped && <p className="landlord-note">Only the first {portfolio.buildings} buildings were checked.</p>}
    </div>}
    <p className="landlord-note">From NYC HPD registration records, which landlords file themselves. Checked {formatDate(landlord.checkedAt)}.</p>
  </>
}

// One decimal place, without a trailing ".0".
const average = (total: number, count: number) => String(Math.round(total / count * 10) / 10)
const titleCase = (value: string) => value.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase())
