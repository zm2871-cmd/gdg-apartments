import 'server-only';
import { latLngToCell } from 'h3-js';
import {
  areaDiscoveryEvidence, areaDiscoveryStats, combineAreaDiscoveryStats, rateDiscovery, reportDiscoveryEvidence,
  type AreaDiscoveryStats, type AreaMeasure, type ComparableEvidence, type DiscoveryEvidence, type DiscoveryPreferences,
} from '../../../shared/discovery';
import type { Identity, Report } from '../domain';
import { cachedTransit, withTransit } from './transit';

type LocatedBuilding = Pick<Identity, 'id' | 'lat' | 'lng' | 'borough'>;
const duration = 15 * 60_000;
const reportEvidence = new WeakMap<Report, DiscoveryEvidence>();
const marketAreas = new Map<string, { ids: Set<string>; stats: AreaDiscoveryStats }>();
const contributions = new Map<string, AreaDiscoveryStats>();
let windowStart = -1;

function areas(building: LocatedBuilding): [ComparableEvidence['scope'], string][] {
  return [['local', latLngToCell(building.lat, building.lng, 8)], ['borough', building.borough], ['city', 'NYC']];
}

function expireAggregates() {
  const current = Math.floor(Date.now() / duration);
  if (windowStart === current) return;
  windowStart = current;
  marketAreas.clear();
  contributions.clear();
}

export function rememberComparable(building: LocatedBuilding, evidence: DiscoveryEvidence) {
  expireAggregates();
  const keys = areas(building);
  const city = marketAreas.get('city:NYC');
  if ((city?.ids.size ?? 0) >= 1500 || city?.ids.has(building.id)) return;
  const stats = areaDiscoveryStats([evidence]);
  if (!Object.values(stats.categories).some(value => value.observed) &&
      !Object.values(stats.subratings).some(value => value.observed)) return;
  contributions.set(building.id, stats);
  for (const [scope, key] of keys) {
    const id = scope + ':' + key;
    const bucket = marketAreas.get(id);
    if (bucket) {
      bucket.ids.add(building.id);
      bucket.stats = combineAreaDiscoveryStats([bucket.stats, stats]);
    } else {
      marketAreas.set(id, { ids: new Set([building.id]), stats });
    }
  }
}

function withoutBuilding(total: AreaDiscoveryStats, own: AreaDiscoveryStats): AreaDiscoveryStats {
  function subtract<K extends string>(values: Partial<Record<K, AreaMeasure>>, removed: Partial<Record<K, AreaMeasure>>) {
    const remaining: Partial<Record<K, AreaMeasure>> = {};
    for (const key of Object.keys(values) as K[]) {
      const sum = values[key]!;
      const contribution = removed[key];
      remaining[key] = { ...sum, eligible: sum.eligible - (contribution?.eligible ?? 1),
        observed: sum.observed - (contribution?.observed ?? 0), scoreSum: sum.scoreSum - (contribution?.scoreSum ?? 0),
        coverageSum: sum.coverageSum - (contribution?.coverageSum ?? 0),
        confidenceSum: sum.confidenceSum - (contribution?.confidenceSum ?? 0) };
    }
    return remaining;
  }
  return { eligible: total.eligible - 1,
    categories: subtract(total.categories, own.categories), subratings: subtract(total.subratings, own.subratings) };
}

export function withComparables(building: LocatedBuilding, evidence: DiscoveryEvidence): DiscoveryEvidence {
  expireAggregates();
  const comparables: ComparableEvidence[] = [];
  for (const [scope, key] of areas(building)) {
    const bucket = marketAreas.get(scope + ':' + key);
    if (!bucket || bucket.ids.size - Number(bucket.ids.has(building.id)) < 2) continue;
    const own = bucket.ids.has(building.id) ? contributions.get(building.id) : undefined;
    const { categories, subratings } = areaDiscoveryEvidence(own ? withoutBuilding(bucket.stats, own) : bucket.stats);
    comparables.push({ scope, categories, subratings });
  }
  if (!comparables.length && !evidence.comparables) return evidence;
  return { ...evidence, comparables: comparables.length ? comparables : undefined };
}

export function observedReportEvidence(report: Report) {
  const previous = reportEvidence.get(report);
  if (previous) return previous;
  const raw = reportDiscoveryEvidence(report);
  const evidence = {
    ...raw, warnings: raw.warnings.slice(0, 10).map(warning => ({
      ...warning, description: warning.description.slice(0, 600),
    })),
  };
  reportEvidence.set(report, evidence);
  return evidence;
}

export function reportRatingPayload(report: Report, preferences?: DiscoveryPreferences) {
  const observed = observedReportEvidence(report);
  const sample = report.demo || report.identity.demo;
  const evidence = sample ? observed : withTransit(observed, report.identity, cachedTransit());
  if (!sample) rememberComparable(report.identity, evidence);
  const discoveryEvidence = sample ? evidence : withComparables(report.identity, evidence);
  const rating = rateDiscovery(discoveryEvidence, preferences);
  return {
    ...report, discoveryEvidence,
    overallRating: {
      score: rating.score, grade: rating.grade, confidence: rating.confidence, confidenceLabel: rating.confidenceLabel,
      estimated: rating.estimated, estimateScope: rating.estimateScope, version: rating.version,
      categories: Object.entries(rating.categories).map(([category, observation]) => ({ category, score: observation.score })),
    },
  };
}
