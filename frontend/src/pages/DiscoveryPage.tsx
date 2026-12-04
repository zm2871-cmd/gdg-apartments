import { useEffect, useState } from 'react'
import { Search, X } from 'lucide-react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { useDiscovery } from '../app/useDiscovery'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import { DiscoveryControls, DiscoveryFilters, PreferenceSummary } from '../components/DiscoveryControls'
import { DiscoveryProgress } from '../components/DiscoveryProgress'
import { DiscoveryPropertyResult } from '../components/DiscoveryPropertyCard'
import { RankedPropertyList } from '../components/RankedPropertyList'
import { BoroughPicker, MapAreaAction, NeighborhoodPicker, SearchOptions } from '../components/DiscoverySearchControls'
import { EmptyState, ErrorPanel } from '../components/ui'
import { boroughs, validBounds, visibleCandidates } from '../services/discovery-model'
import { getDiscoveryAreas, type Bounds, type DiscoveryQuery, type Neighborhood, type SearchMode } from '../services/discovery'
import '../styles/discovery.css'

type SearchSettings = { mode: SearchMode; boroughs: string[]; neighborhood: string; bounds?: Bounds; grade: number; confidence: number }
const initial: SearchSettings = { mode: 'quick', boroughs: [], neighborhood: '', grade: 0, confidence: 0 }
const searchKey = 'hearthstone:v1:discovery-search'
let memorySettings = initial

function readSettings() {
  try {
    const raw = sessionStorage.getItem(searchKey)
    if (!raw || raw.length > 4096) return memorySettings
    const value = JSON.parse(raw) as SearchSettings & { borough?: string }
    const selected = Array.isArray(value.boroughs) ? value.boroughs : value.borough ? [value.borough] : []
    return {
      mode: value.mode === 'comprehensive' ? value.mode : 'quick',
      boroughs: boroughs.filter(borough => selected.includes(borough)),
      neighborhood: typeof value.neighborhood === 'string' ? value.neighborhood.slice(0, 120) : '',
      grade: [0, 60, 70, 80, 90].includes(value.grade) ? value.grade : 0,
      confidence: [0, .55, .7, .85, 1].includes(value.confidence) ? value.confidence : 0,
      bounds: Array.isArray(value.bounds) && value.bounds.length === 4 && validBounds(value.bounds) ? value.bounds : undefined,
    } satisfies SearchSettings
  } catch { return memorySettings }
}

export default function DiscoveryPage() {
  const { discovery } = useWorkspace()
  const { preferences, setPreferences, ready } = useDiscoveryPreferences()
  const { results, search, cancel } = useDiscovery(discovery)
  const [params, setParams] = useSearchParams()
  const { hash } = useLocation()
  const [settings, setSettings] = useState<SearchSettings>(() => {
    const saved = readSettings()
    const location = params.get('bounds')?.split(',').map(Number)
    return location?.length === 4 && validBounds(location as Bounds) ?
      { ...saved, bounds: location as Bounds, boroughs: [], neighborhood: '' } : saved
  })
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([])
  const [areasError, setAreasError] = useState('')
  const [invalidBudget, setInvalidBudget] = useState<string>()
  const loading = results.phase === 'running'
  const ranked = visibleCandidates(Object.values(results.candidates), preferences, settings.grade, settings.confidence)
  const top = ranked.filter(row => row.rating.score !== null && row.eligibility === 'eligible').slice(0, 10)
  const remaining = ranked.filter(row => row.rating.score === null || row.eligibility === 'unknown').slice(0, 10)
  const rated = ranked.filter(row => row.rating.score !== null)
  const averageConfidence = rated.length ? rated.reduce((sum, row) => sum + row.rating.confidence, 0) / rated.length : 0
  const averageCoverage = rated.length ? rated.reduce((sum, row) => sum + row.rating.coverage, 0) / rated.length : 0

  useEffect(() => {
    memorySettings = settings
    try { sessionStorage.setItem(searchKey, JSON.stringify(settings)) } catch { /* keeps settings in memory */ }
  }, [settings])

  useEffect(() => {
    if (!discovery) return
    const controller = new AbortController()
    getDiscoveryAreas(discovery, controller.signal).then(options => {
      if (!controller.signal.aborted) setNeighborhoods(options)
    }).catch(() => {
      if (!controller.signal.aborted) setAreasError('Neighborhoods are temporarily unavailable. You can still search by borough or map area.')
    })
    return () => controller.abort()
  }, [discovery])

  const query: DiscoveryQuery = {
      scope: {
        ...(settings.boroughs.length && { boroughs: settings.boroughs }),
        ...(settings.neighborhood && { neighborhood: settings.neighborhood }),
        ...(settings.bounds && { bounds: settings.bounds }),
      },
    mode: settings.mode, preferences, minRating: settings.grade, minConfidence: settings.confidence,
  }
  const canResume = !!results.progress?.cursor &&
    results.queryKey === JSON.stringify([query.scope, query.mode])
  function begin(cursor?: string) { void search(query, cursor) }
  function updateBudget(raw: string, badInput: boolean) {
    const value = raw === '' ? undefined : Number(raw)
    if (badInput || (value !== undefined && (!Number.isInteger(value) || value <= 0 || value > 100000))) {
      setInvalidBudget(raw)
      return
    }
    setInvalidBudget(undefined)
    setPreferences({ ...preferences, dealbreakers: { ...preferences.dealbreakers, maxMonthlyRent: value } })
  }
  function editPriorities() {
    const details = document.getElementById('preferences') as HTMLDetailsElement | null
    if (!details) return
    details.open = true
    details.querySelector('summary')?.focus()
    details.scrollIntoView({ block: 'nearest' })
  }
  function clearArea() {
    setSettings(previous => ({ ...previous, bounds: undefined }))
    if (params.has('bounds')) {
      const next = new URLSearchParams(params)
      next.delete('bounds')
      setParams(next, { replace: true })
    }
  }

  return <div className="container page discovery-page">
    <div className="page-heading"><p className="eyebrow">NYC property discovery</p>
      <h1>Find NYC buildings that fit your priorities</h1>
      <p>Choose where you’d like to live and see how buildings match what matters to you. Listings and rent are shown only when verified.</p></div>
    <section className="discovery-search" aria-label="Find buildings">
      <form className="discovery-search-form" onSubmit={event => { event.preventDefault(); if (!loading && invalidBudget === undefined) begin() }}>
        <BoroughPicker options={boroughs} selected={settings.boroughs} disabled={loading} onChange={selected => setSettings(previous => ({
          ...previous, boroughs: boroughs.filter(borough => selected.includes(borough)),
          neighborhood: previous.neighborhood && (!selected.length || neighborhoods.some(area => area.id === previous.neighborhood && selected.includes(area.borough)))
            ? previous.neighborhood : '',
        }))} />
        <div className="discovery-search-fields">
          <NeighborhoodPicker options={neighborhoods} selected={settings.neighborhood} boroughs={settings.boroughs}
            disabled={loading} onChange={neighborhood => setSettings(previous => ({ ...previous, neighborhood }))} />
          <label className="discovery-budget"><span>Monthly budget <span className="muted">optional</span></span>
            <span className="discovery-money-input"><span aria-hidden="true">$</span><input type="number" min="1" max="100000" step="1"
              disabled={loading || !ready} value={invalidBudget ?? preferences.dealbreakers?.maxMonthlyRent ?? ''} placeholder="e.g. 2,500"
              onChange={event => updateBudget(event.currentTarget.value, event.currentTarget.validity.badInput)}
              aria-invalid={invalidBudget !== undefined} aria-describedby="budget-help" /></span></label>
        </div>
        <p id="budget-help" className="discovery-budget-help">A budget is checked only against a verified rental price. Buildings without price data remain unverified.</p>
        {invalidBudget !== undefined && <p className="inline-error" role="alert">Enter a monthly amount between $1 and $100,000.</p>}
        <div className="discovery-area-action"><MapAreaAction to={'/map?selectArea=1' + (settings.bounds ? '&bounds=' + settings.bounds.join(',') : '')} selected={!!settings.bounds} />
          {settings.bounds && <span>Map area selected <button className="text-link" type="button" disabled={loading} onClick={clearArea}>
            <X size={14} aria-hidden="true" /> Clear area</button></span>}</div>
        <PreferenceSummary preferences={preferences} onEdit={editPriorities} />
        <SearchOptions mode={settings.mode} disabled={loading} onChange={mode => setSettings(previous => ({ ...previous, mode }))} />
        <div className="discovery-primary-action"><button type="submit" className="button primary" disabled={loading || invalidBudget !== undefined}>
          <Search size={18} aria-hidden="true" /> Find my top 10 properties</button>
          {canResume && !loading && <button type="button" className="button secondary" onClick={() => begin(results.progress?.cursor)}>Continue search</button>}</div>
      </form>
      {areasError && <p className="muted" role="status">{areasError}</p>}
    </section>
    <DiscoveryControls linked={hash === '#preferences'}><DiscoveryFilters minimumGrade={settings.grade} minimumConfidence={settings.confidence}
      onChange={(grade, confidence) => setSettings(previous => ({ ...previous, grade, confidence }))} /></DiscoveryControls>
    {results.synthetic && <p className="discovery-progress muted">These buildings and scores are fictional.</p>}
    <DiscoveryProgress areas={Object.values(results.areas)} progress={results.progress} phase={results.phase}
      preferences={preferences} evaluatedCount={Object.keys(results.candidates).length} ratedCount={rated.length}
      averageConfidence={averageConfidence} averageCoverage={averageCoverage} onCancel={cancel} />
    {results.phase === 'error' && <ErrorPanel message={results.errors.at(-1) ?? 'Discovery stopped unexpectedly.'} retry={() => begin()} />}
    {results.phase !== 'error' && results.errors.map(error => <p key={error} className="discovery-progress muted">{error}</p>)}
    {loading && !ranked.length && <div className="discovery-property-card discovery-property-skeleton" aria-hidden="true">
      <span /><div><span /><span /><span /></div>
    </div>}
    {top.length > 0 && <section className="discovery-results-section"><div className="discovery-results-heading"><h2>{results.progress?.exact ? 'Top matches in your area' : 'Best matches found so far'}</h2>
      <p>Building recommendations based on available evidence. Availability is shown separately.</p></div>
      <RankedPropertyList rows={top} synthetic={results.synthetic} /></section>}
    {remaining.length > 0 && <section className="discovery-results-section"><h2>Buildings needing more evidence</h2>
      <p className="muted">Available records are insufficient to verify a requirement or give these buildings a rating.</p>
      <div className="discovery-result-list">{remaining.map(row => <DiscoveryPropertyResult key={row.candidate.id} row={row} synthetic={results.synthetic} />)}</div></section>}
    {!ranked.length && results.phase === 'done' && <EmptyState title="No matching buildings">Try more boroughs, a wider map area, or fewer rating filters.</EmptyState>}
    {results.phase === 'idle' && <p className="discovery-ready">Start with all of NYC or select an area. Your best matches will appear as buildings are evaluated.</p>}
  </div>
}
