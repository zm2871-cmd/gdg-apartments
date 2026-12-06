import 'server-only';
// Where to stand for Street View. Building coordinates are often the middle of the lot, where the
// nearest panorama can be a shop's indoor 360° photo. Google's street photos sit on the road, so we
// move the point onto the building's own street (from NYC's street centerlines) and face the building.
import type { Identity } from '../domain';
import { literal, sodaQuery } from './client';

export type Viewpoint = { lat: number; lng: number; heading?: number; street?: string; matched: 'address' | 'street' | 'nearest' | 'none' };
type Point = [lng: number, lat: number];
type Segment = { name: string; ranges: [string, string][]; path: Point[] };

const SEARCH_METERS = 150;
// Large lots (e.g. a long apartment block) can put the point far from its own street.
const WIDE_SEARCH_METERS = 400;
const suffixes: Record<string, string> = {
  STREET: 'ST', AVENUE: 'AVE', AV: 'AVE', BOULEVARD: 'BLVD', PLACE: 'PL', ROAD: 'RD', DRIVE: 'DR', LANE: 'LN', COURT: 'CT',
  TERRACE: 'TER', PARKWAY: 'PKWY', EXPRESSWAY: 'EXPY', HIGHWAY: 'HWY', SQUARE: 'SQ', TURNPIKE: 'TPKE', CONCOURSE: 'CONC',
  NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', SAINT: 'ST',
};

/** "West 165th Street" and "W 165 ST" both become "W 165 ST". */
export function normalizeStreet(name: string) {
  return name.toUpperCase().replace(/[.,']/g, ' ').split(/\s+/).filter(Boolean)
    .map(word => suffixes[word] ?? word.replace(/^(\d+)(ST|ND|RD|TH)$/, '$1')).join(' ');
}

/** House number and street from a GeoSearch label such as "34-15 43 STREET, Long Island City, NY, USA". */
export function parseAddress(address: string) {
  const match = /^\s*(\d+[A-Z]?(?:-\d+[A-Z]?)?)\s+([^,]+)/i.exec(address);
  return match ? { number: match[1], street: normalizeStreet(match[2]) } : undefined;
}

/** Comparable house number: "350" -> 350, "34-15" and "34-015" -> 34015. Letters are ignored. */
export function houseKey(value: string) {
  const parts = value.replace(/[A-Z]/gi, '').split('-').map(Number);
  if (!parts.length || parts.some(part => !Number.isFinite(part))) return undefined;
  return parts.length === 2 ? parts[0] * 1000 + parts[1] : parts[0];
}

const inRange = (number: string, [low, high]: [string, string]) => {
  const [n, a, b] = [houseKey(number), houseKey(low), houseKey(high)];
  return n !== undefined && a !== undefined && b !== undefined && n >= Math.min(a, b) && n <= Math.max(a, b) && n % 2 === a % 2;
};

// Flat-earth meters are accurate enough over a few hundred meters.
const scale = (lat: number) => [111_320 * Math.cos(lat * Math.PI / 180), 110_540] as const;

/** The closest point on a polyline to a target, and its distance in meters. */
export function snap(path: Point[], target: Point) {
  const [kx, ky] = scale(target[1]);
  const toXY = ([lng, lat]: Point) => [(lng - target[0]) * kx, (lat - target[1]) * ky];
  let best = { point: path[0], meters: Infinity };
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, ay] = toXY(path[i]), [bx, by] = toXY(path[i + 1]);
    const length = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = length ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / length)) : 0;
    const [x, y] = [ax + t * (bx - ax), ay + t * (by - ay)];
    const meters = Math.hypot(x, y);
    if (meters < best.meters) best = { point: [target[0] + x / kx, target[1] + y / ky], meters };
  }
  return best;
}

/** Compass bearing in degrees from one point to another. */
export function bearing(from: Point, to: Point) {
  const [kx, ky] = scale(from[1]);
  return (Math.atan2((to[0] - from[0]) * kx, (to[1] - from[1]) * ky) * 180 / Math.PI + 360) % 360;
}

/** Prefer the block of the building's street that holds its house number, then its street, then any street. */
export function chooseViewpoint(identity: Identity, segments: Segment[]): Viewpoint {
  const target: Point = [identity.lng, identity.lat];
  const address = parseAddress(identity.address);
  const snapped = segments.filter(segment => segment.path.length > 1).map(segment => ({ segment, ...snap(segment.path, target) }));
  const closest = (rows: typeof snapped) => rows.sort((a, b) => a.meters - b.meters)[0];
  const sameStreet = address ? snapped.filter(row => normalizeStreet(row.segment.name) === address.street) : [];
  const onBlock = address ? sameStreet.filter(row => row.segment.ranges.some(range => inRange(address.number, range))) : [];
  const [pick, matched] = onBlock.length ? [closest(onBlock), 'address' as const]
    : sameStreet.length ? [closest(sameStreet), 'street' as const] : [closest(snapped), 'nearest' as const];
  if (!pick) return { lat: identity.lat, lng: identity.lng, matched: 'none' };
  const [lng, lat] = pick.point;
  // Too close to tell which way the building is: let Google pick the direction.
  return { lat: +lat.toFixed(6), lng: +lng.toFixed(6), heading: pick.meters > 3 ? Math.round(bearing(pick.point, target)) : undefined, street: pick.segment.name, matched };
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const isPoint = (value: unknown): value is Point => Array.isArray(value) && value.length >= 2 && value.every(Number.isFinite);

const columns = 'full_street_name,l_low_hn,l_high_hn,r_low_hn,r_high_hn,the_geom';
const options = { timeoutMs: 6_000, attempts: 3, backoffMs: 1_000 };

function toSegments(rows: Record<string, unknown>[]): Segment[] {
  return rows.flatMap(row => {
    const geometry = row.the_geom as { type?: string; coordinates?: unknown } | undefined;
    // Centerlines are MultiLineStrings; each part is a list of [lng, lat] points.
    const parts = Array.isArray(geometry?.coordinates) ? geometry.coordinates as unknown[] : [];
    const lines = geometry?.type === 'LineString' ? [parts] : parts;
    return lines.filter(Array.isArray).map(line => ({
      name: text(row.full_street_name),
      ranges: [[text(row.l_low_hn), text(row.l_high_hn)], [text(row.r_low_hn), text(row.r_high_hn)]].filter(([a, b]) => a && b) as [string, string][],
      path: (line as unknown[]).filter(isPoint).map(([lng, lat]) => [lng, lat] as Point),
    }));
  });
}

export async function fetchViewpoint(identity: Identity, signal?: AbortSignal): Promise<Viewpoint> {
  const near = `within_circle(the_geom,${identity.lat},${identity.lng},`;
  const nearby = toSegments(await sodaQuery('centerline', { select: columns, where: `${near}${SEARCH_METERS})`, limit: 60 }, signal, options));
  const first = chooseViewpoint(identity, nearby);
  const address = parseAddress(identity.address);
  if (first.matched === 'address' || !address) return first;
  // The city writes names like "W  165 ST", so match the words in order rather than the exact text.
  const words = address.street.split(' ').filter(word => !/^[NSEW]$/.test(word)).map(word => word.replace(/[^A-Z0-9]/g, '')).filter(Boolean);
  if (!words.length) return first;
  try {
    const wide = toSegments(await sodaQuery('centerline', {
      select: columns, where: `${near}${WIDE_SEARCH_METERS}) AND upper(full_street_name) like ${literal('%' + words.join('%') + '%')}`, limit: 60,
    }, signal, options));
    const second = chooseViewpoint(identity, wide);
    return second.matched === 'address' || (second.matched === 'street' && first.matched !== 'street') ? second : first;
  } catch {
    signal?.throwIfAborted();
    return first;
  }
}

const cache = new Map<string, { value: Viewpoint; expires: number }>();

/** Streets don't move: keep each building's viewpoint for a week. */
export async function viewpoint(identity: Identity, signal?: AbortSignal): Promise<Viewpoint> {
  const hit = cache.get(identity.id);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await fetchViewpoint(identity, signal);
  cache.set(identity.id, { value, expires: Date.now() + 7 * 86_400_000 });
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return value;
}
