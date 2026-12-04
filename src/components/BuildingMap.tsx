'use client'

import { useEffect, useRef, useState } from 'react'
import { MapPin } from 'lucide-react'
import type { Map } from 'maplibre-gl'
import type { Report } from '@/lib/domain'
import { defaultBasemapStyle, watchBasemap, type BasemapStatus } from '../../shared/basemap'
import 'maplibre-gl/dist/maplibre-gl.css'

export default function BuildingMap({ report }: { report: Report }) {
  const container = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<BasemapStatus>('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!container.current || report.demo) return
    let disposed = false
    let map: Map | undefined
    let stopWatching: (() => void) | undefined
    setStatus('loading')
    import('maplibre-gl').then(lib => {
      if (disposed || !container.current) return
      const { lng, lat, address } = report.identity
      map = new lib.Map({
        container: container.current, style: process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim() || defaultBasemapStyle,
        center: [lng, lat], zoom: 15, attributionControl: { compact: true }, cooperativeGestures: true,
      })
      const instance = map
      stopWatching = watchBasemap(instance, setStatus)
      map.addControl(new lib.NavigationControl({ showCompass: false }))
      new lib.Marker({ color: '#065f46' }).setLngLat([lng, lat]).setPopup(new lib.Popup().setText(address)).addTo(instance)
      for (const record of report.records.filter(record => record.lat !== undefined && record.lng !== undefined).slice(0, 60)) {
        if (record.lng == null || record.lat == null) continue
        new lib.Marker({ color: record.scope === 'nearby' ? '#8c6718' : '#137553', scale: .55 })
          .setLngLat([record.lng, record.lat]).setPopup(new lib.Popup().setText(record.description)).addTo(instance)
      }
    }).catch(() => {
      if (!disposed) setStatus('unavailable')
    })
    return () => { disposed = true; stopWatching?.(); map?.remove() }
  }, [report, attempt])

  return <>
    {report.demo ? <div className="map-fallback"><MapPin size={24} aria-hidden="true" /><p>Fictional location for this example report.</p></div> :
      <>
        <div ref={container} className="map-container" role="region" aria-label="Building and record locations" hidden={status === 'unavailable'} />
        {status === 'loading' && <p className="status" role="status">Loading street map…</p>}
        {(status === 'unavailable' || status === 'degraded') && <div className="map-fallback">
          <p role="status">{status === 'degraded' ? 'Some street detail is unavailable.' : 'Street map unavailable. Browse the records below.'}</p>
          <button type="button" className="button secondary" onClick={() => setAttempt(value => value + 1)}>Retry street map</button>
        </div>}
      </>}
    <p className="chart-note">Nearby noise provides neighborhood context. The public record list includes locations where available.</p>
  </>
}
