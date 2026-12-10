import { useEffect, useRef, useState } from 'react'
import type { Feature, FeatureCollection, Point, Polygon } from 'geojson'
import { type GeoJSONSource, type Map } from 'maplibre-gl'
import { createGeographicMap } from './map-runtime'
import { watchBasemap, type BasemapStatus } from '../../../shared/basemap'
import BasemapNotice from './BasemapNotice'
import type { Bounds, DiscoveryArea, MapViewport } from '../services/discovery'
import type { Coordinates } from '../domain'
import { cityViewport, validBounds } from '../services/discovery-model'
import type { RatedCandidate } from './DiscoveryResults'
import type { DiscoveryGrade } from '../../../shared/discovery'

const blank: FeatureCollection = { type: 'FeatureCollection', features: [] }
const gradeColor: Record<DiscoveryGrade, string> = {
  A: '#137553', B: '#587025', C: '#8c6718', D: '#995325', F: '#a43c3c', 'N/A': '#626d72',
}
const coordinateFeatures = (rated: RatedCandidate[]): FeatureCollection<Point> => ({
  type: 'FeatureCollection',
  features: rated.map(({ candidate, rating }) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [candidate.lng, candidate.lat] },
    properties: { id: candidate.id, color: gradeColor[rating.estimated ? 'N/A' : rating.grade] },
  })),
})
type RatedArea = { area: DiscoveryArea; grade: DiscoveryGrade }

function annotations(bounds?: Bounds, pin?: Coordinates, selected?: RatedCandidate): FeatureCollection<Polygon | Point> {
  const features: Feature<Polygon | Point>[] = []
  if (bounds) {
    const [west, south, east, north] = bounds
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[
      [west, south], [east, south], [east, north], [west, north], [west, south],
    ]] } })
  }
  if (pin) features.push({ type: 'Feature', properties: { kind: 'address' }, geometry: { type: 'Point', coordinates: [pin.lng, pin.lat] } })
  if (selected) {
    const { candidate, rating } = selected
    features.push({ type: 'Feature', properties: { kind: 'selection', id: candidate.id, color: gradeColor[rating.estimated ? 'N/A' : rating.grade] },
      geometry: { type: 'Point', coordinates: [candidate.lng, candidate.lat] } })
  }
  return { type: 'FeatureCollection', features }
}

function ratedAreas(values: RatedArea[]): FeatureCollection<Polygon | Point> {
  return {
    type: 'FeatureCollection',
    features: values.map(({ area, grade }): Feature<Polygon | Point> => {
      const polygon = area.polygon
      const geometry: Polygon | Point = polygon && polygon.length >= 3
        ? { type: 'Polygon', coordinates: [[...polygon, polygon[0]]] }
        : { type: 'Point', coordinates: [area.lng, area.lat] }
      return { type: 'Feature', geometry, properties: { id: area.id, color: gradeColor[grade] } }
    }),
  }
}

function mapViewport(map: Map): MapViewport {
  const bounds = map.getBounds().toArray().flat()
  const requested = [
    Math.max(-74.39, bounds[0]), Math.max(40.37, bounds[1]),
    Math.min(-73.56, bounds[2]), Math.min(41.04, bounds[3]),
  ].map(value => Number(value.toFixed(4))) as MapViewport['bounds']
  return validBounds(requested) ? { bounds: requested, zoom: Math.round(map.getZoom()) } : cityViewport
}

export default function DiscoveryMapCanvas({ initial, fit, candidates, areas, boundary, pin, selected, onSelect, onAreaSelect, onViewport }: {
  initial: MapViewport; fit?: MapViewport; candidates: RatedCandidate[]; areas: RatedArea[]; selected?: string
  boundary?: Bounds; pin?: Coordinates
  onSelect: (id: string) => void; onAreaSelect: (id: string) => void; onViewport: (viewport: MapViewport) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<Map | null>(null)
  const initialView = useRef(initial)
  const events = useRef({ onSelect, onAreaSelect, onViewport })
  const [status, setStatus] = useState<BasemapStatus>('loading')
  const [layersReady, setLayersReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const active = candidates.find(row => row.candidate.id === selected)
  useEffect(() => { events.current = { onSelect, onAreaSelect, onViewport } }, [onSelect, onAreaSelect, onViewport])

  useEffect(() => {
    if (!host.current) return
    let map: Map | undefined
    let stopWatching: (() => void) | undefined
    setStatus('loading')
    setLayersReady(false)
    try {
      map = createGeographicMap({
        container: host.current,
        bounds: initialView.current.bounds, fitBoundsOptions: { padding: 24, maxZoom: initialView.current.zoom },
        maxBounds: [-74.39, 40.37, -73.56, 41.04], minZoom: 8, maxZoom: 18,
        cooperativeGestures: true, dragRotate: false, renderWorldCopies: false,
      })
      instance.current = map
      const current = map
      stopWatching = watchBasemap(map, setStatus)
      map.on('moveend', () => {
        if (!host.current?.clientWidth || !host.current.clientHeight) return
        initialView.current = mapViewport(current)
        events.current.onViewport(initialView.current)
      })
      map.once('load', () => {
        current.addSource('discovery-properties', { type: 'geojson', data: blank, cluster: true, clusterRadius: 40, clusterMaxZoom: 14 })
        current.addSource('discovery-areas', { type: 'geojson', data: blank })
        current.addSource('discovery-annotations', { type: 'geojson', data: blank })
        current.addLayer({ id: 'discovery-zone', type: 'fill', source: 'discovery-areas', filter: ['==', '$type', 'Polygon'],
          paint: { 'fill-color': ['get', 'color'], 'fill-opacity': .25, 'fill-outline-color': ['get', 'color'] } })
        current.addLayer({ id: 'discovery-zone-point', type: 'circle', source: 'discovery-areas',
          filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 14, 'circle-color': ['get', 'color'], 'circle-opacity': .58 } })
        current.addLayer({ id: 'discovery-cluster', type: 'circle', source: 'discovery-properties', filter: ['has', 'point_count'],
          paint: { 'circle-radius': ['step', ['get', 'point_count'], 12, 8, 16, 25, 21],
            'circle-color': '#405b75', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } })
        current.addLayer({ id: 'discovery-count', type: 'symbol', source: 'discovery-properties', filter: ['has', 'point_count'],
          layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-allow-overlap': true },
          paint: { 'text-color': '#ffffff' } })
        current.addLayer({ id: 'discovery-property', type: 'circle', source: 'discovery-properties', filter: ['!', ['has', 'point_count']],
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 6, 15, 10], 'circle-color': ['get', 'color'],
            'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } })
        current.addLayer({ id: 'discovery-boundary', type: 'line', source: 'discovery-annotations', filter: ['==', '$type', 'Polygon'],
          paint: { 'line-color': '#235990', 'line-width': 2, 'line-dasharray': [3, 2] } })
        current.addLayer({ id: 'discovery-address', type: 'circle', source: 'discovery-annotations', filter: ['==', ['get', 'kind'], 'address'],
          paint: { 'circle-radius': 8, 'circle-color': '#20649b', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
        current.addLayer({ id: 'discovery-selection', type: 'circle', source: 'discovery-annotations', filter: ['==', ['get', 'kind'], 'selection'],
          paint: { 'circle-radius': 12, 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': '#152c46' } })
        const hitLayers = ['discovery-selection', 'discovery-property', 'discovery-cluster', 'discovery-zone-point', 'discovery-zone']
        const featuresAt = (point: { x: number; y: number }) => current.queryRenderedFeatures(
          [[point.x - 5, point.y - 5], [point.x + 5, point.y + 5]], { layers: hitLayers },
        )
        current.on('mousemove', event => { current.getCanvas().style.cursor = featuresAt(event.point).length ? 'pointer' : '' })
        current.on('click', async event => {
          const marker = featuresAt(event.point)[0]
          if (!marker) return
          const id = marker.properties.id
          switch (marker.layer.id) {
            case 'discovery-property':
            case 'discovery-selection':
              if (typeof id === 'string') events.current.onSelect(id)
              return
            case 'discovery-zone':
            case 'discovery-zone-point':
              if (typeof id === 'string') events.current.onAreaSelect(id)
              return
          }
          if (marker.geometry.type !== 'Point') return
          const source = current.getSource<GeoJSONSource>('discovery-properties')
          const clusterId = Number(marker.properties.cluster_id)
          if (!source || !Number.isFinite(clusterId)) return
          try {
            const zoom = await source.getClusterExpansionZoom(clusterId)
            if (instance.current === current) current.easeTo({ zoom, center: marker.geometry.coordinates as [number, number],
              duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300 })
          } catch { /* The viewport may have changed during expansion. */ }
        })
        setLayersReady(true)
      })
    } catch { setStatus('unavailable') }
    return () => { stopWatching?.(); instance.current = null; map?.remove() }
  }, [attempt])

  useEffect(() => {
    if (!layersReady || !instance.current) return
    const map = instance.current
    void map.getSource<GeoJSONSource>('discovery-properties')?.setData(coordinateFeatures(candidates)).catch(() => {})
    void map.getSource<GeoJSONSource>('discovery-areas')?.setData(ratedAreas(areas)).catch(() => {})
  }, [areas, candidates, layersReady])

  useEffect(() => {
    if (!layersReady) return
    void instance.current?.getSource<GeoJSONSource>('discovery-annotations')?.setData(annotations(boundary, pin, active)).catch(() => {})
  }, [boundary, pin, active, layersReady])

  useEffect(() => {
    if (!instance.current || !layersReady || !fit) return
    instance.current.fitBounds(fit.bounds, { padding: 28, maxZoom: fit.zoom,
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 250 })
  }, [fit, layersReady])

  return <div className="geo-map discovery-map">
    <div className="geo-canvas" ref={host} role="region" aria-label="Interactive NYC property map" inert={status === 'unavailable'} />
    <BasemapNotice status={status} fallback="Browse buildings in the property list." onRetry={() => setAttempt(previous => previous + 1)} />
  </div>
}
