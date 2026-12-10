import { BRAND } from '../../../shared/brand'
import { useEffect, useRef, useState } from 'react'
import { Bookmark, ChevronRight, Menu, X } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { useAuth } from '../app/AuthContext'
import { safeDestination } from '../app/authNavigation'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import { AccountMenu } from './AccountMenu'
import { AddressSearch } from './AddressSearch'
import { Skyline, InsightIcon } from './Skyline'

export function Brand() {
  return <Link className="brand" to="/"><span className="brand-mark"><InsightIcon size={19} /></span>{BRAND.name}</Link>
}

export function Layout() {
  const { housing, compareIds } = useWorkspace()
  const { user, loading } = useAuth()
  const { notice } = useDiscoveryPreferences()
  const { pathname, search, hash } = useLocation()
  const destination = safeDestination(pathname === '/login' || pathname === '/signup'
    ? new URLSearchParams(search).get('next') : pathname + search + hash)
  const next = destination === '/' ? '' : '?' + new URLSearchParams({ next: destination })
  const navigate = useNavigate()
  const [menu, setMenu] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    setMenu(false)
    if (hash) return
    window.scrollTo(0, 0)
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [hash, pathname])
  const report = pathname.startsWith('/building/')
  const map = pathname === '/map' || pathname === '/map/'
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="container header-inner">
        <Brand />
        <button ref={toggle} className="menu-toggle button secondary icon" type="button" aria-expanded={menu} aria-controls="site-navigation"
          aria-label={menu ? 'Close navigation' : 'Open navigation'} onClick={() => setMenu(!menu)}>
          {menu ? <X size={20} /> : <Menu size={20} />}
        </button>
        <nav id="site-navigation" aria-label="Main navigation" className={'site-nav' + (menu ? ' is-open' : '')}
          onClick={event => { if (menu && event.target instanceof Element && event.target.closest('a')) setMenu(false) }}
          onKeyDown={event => { if (event.key === 'Escape' && menu) { setMenu(false); toggle.current?.focus() } }}>
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/discover">Discover</NavLink>
          <NavLink to="/map">Map</NavLink>
          <NavLink to="/compare">Compare{compareIds.length > 0 && <span className="nav-count">{compareIds.length}</span>}</NavLink>
          <NavLink to="/saved"><Bookmark size={15} /> Saved</NavLink>
          {loading ? <span className="auth-nav-status" role="status">Checking account…</span> : user ? <AccountMenu /> : <>
            <NavLink to={'/login' + next}>Log In</NavLink><NavLink to={'/signup' + next}>Sign Up</NavLink>
          </>}
        </nav>
        {report && <div className="header-search">
          <AddressSearch compact label="Search another address" placeholder="e.g. 150 W 10th St" onSearch={query => navigate('/search?q=' + encodeURIComponent(query))}
            onChoose={async (building, signal) => {
              const resolved = await housing.resolveBuilding(building, signal)
              signal.throwIfAborted()
              navigate('/building/' + encodeURIComponent(resolved.id))
            }} />
        </div>}
      </div>
    </header>
    {!map && housing.mode === 'mock' && <section className="demo-banner" aria-label="Demonstration notice"><div className="container">
      <strong>Demonstration.</strong> Search, Map, and Compare use sample reports in this environment.
    </div></section>}
    <main id="main" className={map ? 'map-main' : undefined} tabIndex={-1}><Outlet />{!map && notice}</main>
    {!map && <footer className="site-footer"><Skyline className="footer-skyline" /><div className="container footer-inner">
      <Brand /><Link to="/how-it-works" className="text-link">Sources and limitations <ChevronRight size={16} /></Link>
    </div></footer>}
  </>
}
