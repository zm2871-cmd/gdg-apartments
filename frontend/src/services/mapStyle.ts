import type { StyleSpecification } from 'maplibre-gl'

export function themeMapStyle(style: StyleSpecification): StyleSpecification {
  return { ...style, layers: style.layers.map(layer => {
    if (layer.type === 'background') return { ...layer, paint: { ...layer.paint, 'background-color': '#f8f6f2' } }
    const source = 'source-layer' in layer ? layer['source-layer'] : undefined
    if (layer.type === 'fill-extrusion' && source === 'building') return { ...layer, paint: { ...layer.paint, 'fill-extrusion-color': '#d4c9bd' } }
    if (layer.type !== 'fill') return layer
    const color = source === 'water' ? '#d3ceca'
      : source === 'building' ? '#ded5cc'
      : source === 'park' || /landcover_(wood|grass)|landuse_(cemetery|pitch)/.test(layer.id) ? '#e3ddcf'
      : layer.id === 'landuse_residential' ? '#f3efea' : undefined
    return color ? { ...layer, paint: { ...layer.paint, 'fill-color': color,
      ...(source === 'building' ? { 'fill-outline-color': '#ac9b8b' } : {}) } } : layer
  }) }
}
