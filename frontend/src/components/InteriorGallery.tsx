import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { InteriorPhoto } from '../domain'

export function InteriorGallery({ photos = [] }: { photos?: InteriorPhoto[] }) {
  const [unit, setUnit] = useState('')
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState<string>()
  const units = [...new Set(photos.map(photo => photo.unit))]
  const matches = photos.filter(photo => photo.unit === unit)
  const photo = matches[index]
  // Only show the gallery when a verified provider supplied photos.
  if (!photos.length) return null
  return <section className="panel interior-gallery" aria-labelledby="interiors-title">
    <h2 id="interiors-title">Apartment interiors</h2>
    <>
      <label htmlFor="photo-unit">Choose a unit</label>
      <select id="photo-unit" value={unit} onChange={event => { setUnit(event.target.value); setIndex(0); setFailed(undefined) }}>
        <option value="">Select a unit</option>
        {units.map(value => <option key={value} value={value}>Unit {value}</option>)}
      </select>
      {photo && <figure>
        {failed === photo.imageUrl ? <div className="imagery-placeholder">This photo could not be loaded.</div> :
          <img src={photo.imageUrl} alt={photo.caption} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(photo.imageUrl)} />}
        <figcaption><strong>Unit {photo.unit}</strong><p>{photo.caption}</p>
          <a href={photo.listingUrl} target="_blank" rel="noopener noreferrer">{photo.attribution}</a>
          <small>{photo.license}</small>
        </figcaption>
        <div className="gallery-controls"><button className="button secondary small" aria-label="Previous interior photo" disabled={index === 0} onClick={() => setIndex(value => value - 1)}><ChevronLeft size={16} /></button>
          <span role="status">Photo {index + 1} of {matches.length}</span>
          <button className="button secondary small" aria-label="Next interior photo" disabled={index === matches.length - 1} onClick={() => setIndex(value => value + 1)}><ChevronRight size={16} /></button></div>
      </figure>}
      <p className="imagery-note">Photos match this unit but may be old. Confirm current conditions with the agent.</p>
    </>
  </section>
}
