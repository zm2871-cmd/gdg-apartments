import { expect, it, vi } from 'vitest'
import { ApiClient, ApiHousingDataProvider } from '../src/services/api'
import { themeMapStyle } from '../src/services/mapStyle'
import type { StyleSpecification } from 'maplibre-gl'

it('only accepts authorized interior photos matched to the report identity and a named unit', async () => {
  const identity = { id: 'nyc-example', address: '22 ASTOR PLACE, Manhattan', borough: 'Manhattan', lat: 40.73, lng: -73.99, confidence: 'building' }
  const photo = { buildingId: identity.id, address: identity.address, unit: '4A', kind: 'interior', authorized: true, verifiedMatch: true,
    imageUrl: 'https://licensed.example/interior.jpg', listingUrl: 'https://licensed.example/listing', caption: 'Living room', attribution: 'Authorized broker', license: 'Licensed for display' }
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ identity, checkedAt: '2026-11-24', demo: false, records: [], coverage: [], scores: [],
    interiorPhotos: [photo, { ...photo, unit: '' }, { ...photo, buildingId: 'other-building' }, { ...photo, address: 'Another address' },
      { ...photo, authorized: false }, { ...photo, verifiedMatch: false }, { ...photo, kind: 'exterior' }, { ...photo, imageUrl: 'http://insecure.example/p.jpg' }] }))
  const result = await new ApiHousingDataProvider(new ApiClient('/api', fetcher)).getBuildingReport(identity.id)
  expect(result.interiorPhotos).toEqual([photo])
})

it('themes semantic map fills without changing labels, street geometry, or attribution', () => {
  const style: StyleSpecification = { version: 8, sources: { tiles: { type: 'vector', url: 'https://example.test/tiles', attribution: 'Required attribution' } }, layers: [
    { id: 'water', type: 'fill', source: 'tiles', 'source-layer': 'water', paint: { 'fill-color': '#aaa' } },
    { id: 'building', type: 'fill', source: 'tiles', 'source-layer': 'building' },
    { id: 'park', type: 'fill', source: 'tiles', 'source-layer': 'park' },
    { id: 'road', type: 'line', source: 'tiles', 'source-layer': 'transportation', paint: { 'line-color': '#fff' } },
    { id: 'labels', type: 'symbol', source: 'tiles', layout: { 'text-field': '{name}' }, paint: { 'text-color': '#123' } },
  ] }
  const result = themeMapStyle(style)
  expect(result.sources).toEqual(style.sources)
  expect(result.layers.slice(3)).toEqual(style.layers.slice(3))
  expect(result.layers[0]).toMatchObject({ paint: { 'fill-color': '#d3ceca' } })
  expect(result.layers[1]).toMatchObject({ paint: { 'fill-outline-color': '#ac9b8b' } })
  expect(result.layers[2]).toMatchObject({ paint: { 'fill-color': '#e3ddcf' } })
  const extrusion = themeMapStyle({ ...style, layers: [{ id: 'building-3d', type: 'fill-extrusion', source: 'tiles', 'source-layer': 'building', paint: { 'fill-extrusion-height': 25 } }] })
  expect(extrusion.layers[0]).toMatchObject({ paint: { 'fill-extrusion-color': '#d4c9bd', 'fill-extrusion-height': 25 } })
  expect(style.layers[0]).toMatchObject({ paint: { 'fill-color': '#aaa' } })
})
