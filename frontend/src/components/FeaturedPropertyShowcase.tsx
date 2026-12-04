import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw, RotateCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { DISCOVERY_CATEGORIES, DISCOVERY_LABELS, rateDiscovery, type DiscoveryPreferences } from '../../../shared/discovery'
import type { FeaturedProperty, Footprint } from '../../../shared/featured-types'

const PropertyModel = lazy(() => import('./property-model/PropertyModel').catch(() => ({ default: UnavailableModel })))
const dayMs = 86_400_000
const rotationStart = Date.UTC(2026, 11, 4)
function dailyProperty(count: number, now = Date.now()) {
  const day = Math.floor((now - rotationStart) / dayMs)
  return count ? ((day % count) + count) % count : 0
}
const match = { building: 'Building-level match', tax_lot: 'Tax-lot match', unverified: 'Address match unverified', ambiguous: 'Multiple buildings on lot' }

function ModelPoster({ footprint }: { footprint: Footprint | null }) {
  if (!footprint) return <div className="model-poster" aria-hidden="true"><span /><span /><span /></div>
  const points = footprint.outlines.flat(2)
  const west = Math.min(...points.map(([x]) => x))
  const south = Math.min(...points.map(([, y]) => y))
  const span = Math.max(...points.map(([x, y]) => Math.max(x - west, y - south)), 1)
  return <div className="model-poster model-poster-plan" aria-hidden="true">{footprint.outlines.map(([outer], index) => {
    const polygon = outer.map(([x, y]) => `${((x - west) * 100) / span}% ${100 - ((y - south) * 100) / span}%`).join(', ')
    return <div key={index} style={{ clipPath: `polygon(${polygon})` }} />
  })}</div>
}

function UnavailableModel({ footprint, onUnavailable }: { footprint: Footprint | null; onUnavailable: () => void }) {
  useEffect(onUnavailable, [onUnavailable])
  return <ModelPoster footprint={footprint} />
}

export function FeaturedPropertyShowcase({ properties, preferences, liveReports }: {
  properties: readonly FeaturedProperty[]; preferences: DiscoveryPreferences; liveReports: boolean
}) {
  const headingId = useId()
  const section = useRef<HTMLElement>(null)
  const [index, setIndex] = useState(() => dailyProperty(properties.length))
  const [turn, setTurn] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [active, setActive] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [reduced, setReduced] = useState(true)
  const [announcement, setAnnouncement] = useState('')
  const [modelUnavailable, setModelUnavailable] = useState(false)
  const disableModel = useCallback(() => setModelUnavailable(true), [])
  const property = properties[index]
  const automatic = playing && active && !reduced && !hovered && !focused

  useEffect(() => {
    const node = section.current
    if (!node) return
    let visible = false
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    function update() {
      setActive(visible && !document.hidden)
      setReduced(media.matches)
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) setMounted(true)
      update()
    }, { rootMargin: '0px', threshold: .05 })
    observer.observe(node)
    media.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
    update()
    return () => {
      observer.disconnect()
      media.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])

  useEffect(() => {
    if (!automatic || properties.length < 2) return
    let timer: number
    function syncDailyProperty() {
      const now = Date.now()
      setIndex(dailyProperty(properties.length, now))
      timer = window.setTimeout(syncDailyProperty, dayMs - (now % dayMs))
    }
    syncDailyProperty()
    return () => window.clearTimeout(timer)
  }, [automatic, properties.length])

  if (!property) return null
  const { identity, footprint, neighborhood, evidence, checkedAt, coverage } = property
  const title = property.address.toLowerCase().replace(/\b[a-z]/g, char => char.toUpperCase())
  const rating = rateDiscovery(evidence, preferences)
  const scores = DISCOVERY_CATEGORIES.flatMap(key => rating.categories[key] ? [{ key, value: rating.categories[key]!.score }] : [])
  const usable = coverage.filter(source => source.status === 'ok' || source.status === 'truncated').length
  const formatted = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'America/New_York' }).format(new Date(checkedAt))

  function move(step: number) {
    const next = (index + step + properties.length) % properties.length
    setPlaying(false)
    setTurn(0)
    setIndex(next)
    setAnnouncement(`Property ${next + 1} of ${properties.length}: ${properties[next].address}`)
  }
  function rotate(step: number) {
    setPlaying(false)
    setTurn(previous => previous + step)
  }

  return <section className="property-showcase" aria-labelledby={headingId} ref={section}
    onFocusCapture={() => setFocused(true)} onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
    }} onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true) }} onPointerLeave={() => setHovered(false)}>
    <div className="showcase-topline"><span className="eyebrow">Featured NYC buildings</span>
      <span className="showcase-count">{index + 1} / {properties.length}</span></div>
    <div className="showcase-stage">
      {mounted && !modelUnavailable ? <Suspense fallback={<ModelPoster footprint={footprint} />}><PropertyModel key={identity.id} footprint={footprint}
        animate={automatic} turn={turn} onInteract={() => setPlaying(false)} onUnavailable={disableModel} /></Suspense> : <ModelPoster footprint={footprint} />}
      {!modelUnavailable && <div className="showcase-rotation" role="group" aria-label="Rotate building model">
        <button type="button" className="button icon showcase-icon" aria-label="Rotate model left" onClick={() => rotate(-1)}><RotateCcw size={16} aria-hidden="true" /></button>
        <button type="button" className="button icon showcase-icon" aria-label="Rotate model right" onClick={() => rotate(1)}><RotateCw size={16} aria-hidden="true" /></button>
      </div>}
      <p className="showcase-model-label">{footprint ? <a href="https://data.cityofnewyork.us/City-Government/BUILDING/5zhs-2jue/about_data">NYC footprint and roof height</a> : 'Illustrative model · verified geometry unavailable'}</p>
    </div>
    <div className="showcase-data" key={identity.id}>
      <div className="showcase-address"><div><h2 id={headingId}>{title}</h2><p>{neighborhood}, {identity.borough}</p></div>
        {rating.score !== null && <span className="showcase-score" aria-label={`Personalized discovery rating ${Math.round(rating.score)} out of 100`}>{Math.round(rating.score)}<small>/100</small></span>}</div>
      <p className="showcase-confidence">{match[identity.confidence]} · {usable}/{coverage.length} sources usable
        {scores.length > 0 && ` · ${Math.round(rating.confidence * 100)}% rating confidence`}</p>
      {scores.length ? <ul className="showcase-ratings" aria-label="Available discovery ratings">
        {scores.map(({ key, value }) => <li key={key}><span>{DISCOVERY_LABELS[key]}</span><strong key={Math.round(value)}>{Math.round(value)}<small>/100</small></strong></li>)}
      </ul> : <p className="showcase-rating-empty">Available records support a report. There’s insufficient evidence for a discovery rating.</p>}
      <div className="showcase-report"><span>Snapshot · {formatted}</span>
        <Link className="text-link" to={liveReports ? '/building/' + encodeURIComponent(identity.id) : '/how-it-works'}>
          {liveReports ? 'Read the full report' : 'How reports work'} <ArrowRight size={15} aria-hidden="true" />
        </Link></div>
    </div>
    <div className="showcase-controls" role="group" aria-label="Featured property controls">
      <button type="button" className="button icon showcase-icon" aria-label="Previous property" onClick={() => move(-1)}><ArrowLeft size={18} aria-hidden="true" /></button>
      {!reduced && <button type="button" className="button icon showcase-icon" aria-pressed={!playing}
        aria-label={playing ? 'Pause showcase' : 'Play showcase'} onClick={() => setPlaying(previous => !previous)}>
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>}
      <button type="button" className="button icon showcase-icon" aria-label="Next property" onClick={() => move(1)}><ArrowRight size={18} aria-hidden="true" /></button>
    </div>
    <p className="sr-only" aria-live="polite">{announcement}</p>
  </section>
}
