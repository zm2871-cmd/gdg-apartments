import { cellToBoundary, latLngToCell } from 'h3-js';
import { areaDiscoveryStats, rateDiscovery, type DiscoveryPreferences } from '../../../shared/discovery';
import { enclosingBounds, type Bounds, type DiscoveryArea, type DiscoveryCandidate, type Point } from './model';

function group(rows: DiscoveryCandidate[], key: (row: DiscoveryCandidate) => string) {
  const groups = new Map<string, DiscoveryCandidate[]>();
  for (const row of rows) {
    const id = key(row);
    const existing = groups.get(id);
    if (existing) existing.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

function roundRobin<T>(lists: T[][]) {
  const result: T[] = [];
  const length = Math.max(0, ...lists.map(list => list.length));
  for (let index = 0; index < length; index++) {
    for (const list of lists) if (index < list.length) result.push(list[index]);
  }
  return result;
}

export function explorationOrder(candidates: DiscoveryCandidate[], preferences: DiscoveryPreferences) {
  const scores = new Map(candidates.map(candidate => {
    const rating = rateDiscovery(candidate.evidence, preferences);
    return [candidate.id, rating.estimated ? undefined : rating.score] as const;
  }));
  function orderGroups(groups: Map<string, DiscoveryCandidate[]>) {
    const means = Array.from(groups, ([id, rows]) => {
      const known = rows.flatMap(row => scores.get(row.id) ?? []);
      const value = known.length ? known.reduce((sum, item) => sum + item, 0) / known.length : 50;
      return { id, rows, value };
    });
    return means.sort((a, b) => b.value - a.value || a.id.localeCompare(b.id)).map(item => item.rows);
  }
  return roundRobin(orderGroups(group(candidates, row => row.borough)).map(borough =>
    roundRobin(orderGroups(group(borough, row => row.neighborhood ?? '')).map(neighborhood =>
      roundRobin(orderGroups(group(neighborhood, row => latLngToCell(row.lat, row.lng, 9))).map(cell =>
        cell.sort((a, b) => (scores.get(b.id) ?? 50) - (scores.get(a.id) ?? 50) || a.id.localeCompare(b.id)),
      )),
    )),
  ));
}

export function areasFor(candidates: DiscoveryCandidate[], zoom: number): DiscoveryArea[] {
  const level = zoom <= 9 ? 'borough' : zoom <= 11 ? 'neighborhood' : zoom <= 14 ? 'coarse' : 'fine';
  const resolution = zoom < 13 ? 7 : zoom < 15 ? 8 : zoom < 17 ? 9 : 10;
  const identify = (candidate: DiscoveryCandidate) => level === 'borough' ? candidate.borough
    : level === 'neighborhood' ? candidate.borough + ':' + (candidate.neighborhood ?? candidate.borough)
    : latLngToCell(candidate.lat, candidate.lng, resolution);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return Array.from(group(candidates, identify)).slice(0, 100).map(([key, rows]) => {
    const polygon = level === 'coarse' || level === 'fine' ? cellToBoundary(key, true) as Point[] : undefined;
    const points = polygon ?? rows.map(row => [row.lng, row.lat] as Point);
    return {
      id: level + ':' + key, label: level === 'borough' ? key : level === 'neighborhood' ? rows[0].neighborhood ?? rows[0].borough : 'H3 cell ' + key,
      level, lat: mean(rows.map(row => row.lat)), lng: mean(rows.map(row => row.lng)),
      bounds: enclosingBounds(points), polygon, stats: areaDiscoveryStats(rows.map(row => row.evidence)),
    };
  });
}

export function geographicWindows(bounds: Bounds, comprehensive: boolean) {
  const [west, south, east, north] = bounds;
  if (!comprehensive) return [bounds];
  const centerX = (west + east) / 2;
  const centerY = (south + north) / 2;
  return [
    [west, south, centerX, centerY], [centerX, south, east, centerY],
    [west, centerY, centerX, north], [centerX, centerY, east, north],
  ] satisfies Bounds[];
}
