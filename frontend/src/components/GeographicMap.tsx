import { useEffect, useRef, useState } from 'react'
import { LngLatBounds, Marker, type Map } from 'maplibre-gl'
import type { Coordinates, NearbyMarker } from '../domain'
import { createGeographicMap } from './map-runtime'
import { watchBasemap, type BasemapStatus } from '../../../shared/basemap'
import BasemapNotice from './BasemapNotice'

type PointMarker = NearbyMarker & { point: { kind: 'geographic' } & Coordinates }

export default function GeographicMap({ position, markers, selected, onSelect }: {
  position: Coordinates; markers: PointMarker[]; selected?: string; onSelect: (id: string) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const map = useRef<Map | null>(null)
  const issueMarkers = useRef<Marker[]>([])
  const [status, setStatus] = useState<BasemapStatus>('loading')
  const [attempt, setAttempt] = useState(0)
  const { lng, lat } = position

  useEffect(() => {
    if (!host.current) return
    let instance: Map | undefined
    let stopWatching: (() => void) | undefined
    setStatus('loading')
    try {
      instance = createGeographicMap({
        container: host.current, center: [lng, lat], zoom: 15.5, scrollZoom: false,
        cooperativeGestures: true, dragRotate: false,
      })
      map.current = instance
      const building = document.createElement('span')
      building.className = 'geo-building'
      building.textContent = '●'
      building.title = 'Selected building'
      new Marker({ element: building }).setLngLat([lng, lat]).addTo(instance)
      stopWatching = watchBasemap(instance, setStatus)
    } catch {
      setStatus('unavailable')
    }
    return () => { stopWatching?.(); instance?.remove(); map.current = null }
  }, [lat, lng, attempt])

  const ready = status === 'ready' || status === 'degraded'

  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return
    issueMarkers.current = markers.map(marker => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'geo-pin pin-' + marker.category
      element.setAttribute('aria-label', marker.title)
      element.onclick = () => onSelect(marker.id)
      return new Marker({ element }).setLngLat([marker.point.lng, marker.point.lat]).addTo(instance)
    })
    return () => { issueMarkers.current.forEach(marker => marker.remove()); issueMarkers.current = [] }
  }, [markers, onSelect, ready, attempt])

  useEffect(() => {
    issueMarkers.current.forEach((marker, index) => {
      marker.getElement().setAttribute('aria-pressed', String(markers[index]?.id === selected))
    })
  }, [markers, selected, ready, attempt])

  useEffect(() => {
    if (!map.current || !ready || !markers.length) return
    const bounds = new LngLatBounds([lng, lat], [lng, lat])
    markers.forEach(marker => bounds.extend([marker.point.lng, marker.point.lat]))
    map.current.fitBounds(bounds, { padding: 38, maxZoom: 16, duration: 0 })
  }, [lat, lng, markers, ready, attempt])

  return <div className="geo-map">
    <div ref={host} className="geo-canvas" role="region" aria-label="Neighborhood street map" inert={status === 'unavailable'} />
    <BasemapNotice status={status} fallback="Browse the records below." onRetry={() => setAttempt(previous => previous + 1)} />
  </div>
}
