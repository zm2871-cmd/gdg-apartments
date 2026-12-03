import { useId } from 'react'

// Every curb, facade, window, and roof shares the same perspective projection.
const WIDTH = 1440
const HEIGHT = 700
const VANISH_X = 950
const HORIZON = 300
const FOCAL = 690
const EYE = 4.2
const STREET = 12
const STORY = 3.1

type Point = [number, number]
const project = (x: number, y: number, z: number): Point =>
  [VANISH_X + FOCAL * x / z, HORIZON + FOCAL * (EYE - y) / z]
const line = (a: Point, b: Point) => `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`
const quad = (points: Point[]) => 'M' + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L') + 'Z'
function random(seed: number) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647
}
type Building = { side: -1 | 1; start: number; end: number; stories: number; depth: number; tower: boolean; fireEscape: boolean }
function street(): Building[] {
  const next = random(29)
  const buildings: Building[] = []
  for (const side of [-1, 1] as const) {
    let z = 13
    while (z < 200) {
      const length = 8 + next() * 7
      buildings.push({ side, start: z, end: z + length, stories: 4 + Math.floor(next() * 3), depth: 7 + next() * 4,
        tower: next() > .5, fireEscape: next() > .35 })
      z += length + .8
    }
  }
  // Paint far-to-near so solid building faces hide geometry behind them.
  return buildings.sort((a, b) => b.start - a.start)
}
const buildings = street()

function BuildingFacade({ building: b }: { building: Building }) {
  const x = b.side * STREET
  const outer = x + b.side * b.depth
  const height = b.stories * STORY + .8
  const corner = (y: number, z: number) => project(x, y, z)
  const facade = quad([corner(0, b.start), corner(height, b.start), corner(height, b.end), corner(0, b.end)])
  const side = quad([corner(0, b.start), project(outer, 0, b.start), project(outer, height, b.start), corner(height, b.start)])
  const roof = quad([corner(height, b.start), project(outer, height, b.start), project(outer, height, b.end), corner(height, b.end)])
  const details: string[] = []
  const windows: string[] = []
  const bays = Math.max(2, Math.round((b.end - b.start) / 2.8))
  const bay = (b.end - b.start) / bays
  for (let floor = 0; floor < b.stories; floor++) {
    const base = floor * STORY
    if (floor) details.push(line(corner(base, b.start), corner(base, b.end)))
    for (let i = 0; i < bays; i++) {
      const z0 = b.start + (i + .28) * bay
      const z1 = z0 + bay * .4
      windows.push(quad([corner(base + .9, z0), corner(base + 2.3, z0), corner(base + 2.3, z1), corner(base + .9, z1)]))
      // Window sill and a fine central mullion, both on the facade plane.
      details.push(line(corner(base + .85, z0 - .08), corner(base + .85, z1 + .08)))
      details.push(line(corner(base + .9, (z0 + z1) / 2), corner(base + 2.3, (z0 + z1) / 2)))
    }
  }
  details.push(line(corner(height + .3, b.start), corner(height + .3, b.end)))
  const escape: string[] = []
  if (b.fireEscape) {
    const z0 = b.start + 1.5, z1 = Math.min(b.start + 4.5, b.end - 1), out = x - b.side * .7
    for (let floor = 1; floor < b.stories; floor++) {
      const y = floor * STORY
      escape.push(quad([corner(y, z0), project(out, y, z0), project(out, y, z1), corner(y, z1)]))
      escape.push(line(project(out, y + .8, z0), project(out, y + .8, z1)))
      escape.push(line(project(out, y, z0), project(out, y + .8, z0)))
      escape.push(line(project(out, y, z1), project(out, y + .8, z1)))
      if (floor < b.stories - 1) escape.push(line(project(out, y, floor % 2 ? z0 : z1), project(out, y + STORY, floor % 2 ? z1 : z0)))
    }
  }
  const tower: string[] = []
  if (b.tower) {
    const tx = x + b.side * 3, tz = (b.start + b.end) / 2
    for (const dx of [-.7, .7]) tower.push(line(project(tx + dx, height, tz), project(tx + dx, height + 1.8, tz)))
    tower.push(quad([project(tx - 1, height + 1.8, tz), project(tx - 1, height + 4, tz), project(tx + 1, height + 4, tz), project(tx + 1, height + 1.8, tz)]))
    tower.push(quad([project(tx - 1.2, height + 4, tz), project(tx, height + 5, tz), project(tx + 1.2, height + 4, tz)]))
  }
  return <g opacity={b.start > 80 ? .42 : b.start > 40 ? .65 : .9}>
    <path d={side} className="street-wall-return" />
    <path d={roof} className="street-roof" />
    <path d={facade} className={b.side === -1 ? 'street-wall-lit' : 'street-wall-shaded'} />
    <path d={windows.join('')} className="street-windows" />
    <path d={details.join('')} className="street-detail" />
    <path d={escape.join('')} className="street-escape" />
    <path d={tower.join('')} className="street-tower" />
  </g>
}
const surface = (x0: number, x1: number) => quad([project(x0, 0, 8), project(x1, 0, 8), project(x1, 0, 300), project(x0, 0, 300)])
const paving = Array.from({ length: 17 }, (_, i) => 17 + i * i * .8).flatMap(z => [
  line(project(-STREET, 0, z), project(-8, 0, z)), line(project(8, 0, z), project(STREET, 0, z)),
]).join('')
const lanes = Array.from({ length: 18 }, (_, i) => line(project(0, 0, 12 + i * i * .8), project(0, 0, 14 + i * i * .8))).join('')

export function StreetScene({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '')
  return <svg className={className} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={id + '-road'} x1="0" y1="1" x2="0" y2="0"><stop stopColor="#cbdad4" stopOpacity=".38" /><stop offset="1" stopColor="#fff" stopOpacity=".1" /></linearGradient>
      <radialGradient id={id + '-haze'} cx="66%" cy="43%" r="48%"><stop stopColor="#fff" stopOpacity=".8" /><stop offset=".7" stopColor="#fff" stopOpacity="0" /></radialGradient>
      <linearGradient id={id + '-light'}><stop stopColor="#fff" stopOpacity=".35" /><stop offset=".65" stopColor="#fff" stopOpacity="0" /></linearGradient>
    </defs>
    <path d={surface(-8, 8)} fill={`url(#${id}-road)`} />
    <g className="street-sidewalk"><path d={surface(-STREET, -8)} /><path d={surface(8, STREET)} /></g>
    <path className="street-paving" d={paving} />
    <path className="street-curb" d={line(project(-8, 0, 8), project(-8, 0, 300)) + line(project(8, 0, 8), project(8, 0, 300))} />
    <path className="street-lanes" d={lanes} />
    {buildings.map(b => <BuildingFacade key={b.side + '-' + b.start} building={b} />)}
    <rect width={WIDTH} height={HEIGHT} fill={`url(#${id}-haze)`} />
    <rect width={WIDTH} height={HEIGHT} fill={`url(#${id}-light)`} />
  </svg>
}
