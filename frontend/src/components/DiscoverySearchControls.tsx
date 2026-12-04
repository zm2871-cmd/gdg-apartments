import { useId, useState, type KeyboardEvent } from 'react'
import { MapPinned } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Neighborhood, SearchMode } from '../services/discovery'

export function BoroughPicker({ options, selected, onChange, disabled = false }: {
  options: readonly string[]; selected: string[]; onChange: (value: string[]) => void; disabled?: boolean
}) {
  return <fieldset className="discovery-boroughs" disabled={disabled}>
    <legend>Where would you like to look?</legend>
    <div className="discovery-choice-row">
      <button type="button" className="discovery-choice" aria-pressed={!selected.length} onClick={() => onChange([])}>All NYC</button>
      {options.map(borough => <button type="button" key={borough} className="discovery-choice"
        aria-pressed={selected.includes(borough)} onClick={() => onChange(selected.includes(borough) ? selected.filter(value => value !== borough) : [...selected, borough])}>
        {borough}</button>)}
    </div>
  </fieldset>
}

export function NeighborhoodPicker({ options, selected, boroughs: selectedBoroughs, onChange, disabled = false }: {
  options: Neighborhood[]; selected: string; boroughs: string[]; onChange: (value: string) => void; disabled?: boolean
}) {
  const id = useId()
  const [input, setInput] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const chosen = options.find(option => option.id === selected)
  const available = options.filter(option => !selectedBoroughs.length || selectedBoroughs.includes(option.borough))
  const matches = available.filter(option => (option.label + ' ' + option.borough).toLowerCase().includes(input.toLowerCase())).slice(0, 8)
  function choose(value: Neighborhood) { onChange(value.id); setInput(''); setOpen(false) }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') { setOpen(false); return }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setOpen(true); setActive(value => (value + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % Math.max(matches.length, 1))
    }
    if (event.key === 'Enter' && open && matches[active]) { event.preventDefault(); choose(matches[active]) }
  }
  return <div className="discovery-neighborhood">
    <label htmlFor={id}>Neighborhood <span className="muted">optional</span></label>
    {chosen ? <div className="discovery-selected-neighborhood"><span>{chosen.label} · {chosen.borough}</span>
      <button type="button" className="text-link" onClick={() => onChange('')} disabled={disabled}>Clear</button></div> : <div className="discovery-neighborhood-input">
      <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open && matches.length > 0}
        aria-controls={open && matches.length ? id + '-options' : undefined}
        aria-activedescendant={open && matches[active] ? id + '-option-' + active : undefined}
        type="search" placeholder="Search neighborhoods" value={input} disabled={disabled || !options.length}
        onFocus={() => setOpen(true)} onChange={event => { setInput(event.target.value); setActive(0); setOpen(true) }}
        onBlur={() => setOpen(false)} onKeyDown={keyDown} />
      {open && input.trim() && !matches.length && <p className="discovery-neighborhood-options" role="status">No matching neighborhoods.</p>}
      {open && matches.length > 0 && <ul id={id + '-options'} role="listbox" aria-label="Neighborhoods" className="discovery-neighborhood-options">
        {matches.map((option, index) => <li id={id + '-option-' + index} role="option" aria-selected={index === active} key={option.id}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}>
          {option.label} <span>{option.borough}</span></li>)}
      </ul>}</div>}
  </div>
}

export function SearchOptions({ mode, onChange, disabled = false }: {
  mode: SearchMode; onChange: (mode: SearchMode) => void; disabled?: boolean
}) {
  return <details className="discovery-advanced">
    <summary>Search options</summary>
    <fieldset disabled={disabled}><legend>Search type</legend>
      <label><input type="radio" name="search-mode" checked={mode === 'quick'} onChange={() => onChange('quick')} /> Quick Search <span>Start with a focused search.</span></label>
      <label><input type="radio" name="search-mode" checked={mode === 'comprehensive'} onChange={() => onChange('comprehensive')} /> Detailed Search <span>Uses a larger search budget and may cover more buildings.</span></label>
    </fieldset>
  </details>
}

export function MapAreaAction({ to, selected = false }: { to: string; selected?: boolean }) {
  return <Link className="button secondary discovery-map-action" to={to}><MapPinned size={16} aria-hidden="true" /> {selected ? 'Change map area' : 'Select an area on the map'}</Link>
}
