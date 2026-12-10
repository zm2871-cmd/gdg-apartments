import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, List, Map as MapIcon, MapPin, Scan, SlidersHorizontal, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { areaDiscoveryEvidence, rateDiscovery } from '../../../shared/discovery'
import { useWorkspace } from '../app/workspace'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import { AddressSearch } from '../components/AddressSearch'
import { DiscoveryControls, DiscoveryFilters } from '../components/DiscoveryControls'
import { CandidatePreview } from '../components/DiscoveryResults'
import { Dialog } from '../components/Dialog'
import { EmptyState, ErrorPanel, Skeleton } from '../components/ui'
import type { Building } from '../domain'
import { ServiceError } from '../services/contracts'
import { getDiscoveryViewport, prepareDiscoveryReport, type Bounds, type DiscoveryArea, type DiscoveryViewport, type MapViewport } from '../services/discovery'
import { cityViewport, discoverySamples, sampleViewport, validBounds, viewportAround, visibleCandidates } from '../services/discovery-model'
import '../styles/discovery.css'

const DiscoveryMapCanvas = lazy(() => import('../components/DiscoveryMapCanvas'))
const blank: DiscoveryViewport = { areas: [], candidates: [], limited: false }
const viewportKey = 'hearthstone:v1:discovery-viewport'
const mapFiltersKey = 'hearthstone:v1:map-filters'
let currentFilters = { grade: 0, confidence: 0 }
function restoreFilters() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(mapFiltersKey) ?? 'null')
    if (saved && [0, 60, 70, 80, 90].includes(saved.grade) && [0, .55, .7, .85, 1].includes(saved.confidence)) {
      return { grade: Number(saved.grade), confidence: Number(saved.confidence) }
    }
  } catch { /* Use the current in-memory filters. */ }
  return currentFilters
}

function restoreViewport() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(viewportKey) ?? 'null')
    if (saved && Array.isArray(saved.bounds) && saved.bounds.length === 4 && validBounds(saved.bounds) &&
      Number.isInteger(saved.zoom) && saved.zoom >= 8 && saved.zoom <= 18) return saved as MapViewport
  } catch { /* Use the default city bounds. */ }
  return cityViewport
}

export default function MapPage() {
  const { discovery, housing } = useWorkspace()
  const { preferences, notice, needsAttention } = useDiscoveryPreferences()
  const [params] = useSearchParams()
  const selectingArea = params.get('selectArea') === '1'
  const [customBounds, setCustomBounds] = useState<Bounds | undefined>(() => {
    const coordinates = params.get('bounds')?.split(',').map(Number)
    if (coordinates?.length === 4 && validBounds(coordinates as Bounds)) return coordinates as Bounds
    try {
      const raw = JSON.parse(sessionStorage.getItem(viewportKey) ?? 'null')?.customBounds
      return Array.isArray(raw) && raw.length === 4 && validBounds(raw as Bounds) ? raw as Bounds : undefined
    } catch { return undefined }
  })
  const [camera, setCamera] = useState<MapViewport>(() => customBounds ? { bounds: customBounds, zoom: 13 } : restoreViewport())
  const viewport = useMemo(() => customBounds ? { bounds: customBounds, zoom: camera.zoom } : camera, [camera, customBounds])
  const [fit, setFit] = useState<MapViewport>()
  const [result, setResult] = useState(blank)
  const [selected, setSelected] = useState<string>()
  const [selectedArea, setSelectedArea] = useState<string>()
  const [pinned, setPinned] = useState<Building>()
  const [prepared, setPrepared] = useState<Record<string, string>>({})
  const [preparing, setPreparing] = useState('')
  const [prepareError, setPrepareError] = useState('')
  const [filters, setFilters] = useState(restoreFilters)
  const { grade: minimumGrade, confidence: minimumConfidence } = filters
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [failure, setFailure] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState<'map' | 'list'>('map')
  const [tool, setTool] = useState<'filters' | 'boundary'>()
  const [sheet, setSheet] = useState(false)
  const listPane = useRef<HTMLDivElement>(null)
  const mapCache = useRef(new Map<string, { viewport: DiscoveryViewport; checked: number }>())
  const reportRequest = useRef<AbortController | undefined>(undefined)
  const key = JSON.stringify(viewport)
  const candidates = useMemo(() => visibleCandidates(result.candidates.map(candidate =>
    candidate.reportId || !prepared[candidate.id] ? candidate : { ...candidate, reportId: prepared[candidate.id] },
  ), preferences, minimumGrade, minimumConfidence), [result.candidates, prepared, preferences, minimumGrade, minimumConfidence])
  const areas = useMemo(() => result.areas.map(area => ({
    area, rating: rateDiscovery(areaDiscoveryEvidence(area.stats), preferences),
  })).filter(({ rating }) => rating.confidence >= minimumConfidence &&
    (!minimumGrade || (!rating.estimated && rating.score >= minimumGrade)))
    .map(({ area, rating }) => ({ area, grade: rating.estimated ? 'N/A' as const : rating.grade })),
  [result.areas, preferences, minimumConfidence, minimumGrade])
  const active = candidates.find(row => row.candidate.id === selected)
  const activeArea = areas.find(row => row.area.id === selectedArea)

  useEffect(() => () => reportRequest.current?.abort(), [])
  useEffect(() => {
    currentFilters = filters
    try { sessionStorage.setItem(mapFiltersKey, JSON.stringify(filters)) } catch { /* Keeps them in memory. */ }
  }, [filters])
  useEffect(() => {
    try { sessionStorage.setItem(viewportKey, JSON.stringify({ ...viewport, customBounds })) } catch { /* Keeps this viewport in memory. */ }
    const hit = mapCache.current.get(key)
    if (hit && Date.now() - hit.checked < 120_000) { setResult(hit.viewport); setStatus('ready'); return }
    setStatus('loading')
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const data = discovery ? await getDiscoveryViewport(discovery, viewport, controller.signal) : sampleViewport(viewport)
        if (controller.signal.aborted) return
        if (mapCache.current.size >= 12) mapCache.current.delete(mapCache.current.keys().next().value!)
        mapCache.current.set(key, { viewport: data, checked: Date.now() })
        setResult(data)
        setFailure('')
        setStatus('ready')
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult(blank)
          setFailure(error instanceof ServiceError && error.status === 503
            ? 'Property results are temporarily unavailable. You can still explore the map or select an area.'
            : error instanceof Error ? error.message : 'Try again to load properties in this area.')
          setStatus('error')
        }
      }
    }, 220)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [attempt, customBounds, discovery, key, viewport])

  useEffect(() => {
    if (!active && sheet) setSheet(false)
  }, [active, sheet])

  function searchArea() {
    mapCache.current.delete(key)
    setAttempt(value => value + 1)
  }

  function move(next: MapViewport) {
    setCamera(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
  }

  function moveTo(next: MapViewport, boundary?: Bounds) {
    setCustomBounds(boundary)
    setFit(next)
    move(next)
  }

  async function address(building: Building, signal: AbortSignal) {
    const resolved = await housing.resolveBuilding(building, signal)
    signal.throwIfAborted()
    setPinned(resolved)
    const samplePosition = !discovery ? discoverySamples.find(candidate => candidate.reportId === resolved.id) : undefined
    const position = resolved.position ?? samplePosition
    if (position) {
      setView('map')
      moveTo(viewportAround(position.lng, position.lat))
    }
  }

  function selectArea(id: string) {
    setSelectedArea(id)
    const area = result.areas.find(value => value.id === id)
    if (area) goToArea(area)
  }

  function goToArea(area: DiscoveryArea) {
    moveTo(area.bounds && validBounds(area.bounds) ? { bounds: area.bounds, zoom: Math.min(18, viewport.zoom + 3) } :
      viewportAround(area.lng, area.lat))
  }

  function selectProperty(id: string, fromMap = false) {
    if (selected !== id) {
      reportRequest.current?.abort()
      setPreparing('')
      setPrepareError('')
    }
    setSelected(id)
    if (window.matchMedia('(max-width: 48rem)').matches) setSheet(true)
    else if (fromMap) listPane.current?.querySelector<HTMLElement>('[data-property="' + CSS.escape(id) + '"]')
      ?.scrollIntoView({ block: 'nearest' })
  }

  function applyBoundary(bounds: Bounds) {
    setTool(undefined)
    setView('map')
    moveTo({ bounds, zoom: 15 }, bounds)
  }

  async function prepare() {
    if (!discovery || !active || !active.candidate.bbl) return
    const controller = new AbortController()
    const candidate = active.candidate
    reportRequest.current?.abort()
    reportRequest.current = controller
    setPrepareError('')
    setPreparing(candidate.id)
    try {
      const reportId = await prepareDiscoveryReport(discovery, candidate.bbl, controller.signal)
      if (!controller.signal.aborted) setPrepared(previous => ({ ...previous, [candidate.id]: reportId }))
    } catch (error) {
      if (!controller.signal.aborted) setPrepareError(error instanceof Error ? error.message : 'Could not prepare the building report.')
    } finally { if (!controller.signal.aborted) setPreparing('') }
  }

  const reportActions = active?.candidate.bbl && discovery && !active.candidate.reportId && <div>
    <button className="button secondary small" type="button" onClick={() => void prepare()}
      disabled={preparing === active.candidate.id} aria-busy={preparing === active.candidate.id}>
      {preparing === active.candidate.id ? 'Preparing report…' : 'Prepare building report'}
    </button>
    {prepareError && <p className="inline-error" role="alert">{prepareError}</p>}
  </div>
  const filterCount = Number(minimumGrade > 0) + Number(minimumConfidence > 0)
  const areaBounds = selectingArea && validBounds(camera.bounds) ? camera.bounds : viewport.bounds
  const discoverLink = validBounds(areaBounds) ? '/discover?bounds=' + areaBounds.join(',') : '/discover'

  return <div className="map-workspace discovery-page" data-view={view}>
    <div className="map-toolbar">
      <h1>Explore the map</h1>
      <AddressSearch label="Find an address on the map" button="Find" onChoose={address} />
      <div className="map-tools" role="group" aria-label="Map tools">
        <button type="button" className="button secondary" aria-haspopup="dialog" onClick={() => setTool('filters')}>
          <SlidersHorizontal size={16} aria-hidden="true" /> Filters{filterCount > 0 && <span>({filterCount})</span>}
          {needsAttention && <span className="map-filter-attention"><span className="sr-only">Priorities need attention</span></span>}
        </button>
        <button type="button" className="button secondary" aria-haspopup="dialog" onClick={() => setTool('boundary')}>
          <Scan size={16} aria-hidden="true" /> Boundary
        </button>
        <Link className="button ghost map-discover-link" to={discoverLink}>
          Discover in this area <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <div className="map-mobile-views" role="group" aria-label="View properties as">
        <button className="button ghost icon" type="button" aria-label="Map view" aria-controls="map-geography"
          aria-pressed={view === 'map'} onClick={() => setView('map')}><MapIcon size={18} aria-hidden="true" /></button>
        <button className="button ghost icon" type="button" aria-label="List view" aria-controls="map-results"
          aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={18} aria-hidden="true" /></button>
      </div>
    </div>
    {selectingArea && <div className="map-select-area" role="status"><span>Move or zoom the map to frame the part of NYC you want to search.</span>
      <Link className="button primary small" to={discoverLink}>Use visible map area <ArrowRight size={16} aria-hidden="true" /></Link></div>}
    {(customBounds || pinned || !discovery) && <div className="map-context">
      {!discovery && <span>Fictional properties and ratings in this demonstration</span>}
      {customBounds && <span className="map-context-item">Custom boundary applied <button type="button" className="button ghost icon"
        onClick={() => setCustomBounds(undefined)} aria-label="Clear boundary"><X size={16} aria-hidden="true" /></button></span>}
      {pinned && <span className="map-context-item"><MapPin size={17} aria-hidden="true" /> <strong>{pinned.address}</strong>
        <Link className="text-link" to={'/building/' + encodeURIComponent(pinned.id)}>Open report <ArrowRight size={15} aria-hidden="true" /></Link>
        <button type="button" className="button ghost icon" onClick={() => setPinned(undefined)} aria-label="Clear address">
          <X size={16} aria-hidden="true" />
        </button></span>}
    </div>}
    <div className="discovery-map-grid">
      <section id="map-geography" className="map-geography" aria-label="NYC map">
        <Suspense fallback={<Skeleton variant="map" label="Loading NYC map" count={1} />}>
          <DiscoveryMapCanvas initial={viewport} fit={fit} candidates={candidates} areas={areas}
            boundary={customBounds} pin={pinned?.position} selected={active?.candidate.id}
            onSelect={id => selectProperty(id, true)} onAreaSelect={selectArea} onViewport={move} />
        </Suspense>
        <div className="map-legend">
          <ul aria-label="Map legend">
            <li><span className="legend-dot rated" />Rated</li>
            <li><span className="legend-dot unrated" />Estimated building rating</li>
            <li><span className="legend-dot selected" />Selected</li>
            <li><span className="legend-dot cluster" />Cluster</li>
            {customBounds && <li><span className="legend-boundary" />Boundary</li>}
          </ul>
          <Link className="text-link map-list-link" to="/how-it-works">Sources and limitations</Link>
        </div>
      </section>
      <section id="map-results" aria-labelledby="properties-in-view" className="discovery-map-results">
        <div className="map-results-heading">
          <div><h2 id="properties-in-view">Properties in view</h2>
            <p role="status">{status === 'loading' ? 'Updating results…' : status === 'error' ? 'Results unavailable' :
              candidates.length + (candidates.length === 1 ? ' property' : ' properties') + (result.limited ? ' found so far' : '')}</p>
          </div>
          <button type="button" className="button ghost small" onClick={searchArea} disabled={status === 'loading'}>Search this area</button>
        </div>
        <div className="map-result-scroll" ref={listPane} tabIndex={0} aria-label="Scrollable property results" role="region">
          {status === 'loading' && !candidates.length && <Skeleton variant="rows" label="Loading properties in view" count={2} />}
          {status === 'error' && <ErrorPanel title="Couldn’t load properties" message={failure} retry={searchArea} />}
          {status === 'ready' && !candidates.length && <EmptyState title="No matching properties">{minimumGrade || minimumConfidence ?
            'Adjust filters to include more properties.' : 'Zoom in or select an area to see individual buildings.'}</EmptyState>}
          {candidates.length > 0 && <ul className="discovery-property-list">{candidates.map(row => {
            const isSelected = row.candidate.id === active?.candidate.id
            return <li key={row.candidate.id} data-property={row.candidate.id}><CandidatePreview row={row}
              onSelect={selectProperty} selected={isSelected} expanded={isSelected && !sheet} actions={reportActions} /></li>
          })}</ul>}
          {result.limited && <p className="muted map-limit">Results are limited in wide areas. Zoom in to find more buildings.</p>}
          {activeArea && <p className="map-limit" role="status">{activeArea.area.label} · {activeArea.grade === 'N/A' ? 'No observed area rating' : 'Grade ' + activeArea.grade}</p>}
          {areas.length > 0 && <details className="panel discovery-area-list"><summary>Area ratings</summary><ul>
            {areas.map(row => <li key={row.area.id}>
              <button type="button" className="text-link" onClick={() => selectArea(row.area.id)}>{row.area.label}</button>
              <span>{row.grade === 'N/A' ? 'No observed area rating' : row.grade} · {row.area.stats.eligible} candidates</span></li>)}</ul></details>}
          <Link className="text-link mobile-discover" to={discoverLink}>Discover in this area <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      </section>
    </div>
    {tool === 'filters' && <Dialog title="Map filters" onClose={() => setTool(undefined)}>
      {needsAttention && notice}
      <DiscoveryFilters minimumGrade={minimumGrade} minimumConfidence={minimumConfidence}
        onChange={(grade, confidence) => setFilters({ grade, confidence })} />
      <DiscoveryControls />
      {filterCount > 0 && <button type="button" className="button ghost" onClick={() => setFilters({ grade: 0, confidence: 0 })}>Reset filters</button>}
      {!needsAttention && notice}
    </Dialog>}
    {tool === 'boundary' && <Dialog title="Select a map area" onClose={() => setTool(undefined)}>
      <p className="muted">Move or zoom the map to frame your area, then select it.</p>
      <button type="button" className="button secondary" onClick={() => applyBoundary(camera.bounds)}>Use visible map area</button>
    </Dialog>}
    {sheet && active && <Dialog title="Property details" onClose={() => setSheet(false)} sheet>
      <CandidatePreview row={active} actions={reportActions} />
    </Dialog>}
  </div>
}
