import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { DISCOVERY_CATEGORIES, DISCOVERY_LABELS, DISCOVERY_SUBRATINGS, DISCOVERY_SUBRATING_LABELS,
  DEFAULT_PERSONAL_WEIGHTS, type DiscoveryPreferences } from '../../../shared/discovery'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import { discoveryPriorityLabels } from '../services/discovery-model'

export function PreferenceSummary({ preferences, onEdit }: { preferences: DiscoveryPreferences; onEdit: () => void }) {
  const ranked = discoveryPriorityLabels(preferences)
  return <div className="discovery-preference-summary">
    <div><strong>Your rating priorities</strong><p>{preferences.mode === 'default' ? 'Default balance' : preferences.mode === 'personal' ? 'Personal balance' : 'Advanced balance'} · {ranked.join(', ')}</p></div>
    <button type="button" className="button secondary small" onClick={onEdit}>Edit priorities</button>
  </div>
}

export function DiscoveryControls({ children, linked = false }: { children?: ReactNode; linked?: boolean }) {
  const { preferences, setPreferences, ready, sync } = useDiscoveryPreferences()
  const [error, setError] = useState('')
  const disclosure = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!linked || !disclosure.current) return
    disclosure.current.open = true
    disclosure.current.querySelector('summary')?.focus({ preventScroll: true })
    disclosure.current.scrollIntoView({ block: 'start' })
  }, [linked])
  function change(value: DiscoveryPreferences) {
    try { setPreferences(value); setError('') }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Check your priorities.') }
  }
  function weights(next: NonNullable<DiscoveryPreferences['weights']>) {
    change({ ...preferences, weights: next })
  }

  return <details id="preferences" ref={disclosure} className="panel discovery-priorities">
    <summary><SlidersHorizontal size={18} aria-hidden="true" /> Rating priorities</summary>
    <fieldset disabled={!ready}>
      <legend>Rating mode</legend>
      <div className="filter-row">{(['default', 'personal', 'advanced'] as const).map(mode => <button
        type="button" className="filter" key={mode} aria-pressed={preferences.mode === mode}
        onClick={() => change({ ...preferences, mode, ...(mode !== 'default' && {
          weights: { ...DEFAULT_PERSONAL_WEIGHTS,
            ...Object.fromEntries(Object.entries(preferences.weights ?? {}).map(([key, value]) => [key, Math.min(5, value)])),
          },
        }) })}>{mode[0].toUpperCase() + mode.slice(1)}</button>)}</div>
      {preferences.mode !== 'default' && <div className="discovery-weights">
        {DISCOVERY_CATEGORIES.map(category => <label key={category}>
          <span>{DISCOVERY_LABELS[category]}</span>
          <input type="range" min="0" max="5" step="0.5"
            value={preferences.weights?.[category] ?? DEFAULT_PERSONAL_WEIGHTS[category]}
            onChange={event => weights({
              ...DEFAULT_PERSONAL_WEIGHTS, ...preferences.weights, [category]: Number(event.target.value),
            })} />
          <span aria-hidden="true">{preferences.weights?.[category] ?? DEFAULT_PERSONAL_WEIGHTS[category]}</span>
        </label>)}
      </div>}
      {preferences.mode === 'advanced' && <div className="discovery-subratings">
        {DISCOVERY_CATEGORIES.map(category => <details key={category}>
          <summary>{DISCOVERY_LABELS[category]} measures</summary>
          <div className="discovery-weights">
            {DISCOVERY_SUBRATINGS[category].map(key => <label key={key}><span>{DISCOVERY_SUBRATING_LABELS[key]}</span>
              <input type="range" min="0" max="5" step="1" value={preferences.subweights?.[key] ?? 1}
                onChange={event => change({ ...preferences, subweights: { ...preferences.subweights, [key]: Number(event.target.value) } })} />
              <span aria-hidden="true">{preferences.subweights?.[key] ?? 1}</span>
            </label>)}
          </div>
        </details>)}
      </div>}
      <div className="discovery-field-grid">
        <label>Maximum monthly rent
          <input type="number" min="1" max="100000" step="1" value={preferences.dealbreakers?.maxMonthlyRent ?? ''}
            onChange={event => change({ ...preferences, dealbreakers: {
              ...preferences.dealbreakers, maxMonthlyRent: event.target.value ? Number(event.target.value) : undefined,
            } })} /></label>
        <label className="discovery-check"><input type="checkbox" checked={preferences.dealbreakers?.avoidCriticalHazards ?? false}
          onChange={event => change({ ...preferences, dealbreakers: {
            ...preferences.dealbreakers, avoidCriticalHazards: event.target.checked,
          } })} /> Avoid unresolved critical hazards</label>
        <label className="discovery-check"><input type="checkbox" checked={preferences.dealbreakers?.requireVerifiedRental ?? false}
          onChange={event => change({ ...preferences, dealbreakers: {
            ...preferences.dealbreakers, requireVerifiedRental: event.target.checked,
          } })} /> Require verified rent availability</label>
      </div>
      {children}
    </fieldset>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {sync && <p className="muted" role="status">{sync}</p>}
  </details>
}

export function DiscoveryFilters({ minimumGrade, minimumConfidence, onChange }: {
  minimumGrade: number; minimumConfidence: number; onChange: (grade: number, confidence: number) => void
}) {
  return <div className="discovery-field-grid">
    <label>Minimum grade
      <select value={minimumGrade} onChange={event => onChange(Number(event.target.value), minimumConfidence)}>
        <option value="0">Include unrated properties</option><option value="90">A</option><option value="80">B</option>
        <option value="70">C</option><option value="60">D</option>
      </select>
    </label>
    <label>Minimum confidence
      <select value={minimumConfidence} onChange={event => onChange(minimumGrade, Number(event.target.value))}>
        <option value="0">Any confidence</option><option value="0.55">55%</option><option value="0.7">70%</option>
        <option value="0.85">85%</option><option value="1">100%</option>
      </select>
    </label>
  </div>
}
