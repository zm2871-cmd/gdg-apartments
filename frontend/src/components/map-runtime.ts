import { Map, NavigationControl, setWorkerUrl, type MapOptions } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { defaultBasemapStyle } from '../../../shared/basemap'
import 'maplibre-gl/dist/maplibre-gl.css'

const configuredStyle = import.meta.env.VITE_MAP_STYLE_URL?.trim()

export function createGeographicMap(options: Omit<MapOptions, 'style'>) {
  setWorkerUrl(workerUrl)
  const map = new Map({ ...options, style: configuredStyle || defaultBasemapStyle })
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
  return map
}
