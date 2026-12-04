import type { Map } from 'maplibre-gl'

export const defaultBasemapStyle = 'https://tiles.openfreemap.org/styles/positron'

export type BasemapStatus = 'loading' | 'ready' | 'degraded' | 'unavailable'

export function watchBasemap(map: Map, setStatus: (status: BasemapStatus) => void) {
  let seenTile = false
  let failed = false
  const timeout = window.setTimeout(() => { if (!seenTile) setStatus('unavailable') }, 12_000)
  const tile = map.on('sourcedata', event => {
    if (!event.coord || !['vector', 'raster'].includes(event.source?.type)) return
    seenTile = true
    failed = false
    window.clearTimeout(timeout)
    setStatus('ready')
  })
  const error = map.on('error', () => { failed = true })
  const idle = map.on('idle', () => {
    if (failed) setStatus(seenTile ? 'degraded' : 'unavailable')
  })
  const lost = map.on('webglcontextlost', () => setStatus('unavailable'))
  return () => {
    window.clearTimeout(timeout)
    tile.unsubscribe()
    error.unsubscribe()
    idle.unsubscribe()
    lost.unsubscribe()
  }
}
