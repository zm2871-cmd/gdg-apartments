import { useState } from 'react'
import { Camera, ExternalLink } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import type { Building, StreetViewpoint } from '../domain'
import type { HousingDataProvider } from '../services/contracts'
import { validCoordinates } from '../services/location'

/** The Street View frame for a viewpoint: the official Embed API with a key, else Google's keyless share embed. */
export function streetViewEmbed(view: StreetViewpoint, key?: string) {
  const heading = view.heading === undefined ? undefined : String(Math.round(view.heading))
  if (key) return 'https://www.google.com/maps/embed/v1/streetview?' + new URLSearchParams({
    key, location: `${view.lat},${view.lng}`, source: 'outdoor', radius: '25', ...(heading ? { heading } : {}),
  })
  // The same URL Google's own "Share → Embed a map" produces for a panorama.
  const camera = heading ? `!6m7!1m6!2m2!1d${view.lat}!2d${view.lng}!3f${heading}!4f0!5f1` : `!6m6!1m5!2m2!1d${view.lat}!2d${view.lng}!4f0!5f1`
  return 'https://www.google.com/maps/embed?pb=' + camera
}

export function BuildingImagery({ building }: { building: Building }) {
  const housing: HousingDataProvider = useWorkspace().housing
  const [manualEmbed, setManualEmbed] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const position = validCoordinates(building.position) ? building.position : undefined
  const key = import.meta.env.VITE_GOOGLE_MAPS_EMBED_KEY?.trim()
  const streetView = position ? 'https://www.google.com/maps/@?' + new URLSearchParams({
    api: '1', map_action: 'pano', viewpoint: `${position.lat},${position.lng}`,
  }) : undefined
  const verified = building.match === 'building'
  const embed = key && position && verified ? streetViewEmbed(position, key) : manualEmbed

  // Nothing to show for sample addresses or buildings without a location, so leave the box out.
  if (building.sample || !streetView) return null

  async function load(point: StreetViewpoint) {
    setLoading(true)
    // Stand on the building's own street. Retry once after a short wait: the first lookup after a
    // deploy, or while the city briefly refuses requests, can fail even though the next one works.
    let view = point
    for (let attempt = 0; housing.getStreetViewpoint && attempt < 2; attempt++) {
      try { view = await housing.getStreetViewpoint(building.id); break }
      catch { if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 1500)) }
    }
    setManualEmbed(streetViewEmbed(view))
    setLoading(false)
  }

  return <section className="panel building-imagery" aria-labelledby="imagery-title">
    <h2 id="imagery-title">Street-level view</h2>
    {embed && !failed ? <iframe className="street-view-frame" title={'Google Street View near ' + building.address}
      src={embed} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onError={() => setFailed(true)} />
      : <p className="imagery-unavailable"><Camera size={17} aria-hidden="true" />
        {verified ? 'An inline preview is unavailable.' : 'The building location is approximate. Check the address in Street View.'}</p>}
    {!key && position && verified && !manualEmbed &&
      <button className="button secondary" disabled={loading} onClick={() => void load(position)}>
        {loading ? 'Finding the street…' : 'Load Street View'}
      </button>}
    <a className="text-link" href={streetView} target="_blank" rel="noopener noreferrer">Open Street View <ExternalLink size={14} aria-hidden="true" /></a>
    {verified && <p className="imagery-note">Google Street View may show an older image or a nearby location. Check the address.</p>}
  </section>
}
