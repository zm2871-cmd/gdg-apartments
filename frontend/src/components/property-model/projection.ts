import type { Footprint, PointMeters } from '../../../../shared/featured-types'

const fallback: Footprint = { outlines: [[[[-17, -11], [17, -11], [17, 11], [-17, 11], [-17, -11]]]], roofMeters: 27 }
const tilt = .47
const elevation = Math.sqrt(1 - tilt ** 2)

export function createPropertyModel(footprint: Footprint | null) {
  const { outlines, roofMeters } = footprint ?? fallback
  const points = outlines.flat(2)
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const polygons = outlines.map(polygon => polygon.map(ring => ring.map(([x, y]): PointMeters => [x - cx, y - cy])))
  const radius = Math.max(...polygons.flat(2).map(([x, y]) => Math.hypot(x, y)))
  return { polygons, radius, height: roofMeters }
}

export function drawPropertyModel(ctx: CanvasRenderingContext2D, width: number, height: number,
  model: ReturnType<typeof createPropertyModel>, angle: number) {
  ctx.clearRect(0, 0, width, height)
  const scale = Math.min(width * .68 / (model.radius * 2), height * .74 / (model.height * elevation + model.radius * 2 * tilt))
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const originX = width / 2
  const originY = height / 2 + model.height * elevation * scale / 2
  function project([x, y]: PointMeters) {
    const depth = x * sin + y * cos
    return { x: originX + (x * cos - y * sin) * scale, y: originY + depth * scale * tilt, depth }
  }
  const screen = model.polygons.map(polygon => polygon.map(ring => ring.map(project)))
  const rise = model.height * scale * elevation
  function trace(yOffset: number, xOffset = 0) {
    ctx.beginPath()
    for (const polygon of screen) for (const ring of polygon) {
      ctx.moveTo(ring[0].x + xOffset, ring[0].y + yOffset)
      for (const point of ring.slice(1)) ctx.lineTo(point.x + xOffset, point.y + yOffset)
      ctx.closePath()
    }
  }

  trace(8, 9)
  ctx.fillStyle = '#0e3f3823'
  ctx.fill('evenodd')
  const walls = screen.flatMap(polygon => polygon.flatMap(ring => ring.slice(1).map((b, index) => ({ a: ring[index], b }))))
  walls.sort((a, b) => (a.a.depth + a.b.depth) - (b.a.depth + b.b.depth))
  for (const { a, b } of walls) {
    const length = Math.hypot(b.x - a.x, b.depth - a.depth)
    if (length < .001) continue
    const light = Math.round(53 + 20 * Math.abs((b.x - a.x) / length))
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.lineTo(b.x, b.y - rise)
    ctx.lineTo(a.x, a.y - rise)
    ctx.closePath()
    const shading = ctx.createLinearGradient(0, Math.min(a.y, b.y) - rise, 0, Math.max(a.y, b.y))
    shading.addColorStop(0, `hsl(158 21% ${light + 10}%)`)
    shading.addColorStop(1, `hsl(164 25% ${light - 9}%)`)
    ctx.fillStyle = shading
    ctx.fill()
    ctx.strokeStyle = '#21463b49'
    ctx.lineWidth = .65
    ctx.stroke()
  }
  trace(-rise)
  ctx.fillStyle = '#d7e6d9'
  ctx.fill('evenodd')
  ctx.strokeStyle = '#4b6e62'
  ctx.lineWidth = 1
  ctx.stroke()
}
