import { DISCOVERY_CATEGORIES, DISCOVERY_LABELS, assessDealbreakers, normalizeDiscoveryPreferences, rateDiscovery } from '../../../shared/discovery'
import type { DiscoveryCandidate, DiscoveryQuery, DiscoveryViewport, MapViewport } from './discovery'
import { sampleBuildings } from './mock'

export const cityViewport: MapViewport = { bounds: [-74.27, 40.48, -73.67, 40.93], zoom: 9 }
export const boroughs = ['Bronx', 'Brooklyn', 'Manhattan', 'Queens', 'Staten Island'] as const

export function discoveryPriorityLabels(preferences: DiscoveryQuery['preferences']) {
  const { categoryWeights } = normalizeDiscoveryPreferences(preferences)
  return DISCOVERY_CATEGORIES.filter(category => categoryWeights[category] > 0)
    .sort((a, b) => categoryWeights[b] - categoryWeights[a]).slice(0, 3).map(category => DISCOVERY_LABELS[category])
}

export function inBounds(candidate: DiscoveryCandidate, [west, south, east, north]: MapViewport['bounds']) {
  return candidate.lng >= west && candidate.lng <= east && candidate.lat >= south && candidate.lat <= north
}

export function visibleCandidates(candidates: DiscoveryCandidate[], preferences: DiscoveryQuery['preferences'], minimumGrade: number, minimumConfidence: number) {
  return candidates.map(candidate => ({
    candidate, rating: rateDiscovery(candidate.evidence, preferences),
    eligibility: assessDealbreakers(candidate.evidence, preferences),
  })).filter(row => row.eligibility !== 'excluded' && row.rating.confidence >= minimumConfidence &&
    (minimumGrade === 0 || (row.rating.score !== null && row.rating.score >= minimumGrade)))
    .sort((a, b) => Number(a.eligibility === 'unknown') - Number(b.eligibility === 'unknown') ||
      (b.rating.score ?? -1) - (a.rating.score ?? -1) || b.rating.coverage - a.rating.coverage ||
      a.candidate.address.localeCompare(b.candidate.address))
}
export type RatedCandidate = ReturnType<typeof visibleCandidates>[number]

const sampleLocations = [[-73.9609, 40.7186], [-73.9271, 40.7595], [-73.9853, 40.7272]]
export const discoverySamples: DiscoveryCandidate[] = sampleBuildings.map((building, index) => {
  const [lng, lat] = sampleLocations[index]
  const score = (offset: number) => ({
    score: 66 + (index * 13 + offset * 7) % 33,
    checkedAt: '2026-10-29T00:00:00.000Z', sources: ['Synthetic example'], confidence: .9, coverage: 1,
  })
  return {
    id: building.id, reportId: building.id, bbl: '', address: building.address, borough: building.borough,
    lng, lat, availability: 'unknown',
    evidence: { categories: Object.fromEntries(DISCOVERY_CATEGORIES.map((category, offset) => [category, score(offset)])),
      subratings: { repairs: score(1), heat: score(2), pests: score(3), sanitation: score(4), hazards: score(5),
        nearbyNoise: score(6), stationAccess: score(7), stationOptions: score(8), food: score(9),
        pharmacy: score(10), parks: score(11), marketValue: score(12) },
      warnings: [], criticalStatus: 'clear' },
  }
})

export function sampleViewport(viewport: MapViewport): DiscoveryViewport {
  return { areas: [], candidates: discoverySamples.filter(row => inBounds(row, viewport.bounds)), limited: false }
}

export function viewportAround(lng: number, lat: number): MapViewport {
  return { bounds: [lng - .011, lat - .009, lng + .011, lat + .009], zoom: 14 }
}

export function validBounds(value: MapViewport['bounds']) {
  const [west, south, east, north] = value
  return value.every(Number.isFinite) && west >= -74.4 && east <= -73.55 && south >= 40.36 && north <= 41.05 &&
    west < east && south < north
}
