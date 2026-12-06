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
  const [embed, setEmbed] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const position = validCoordinates(building.position) ? building.position : undefined
  const key = import.meta.env.VITE_GOOGLE_MAPS_EMBED_KEY?.trim()
  const streetView = position ? 'https://www.google.com/maps/@?' + new URLSearchParams({
    api: '1', map_action: 'pano', viewpoint: `${position.lat},${position.lng}`,
  }) : undefined

  // Nothing to show for sample addresses or buildings without a location, so leave the box out.
  if (building.sample || !position || !streetView) return null

  async function load() {
    setLoading(true)
    // Building coordinates are often mid-lot, where the nearest panorama can be a shop's indoor photo.
    // Stand on the building's own street instead; if that lookup fails, use the building point.
    let view: StreetViewpoint = position!
    try { if (housing.getStreetViewpoint) view = await housing.getStreetViewpoint(building.id) } catch { /* use the building point */ }
    setEmbed(streetViewEmbed(view, key))
    setLoading(false)
  }

  return <section className="panel building-imagery" aria-labelledby="imagery-title">
    <h2 id="imagery-title">Street-level view</h2>
    {embed && !failed ? <iframe className="street-view-frame" title={'Street View near ' + building.address}
      src={embed} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onError={() => setFailed(true)} />
      : <div className="imagery-placeholder"><Camera size={26} aria-hidden="true" /><p>{failed ? 'Could not load Street View.' : 'See the street near this building.'}</p></div>}
    {!embed && <button className="button secondary" disabled={loading} onClick={() => void load()}>{loading ? 'Finding the street…' : 'Load Street View'}</button>}
    <a className="text-link" href={streetView} target="_blank" rel="noopener noreferrer">Open Street View <ExternalLink size={14} /></a>
    <p className="imagery-note">Street View may show a nearby location or older images. Check the address. It does not show interiors.</p>
  </section>
}
