import { useState } from 'react'
import { Camera, ExternalLink } from 'lucide-react'
import type { Building } from '../domain'
import { validCoordinates } from '../services/location'

export function BuildingImagery({ building }: { building: Building }) {
  const [showStreetView, setShowStreetView] = useState(false)
  const [failed, setFailed] = useState(false)
  const position = validCoordinates(building.position) ? building.position : undefined
  const key = import.meta.env.VITE_GOOGLE_MAPS_EMBED_KEY?.trim()
  const streetView = position ? 'https://www.google.com/maps/@?' + new URLSearchParams({
    api: '1', map_action: 'pano', viewpoint: `${position.lat},${position.lng}`,
  }) : undefined
  const embed = key && position ? 'https://www.google.com/maps/embed/v1/streetview?' + new URLSearchParams({
    key, location: `${position.lat},${position.lng}`, source: 'outdoor', radius: '25',
  }) : undefined

  return <section className="panel building-imagery" aria-labelledby="imagery-title">
    <h2 id="imagery-title">Street-level view</h2>
    {building.sample ? <p className="muted">No Street View for sample addresses.</p> : <>
      {showStreetView && embed && !failed ? <iframe className="street-view-frame" title={'Street View near ' + building.address}
        src={embed} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onError={() => setFailed(true)} />
        : <div className="imagery-placeholder"><Camera size={26} aria-hidden="true" /><p>{failed ? 'Could not load Street View.' : 'See the street near this building.'}</p></div>}
      {embed && !showStreetView && <button className="button secondary" onClick={() => setShowStreetView(true)}>Load Street View</button>}
      {streetView ? <a className="text-link" href={streetView} target="_blank" rel="noopener noreferrer">Open Street View <ExternalLink size={14} /></a>
        : <p className="muted">Street View unavailable: missing location.</p>}
      <p className="imagery-note">Street View may show a nearby location or older images. Check the address. It does not show interiors.</p>
    </>}
  </section>
}
