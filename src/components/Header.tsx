'use client'
import { BRAND } from '../../shared/brand';

import { useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Building2, Menu, X } from 'lucide-react'

export default function Header() {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)

  return <header className="header"><div className="nav-shell">
    <Link className="brand" href="/"><Building2 size={25} aria-hidden="true" />{BRAND.name}</Link>
    <button ref={toggle} className="mobile-toggle" type="button" aria-label={open ? 'Close navigation' : 'Open navigation'}
      aria-expanded={open} aria-controls="legacy-navigation" onClick={() => setOpen(value => !value)}>
      {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
    </button>
    <nav id="legacy-navigation" aria-label="Main navigation" className={open ? 'nav open' : 'nav'} onClick={() => setOpen(false)}
      onKeyDown={event => { if (event.key === 'Escape' && open) { setOpen(false); toggle.current?.focus() } }}>
      <Link href="/discover">Discover</Link>
      <Link href="/map">Map</Link>
      <Link href="/compare">Compare</Link>
      <Link href="/lease-checker">Lease checker</Link>
      <Link href="/data-sources">Data sources</Link>
      <Link href="/account" className="signin">Account</Link>
      <Link href="/search" className="button nav-cta">Check an address <ArrowRight size={16} aria-hidden="true" /></Link>
    </nav>
  </div></header>
}
