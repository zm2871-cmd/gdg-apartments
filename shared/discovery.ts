import type { Evidence, Identity, Report } from '../src/lib/domain';
import { sourceNames } from '../src/lib/nyc/sources';
import { groupKey, hasReliableBuildingSize, isResolvedViolation } from '../src/lib/scoring';

export const DISCOVERY_VERSION = 'nyc-insight-v2';
export const DISCOVERY_CATEGORIES = [
  'maintenance', 'health', 'safety', 'noise', 'transportation', 'convenience', 'affordability',
] as const;
export type DiscoveryCategory = typeof DISCOVERY_CATEGORIES[number];

export const DISCOVERY_LABELS: Record<DiscoveryCategory, string> = {
  maintenance: 'Maintenance', health: 'Health and sanitation', safety: 'Safety', noise: 'Noise',
  transportation: 'Transportation', convenience: 'Neighborhood convenience', affordability: 'Affordability',
};
export const DISCOVERY_SUBRATINGS = {
  maintenance: ['repairs', 'heat'], health: ['pests', 'sanitation'], safety: ['hazards'], noise: ['nearbyNoise'],
  transportation: ['stationAccess', 'stationOptions'], convenience: ['food', 'pharmacy', 'parks'],
  affordability: ['marketValue'],
} as const satisfies Record<DiscoveryCategory, readonly string[]>;
export type DiscoverySubrating = typeof DISCOVERY_SUBRATINGS[DiscoveryCategory][number];
export const DISCOVERY_SUBRATING_LABELS: Record<DiscoverySubrating, string> = {
  repairs: 'Repairs', heat: 'Heat and hot water', pests: 'Pests and bedbugs', sanitation: 'Sanitation', hazards: 'Reported hazards',
  nearbyNoise: 'Nearby noise', stationAccess: 'Distance to transit', stationOptions: 'Transit options',
  food: 'Groceries', pharmacy: 'Pharmacies', parks: 'Parks', marketValue: 'Rent relative to market',
};
const subratings: readonly DiscoverySubrating[] = DISCOVERY_CATEGORIES.flatMap(category =>
  [...DISCOVERY_SUBRATINGS[category]] as DiscoverySubrating[]);

export const DEFAULT_WEIGHTS: Readonly<Record<DiscoveryCategory, number>> = {
  maintenance: 20, health: 20, safety: 20, noise: 10, transportation: 10, convenience: 10, affordability: 10,
};
export const DISCOVERY_CONFIG = {
  version: DISCOVERY_VERSION,
  neutralBaseline: 75,
  evidenceFreshnessHalfLifeDays: 180,
  reportingWindowYears: 3,
  incident: {
    scale: { repairs: .7, heat: .8, pests: .65, sanitation: .55, hazards: 1.1, nearbyNoise: .16 },
    halfLifeDays: 365, smoothingUnits: 5, noiseExposureUnits: 12, resolvedMultiplier: .3,
    reliability: { violation: 1, inspection: 1, filing: .65, complaint: .25 },
    actionableSeverity: 6,
  },
  transit: { fullAccessMeters: 250, limitMeters: 1600, fullOptions: 4 },
  convenience: { fullAccessMeters: 200, limitMeters: 1600 },
  affordability: { fullValueRatio: .7, lowValueRatio: 1.4 },
  listingMaximumAgeMs: 7 * 86400000,
  grades: [[90, 'A'], [80, 'B'], [70, 'C'], [60, 'D'], [0, 'F']],
} as const;

type ObservationProvenance = { checkedAt: string; sources: string[]; confidence?: number; coverage?: number };
export type ScoreObservation = Required<ObservationProvenance> & { score: number };
export type CriticalWarning = { id: string; description: string; source: string; date: string; url?: string };
export type DiscoveryEvidence = {
  categories: Partial<Record<DiscoveryCategory, ScoreObservation>>;
  subratings?: Partial<Record<DiscoverySubrating, ScoreObservation>>;
  warnings: CriticalWarning[];
  criticalStatus?: 'clear' | 'unknown';
  inapplicable?: readonly (DiscoveryCategory | DiscoverySubrating)[];
  comparables?: readonly ComparableEvidence[];
};
export type ComparableEvidence = Pick<DiscoveryEvidence, 'categories' | 'subratings'> & {
  scope: 'local' | 'borough' | 'city';
};
export type DiscoveryDealbreakers = { avoidCriticalHazards?: boolean; requireVerifiedRental?: boolean; maxMonthlyRent?: number };
export type DiscoveryPreferences = {
  mode: 'default' | 'personal' | 'advanced';
  weights?: Partial<Record<DiscoveryCategory, number>>;
  subweights?: Partial<Record<DiscoverySubrating, number>>;
  dealbreakers?: DiscoveryDealbreakers;
};
export const DEFAULT_PREFERENCES: DiscoveryPreferences = { mode: 'default' };
export const DEFAULT_PERSONAL_WEIGHTS = Object.fromEntries(
  DISCOVERY_CATEGORIES.map(category => [category, DEFAULT_WEIGHTS[category] / 4]),
) as Record<DiscoveryCategory, number>;

function normalizeWeights<K extends string>(keys: readonly K[], weights: Record<K, number>): Record<K, number> {
  const max = Math.max(...keys.map(key => weights[key]));
  if (max <= 0) throw new RangeError('Choose at least one positive weight.');
  const total = keys.reduce((sum, key) => sum + weights[key] / max, 0);
  return Object.fromEntries(keys.map(key => [key, weights[key] / max / total])) as Record<K, number>;
}

function validateWeights<K extends string>(keys: readonly K[], input?: Partial<Record<K, number>>, max = Infinity) {
  if (input === undefined) return;
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.entries(input).some(([key, value]) =>
    !keys.includes(key as K) || typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max)) {
    throw new RangeError('Invalid rating weights.');
  }
}

export function normalizeDiscoveryPreferences(preferences: DiscoveryPreferences = DEFAULT_PREFERENCES) {
  if (!['default', 'personal', 'advanced'].includes(preferences.mode)) throw new RangeError('Invalid preference mode.');
  validateWeights(DISCOVERY_CATEGORIES, preferences.weights, preferences.mode === 'personal' ? 5 : Infinity);
  validateWeights(subratings, preferences.subweights);
  const budget = preferences.dealbreakers?.maxMonthlyRent;
  if (budget !== undefined && (!Number.isFinite(budget) || budget <= 0)) throw new RangeError('Invalid monthly rent limit.');
  const base = preferences.mode === 'personal' ? DEFAULT_PERSONAL_WEIGHTS : DEFAULT_WEIGHTS;
  const customWeights = normalizeWeights(DISCOVERY_CATEGORIES, { ...base, ...preferences.weights });
  const categoryWeights = preferences.mode === 'default'
    ? normalizeWeights(DISCOVERY_CATEGORIES, DEFAULT_WEIGHTS)
    : customWeights;
  const subcategoryWeights: Partial<Record<DiscoverySubrating, number>> = {};
  for (const category of DISCOVERY_CATEGORIES) {
    const keys: readonly DiscoverySubrating[] = DISCOVERY_SUBRATINGS[category];
    const weights = Object.fromEntries(keys.map(key => [key, preferences.subweights?.[key] ?? 1])) as Record<DiscoverySubrating, number>;
    const custom = normalizeWeights(keys, weights);
    for (const key of keys) subcategoryWeights[key] = preferences.mode === 'advanced' ? custom[key] : 1 / keys.length;
  }
  return { categoryWeights, subcategoryWeights, dealbreakers: preferences.dealbreakers ?? {} };
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
function validObservation(value?: ScoreObservation): value is ScoreObservation {
  return !!value && Number.isFinite(value.score) && value.score >= 0 && value.score <= 100 &&
    Number.isFinite(value.coverage) && value.coverage > 0 && value.coverage <= 1 &&
    Number.isFinite(value.confidence) && value.confidence >= 0 && value.confidence <= 1;
}
function weightedObservation<K extends string>(
  keys: readonly K[], values: Partial<Record<K, ScoreObservation>>, weights: Partial<Record<K, number>>,
  inapplicable: DiscoveryEvidence['inapplicable'] = [],
): ScoreObservation | null {
  let applicable = 0;
  let available = 0;
  let score = 0;
  let confidence = 0;
  let coverage = 0;
  let checkedAt = '';
  const sources = new Set<string>();
  for (const key of keys) {
    const value = values[key];
    const weight = weights[key] ?? 0;
    if (!weight || inapplicable.includes(key as DiscoveryCategory | DiscoverySubrating)) continue;
    applicable += weight;
    if (!validObservation(value)) continue;
    available += weight;
    score += weight * value.score;
    coverage += weight * value.coverage;
    confidence += weight * value.confidence;
    if (value.checkedAt && (!checkedAt || value.checkedAt < checkedAt)) checkedAt = value.checkedAt;
    for (const source of value.sources) sources.add(source);
  }
  if (!available) return null;
  return { score: Math.min(100, Math.round(score / available * 1e10) / 1e10), confidence: clamp(confidence / applicable),
    coverage: clamp(coverage / applicable), checkedAt, sources: [...sources].sort() };
}

export type DiscoveryGrade = typeof DISCOVERY_CONFIG.grades[number][1] | 'N/A';
export function discoveryGrade(score: number | null): DiscoveryGrade {
  return score === null || !Number.isFinite(score) || score < 0 || score > 100 ? 'N/A' :
    DISCOVERY_CONFIG.grades.find(([threshold]) => score >= threshold)![1];
}

export function confidenceLabel(confidence: number) {
  if (confidence >= .9) return 'Very high';
  if (confidence >= .75) return 'High';
  if (confidence >= .5) return 'Moderate';
  if (confidence >= .25) return 'Low';
  return confidence > 0 ? 'Very low' : 'Estimated only';
}

export function rateDiscovery(evidence: DiscoveryEvidence, preferences: DiscoveryPreferences = DEFAULT_PREFERENCES) {
  const { categoryWeights, subcategoryWeights } = normalizeDiscoveryPreferences(preferences);
  function available(input: Pick<DiscoveryEvidence, 'categories' | 'subratings' | 'inapplicable'>) {
    const categories = { ...input.categories };
    const inapplicable = [...(input.inapplicable ?? [])];
    for (const category of DISCOVERY_CATEGORIES) {
      const keys: readonly DiscoverySubrating[] = DISCOVERY_SUBRATINGS[category];
      if (keys.every(key => inapplicable.includes(key))) inapplicable.push(category);
      if (!input.subratings || !keys.some(key => input.subratings?.[key] !== undefined || inapplicable.includes(key))) continue;
      const composite = weightedObservation(keys, input.subratings, subcategoryWeights, inapplicable);
      if (composite) categories[category] = composite;
      else delete categories[category];
    }
    for (const key of DISCOVERY_CATEGORIES) {
      if (inapplicable.includes(key) || !validObservation(categories[key])) delete categories[key];
    }
    return { categories, observation: weightedObservation(DISCOVERY_CATEGORIES, categories, categoryWeights, inapplicable) };
  }
  const { categories, observation } = available(evidence);
  let score = observation?.score;
  let estimateScope: ComparableEvidence['scope'] | 'baseline' | null = null;
  if (score === undefined) {
    for (const comparable of evidence.comparables ?? []) {
      const estimate = available({ ...comparable, inapplicable: evidence.inapplicable }).observation;
      if (!estimate) continue;
      score = estimate.score;
      estimateScope = comparable.scope;
      break;
    }
    if (score === undefined) {
      score = DISCOVERY_CONFIG.neutralBaseline;
      estimateScope = 'baseline';
    }
  }
  const confidence = observation?.confidence ?? 0;
  const coverage = observation?.coverage ?? 0;
  return { score, grade: discoveryGrade(score), confidence, confidenceLabel: confidenceLabel(confidence),
    coverage, partial: coverage < 1 - Number.EPSILON, estimated: estimateScope !== null, estimateScope,
    warnings: evidence.warnings, categories, version: DISCOVERY_VERSION };
}

export function compareBuildingRatings<T extends { id: string; address: string; rating: Pick<ReturnType<typeof rateDiscovery>, 'score' | 'estimated'> }>(rows: readonly T[]) {
  const ordered = [...rows].sort((a, b) => b.rating.score - a.rating.score ||
    a.address.localeCompare(b.address, 'en-US') || a.id.localeCompare(b.id));
  const status = ordered.length < 2 || ordered.some(row => row.rating.estimated) ? 'insufficient_evidence'
    : ordered[0].rating.score === ordered[1].rating.score ? 'tied' : 'ranked';
  return { ordered, status } as const;
}

export function standardAndPersonalRatings(evidence: DiscoveryEvidence, preferences: DiscoveryPreferences = DEFAULT_PREFERENCES) {
  return { standard: rateDiscovery(evidence), personal: rateDiscovery(evidence, preferences) };
}

export type RentalListing = { monthlyRent: number; source: string; url: string; checkedAt: string };
export type RentalAssessment = { availability: 'unknown' } | { availability: 'verified_available'; listing: RentalListing };
export interface RentalListingProvider {
  getVerifiedRental(buildingId: string, signal?: AbortSignal): Promise<RentalListing | null>;
}
export function assessRental(listing: RentalListing | null, asOf: string): RentalAssessment {
  if (listing && /^https:\/\//i.test(listing.url) && positive(listing.monthlyRent) && listing.source.trim()) {
    const age = Date.parse(asOf) - Date.parse(listing.checkedAt);
    if (age >= 0 && age <= DISCOVERY_CONFIG.listingMaximumAgeMs) return { availability: 'verified_available', listing };
  }
  return { availability: 'unknown' };
}
export function assessDealbreakers(evidence: DiscoveryEvidence, preferences: DiscoveryPreferences, rental?: RentalAssessment): 'eligible' | 'excluded' | 'unknown' {
  const { dealbreakers } = normalizeDiscoveryPreferences(preferences);
  if (dealbreakers.avoidCriticalHazards && evidence.warnings.length) return 'excluded';
  const listing = rental?.availability === 'verified_available' ? rental.listing : undefined;
  if (listing && dealbreakers.maxMonthlyRent !== undefined && listing.monthlyRent > dealbreakers.maxMonthlyRent) return 'excluded';
  if ((dealbreakers.avoidCriticalHazards && evidence.criticalStatus !== 'clear') ||
    ((dealbreakers.requireVerifiedRental || dealbreakers.maxMonthlyRent !== undefined) && !listing)) return 'unknown';
  return 'eligible';
}

type RateableCandidate = { id: string; address: string; evidence: DiscoveryEvidence };
export function rateDiscoveryCandidate<T extends RateableCandidate>(candidate: T, preferences: DiscoveryPreferences) {
  return {
    candidate, rating: rateDiscovery(candidate.evidence, preferences),
    eligibility: assessDealbreakers(candidate.evidence, preferences),
  };
}

type RatedDiscoveryCandidate = ReturnType<typeof rateDiscoveryCandidate>;
export function meetsDiscoveryFilters(row: RatedDiscoveryCandidate, minimumScore: number, minimumConfidence: number) {
  return row.eligibility !== 'excluded' && row.rating.score >= minimumScore && row.rating.confidence >= minimumConfidence;
}

export function compareDiscoveryCandidates(a: RatedDiscoveryCandidate, b: RatedDiscoveryCandidate) {
  return Number(a.eligibility === 'unknown') - Number(b.eligibility === 'unknown') ||
    b.rating.score - a.rating.score || b.rating.coverage - a.rating.coverage ||
    a.candidate.address.localeCompare(b.candidate.address, 'en-US') || a.candidate.id.localeCompare(b.candidate.id);
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
function nonnegative(value: unknown): value is number {
  return value === 0 || positive(value);
}
function observation(score: number, provenance: ObservationProvenance): ScoreObservation {
  return { score, checkedAt: provenance.checkedAt, sources: provenance.sources,
    confidence: provenance.confidence ?? 1, coverage: provenance.coverage ?? 1 };
}
function distanceScore(distance: number, full: number, limit: number) {
  return 100 * clamp((limit - distance) / (limit - full));
}

type OpportunityScore = { observation: ScoreObservation | null; subratings: DiscoveryEvidence['subratings'] };
const standardSubweights = normalizeDiscoveryPreferences().subcategoryWeights;
function opportunity(category: DiscoveryCategory, values: NonNullable<DiscoveryEvidence['subratings']>): OpportunityScore {
  return { observation: weightedObservation(DISCOVERY_SUBRATINGS[category], values, standardSubweights), subratings: values };
}

type IncidentSubrating = keyof typeof DISCOVERY_CONFIG.incident.scale;
const { violations, requests, rodents, bedbugs, noise } = sourceNames;
const incidentSources: Record<IncidentSubrating, readonly string[]> = {
  repairs: [violations, requests], heat: [violations, requests],
  sanitation: [violations, requests], pests: [violations, requests, rodents, bedbugs],
  hazards: [violations], nearbyNoise: [noise],
};

function incidentSubratings(record: Evidence): IncidentSubrating[] {
  if (record.scope === 'nearby') {
    return record.source === noise && record.category === 'noise' ? ['nearbyNoise'] : [];
  }
  const result: IncidentSubrating[] = [];
  if (record.category === 'heat') result.push('heat');
  if (record.category === 'pests' || record.category === 'bedbugs') result.push('pests');
  if (record.category === 'maintenance') {
    result.push(/unsanitary|sanitation|sewage|garbage|refuse|mold/i.test(record.description) ? 'sanitation' : 'repairs');
  }
  // HPD class B and C violations also contribute to reported hazards.
  if (record.source === violations && record.kind === 'violation' && record.severity >= 3) result.push('hazards');
  return result;
}

const nycClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const dayMs = 86_400_000;
type Incident = { record: Evidence; day: string; burden: number; critical: boolean; subratings: IncidentSubrating[] };

function incidentTimestamp(value: string) {
  const zone = value.match(/(?:Z|[+-]\d{2}:?\d{2})$/i);
  const wall = zone ? value.slice(0, -zone[0].length) : value;
  const time = Date.parse((wall.length === 10 ? wall + 'T00:00:00' : wall) + 'Z');
  if (!Number.isFinite(time)) return NaN;
  const iso = new Date(time).toISOString();
  if (iso.slice(0, 10) !== wall.slice(0, 10)) return NaN;
  if (zone) return Date.parse(value);

  // Socrata also returns floating NYC timestamps. Check daylight and standard
  // time against the zone rules. A repeated hour uses its first occurrence.
  const clock = iso.slice(0, 19).replace('T', ' ');
  for (const hours of [4, 5]) {
    const instant = time + hours * 3_600_000;
    if (nycClock.format(instant) === clock) return instant;
  }
  return NaN;
}

function reportIncidents(report: Report, asOf: number): Incident[] {
  const config = DISCOVERY_CONFIG.incident;
  const incidents: Incident[] = [];
  for (const record of report.records) {
    const timestamp = incidentTimestamp(record.date);
    const age = (asOf - timestamp) / dayMs;
    if (!Number.isFinite(age) || age < 0) continue;
    const day = record.kind === 'complaint' ? nycClock.format(timestamp).slice(0, 10) : '';
    const resolved = isResolvedViolation(record);
    const burden = record.positive ? record.severity * config.reliability[record.kind] *
      2 ** (-age / config.halfLifeDays) * (resolved ? config.resolvedMultiplier : 1) : 0;
    const critical = record.source === violations && record.kind === 'violation' && record.positive &&
      record.severity >= config.actionableSeverity && !resolved;
    const subratings = incidentSubratings(record).filter(key => incidentSources[key].includes(record.source));
    incidents.push({ record, day, burden, critical, subratings });
  }
  return incidents;
}

function uniqueIncidents(incidents: Incident[]) {
  // Copies of the same 311 request can have different descriptors. Link every
  // observed complaint group to its official ID before selecting a representative.
  const links = new Map<string, string>();
  function root(key: string): string {
    let parent = links.get(key);
    while (parent !== undefined) {
      const next = links.get(parent) ?? parent;
      links.set(key, next);
      key = next;
      parent = links.get(key);
    }
    return key;
  }
  const ids = incidents.map(({ record, day }) => {
    const id = JSON.stringify([record.source, record.externalId || record.id]);
    if (record.kind === 'complaint') {
      const group = root(groupKey(record, day));
      const target = root(id);
      if (group !== target) links.set(group, target);
    }
    return id;
  });
  // Prefer an unresolved critical observation when copies disagree. Retain
  // the greatest burden per group, with stable identity and evidence tie breaks.
  const selected = new Map<string, Incident>();
  for (let index = 0; index < incidents.length; index++) {
    const incident = incidents[index];
    const key = root(ids[index]);
    const previous = selected.get(key);
    if (!previous || (Number(previous.critical) - Number(incident.critical) || previous.burden - incident.burden ||
      incident.record.id.localeCompare(previous.record.id) || incident.record.date.localeCompare(previous.record.date) ||
      incident.record.description.localeCompare(previous.record.description) ||
      incident.record.category.localeCompare(previous.record.category)) < 0) {
      selected.set(key, incident);
    }
  }
  return [...selected.values()];
}

type SourceCoverage = Report['coverage'][number];

const zeroIsAnObservation = new Set([violations, requests, noise]);
const sourceReliability: Record<string, number> = {
  [violations]: 1, [rodents]: 1, [bedbugs]: .65, [requests]: .25, [noise]: .25,
};

function scoreIncidents(key: IncidentSubrating, observed: Incident[], exposure: number,
  sourcesUsed: SourceCoverage[], asOf: number, relevance: number): ScoreObservation {
  const completeness = sourcesUsed.reduce((sum, source) => {
    const end = Date.parse(source.checkedAt);
    const start = Date.parse(source.periodStart ?? '');
    const expected = new Date(end);
    expected.setUTCFullYear(expected.getUTCFullYear() - DISCOVERY_CONFIG.reportingWindowYears);
    const window = Number.isFinite(start) ? clamp((end - start) / (end - expected.getTime())) : 1;
    return sum + window * (source.status === 'truncated' ? .5 : 1);
  }, 0) / incidentSources[key].length;
  const reliability = sourcesUsed.reduce((sum, source) => sum + (sourceReliability[source.source] ?? 0), 0)
    / sourcesUsed.length;
  const checkedAt = sourcesUsed.map(source => new Date(source.checkedAt).toISOString()).sort()[0];
  const freshness = 2 ** (-(asOf - Date.parse(checkedAt)) / (dayMs * DISCOVERY_CONFIG.evidenceFreshnessHalfLifeDays));
  const burden = observed.reduce((sum, event) => sum + event.burden, 0);
  const score = burden === 0 ? 100 : 100 * Math.exp(-DISCOVERY_CONFIG.incident.scale[key] * burden / exposure);
  return observation(score, { sources: sourcesUsed.map(source => source.source), checkedAt,
    coverage: completeness, confidence: completeness * reliability * freshness * relevance });
}

export function inapplicableDiscoveryCategories(identity: Pick<Identity, 'lotUnits' | 'lotBuildings' | 'confidence'>): DiscoveryEvidence['inapplicable'] {
  return identity.lotUnits === 0 && identity.lotBuildings === 1 &&
    (identity.confidence === 'building' || identity.confidence === 'tax_lot') ? ['affordability', 'marketValue'] : undefined;
}

export function reportDiscoveryEvidence(report: Report): DiscoveryEvidence {
  const values: NonNullable<DiscoveryEvidence['subratings']> = {};
  const evidence: DiscoveryEvidence = { categories: {}, subratings: values, warnings: [], criticalStatus: 'unknown' };
  const asOf = Date.parse(report.checkedAt);
  if (report.demo || report.identity.demo || !Number.isFinite(asOf)) return evidence;

  evidence.inapplicable = inapplicableDiscoveryCategories(report.identity);
  const matched = report.identity.confidence === 'building';
  const nearbyMatched = matched || report.identity.confidence === 'tax_lot';
  const sourcesWithData = new Map<string, SourceCoverage>();
  for (const entry of report.coverage) {
    const time = Date.parse(entry.checkedAt);
    if (['ok', 'stale', 'truncated'].includes(entry.status) && time <= asOf) sourcesWithData.set(entry.source, entry);
  }
  const incidents = reportIncidents(report, asOf);
  const critical = incidents.filter(({ record, critical }) => critical && record.scope !== 'nearby');
  const attributable = critical.filter(({ record }) => matched && (record.scope === 'building' || report.identity.lotBuildings === 1));
  evidence.warnings = uniqueIncidents(attributable).sort((a, b) => a.record.id.localeCompare(b.record.id)).map(({ record }) => ({
    id: record.id, description: record.description, source: record.source, date: record.date, url: record.url,
  }));

  const bySubrating = new Map<IncidentSubrating, Incident[]>();
  const populatedSources = new Set<string>();
  const incidentStates = new Map<string, string>();
  const conflicts = new Set<string>();
  const unclearScope = new Set<string>();
  const usable = incidents.filter(({ record, subratings }) => {
    if (!subratings.length || !sourcesWithData.has(record.source)) return false;
    if (record.scope === 'nearby' ? !nearbyMatched : !matched || (record.scope === 'tax_lot' && report.identity.lotBuildings !== 1)) {
      unclearScope.add(record.source);
      return false;
    }
    populatedSources.add(record.source);
    const id = JSON.stringify([record.source, record.externalId || record.id]);
    const state = JSON.stringify([record.positive, isResolvedViolation(record), record.severity]);
    const prior = incidentStates.get(id);
    if (prior !== undefined && prior !== state) conflicts.add(record.source);
    incidentStates.set(id, state);
    return true;
  });
  const violationCoverage = sourcesWithData.get(violations);
  if (matched && (report.identity.hpd || report.identity.lotBuildings === 1) &&
      violationCoverage?.status === 'ok' && !critical.length && !unclearScope.has(violations) &&
      !conflicts.has(violations) && (violationCoverage.count === 0 || populatedSources.has(violations))) {
    evidence.criticalStatus = 'clear';
  }
  for (const incident of uniqueIncidents(usable)) {
    for (const key of incident.subratings) {
      const bucket = bySubrating.get(key);
      if (bucket) bucket.push(incident);
      else bySubrating.set(key, [incident]);
    }
  }
  const buildingExposure = hasReliableBuildingSize(report)
    ? report.identity.lotUnits! + DISCOVERY_CONFIG.incident.smoothingUnits : 0;
  for (const key of Object.keys(incidentSources) as IncidentSubrating[]) {
    if (key === 'nearbyNoise' ? !nearbyMatched : !matched) continue;
    const records = bySubrating.get(key) ?? [];
    const exposure = key === 'nearbyNoise' ? DISCOVERY_CONFIG.incident.noiseExposureUnits : buildingExposure;
    if (!exposure && records.some(record => record.burden > 0)) continue;
    const sourcesWithRelevantRecords = new Set(records.map(({ record }) => record.source));
    const sourcesUsed = incidentSources[key].flatMap(source => {
      const entry = sourcesWithData.get(source);
      if (!entry) return [];
      if (sourcesWithRelevantRecords.has(source)) return [entry];
      const matchedScope = source === noise || report.identity.lotBuildings === 1 ||
        (source === violations && !!report.identity.hpd);
      const verifiedEmpty = entry.count === 0 && matchedScope && zeroIsAnObservation.has(source);
      return entry.status === 'ok' && !unclearScope.has(source) && (verifiedEmpty || populatedSources.has(source)) ? [entry] : [];
    });
    if (!sourcesUsed.length) continue;
    const identityRelevance = key === 'nearbyNoise' && !matched ? .75 : 1;
    const relevance = sourcesUsed.reduce((sum, {source}) => sum + (conflicts.has(source) || unclearScope.has(source) ? .5 : 1), 0)
      / sourcesUsed.length * identityRelevance;
    values[key] = scoreIncidents(key, records, exposure, sourcesUsed, asOf, relevance);
  }
  for (const category of ['maintenance', 'health', 'safety', 'noise'] as const) {
    const value = opportunity(category, values).observation;
    if (value) evidence.categories[category] = value;
  }
  return evidence;
}

export function transportationEvidence(input: { nearestStationMeters?: number; nearbyStations?: number } & ObservationProvenance): OpportunityScore {
  const { fullAccessMeters, limitMeters, fullOptions } = DISCOVERY_CONFIG.transit;
  const values: NonNullable<DiscoveryEvidence['subratings']> = {};
  if (nonnegative(input.nearestStationMeters)) values.stationAccess = observation(distanceScore(input.nearestStationMeters, fullAccessMeters, limitMeters), input);
  if (nonnegative(input.nearbyStations)) values.stationOptions = observation(100 * clamp(input.nearbyStations / fullOptions), input);
  return opportunity('transportation', values);
}
export function scoreTransportation(input: Parameters<typeof transportationEvidence>[0]): ScoreObservation | null {
  return transportationEvidence(input).observation;
}
export function convenienceEvidence(input: { distancesMeters: Partial<Record<'food' | 'pharmacy' | 'parks', number>> } & ObservationProvenance): OpportunityScore {
  const { fullAccessMeters, limitMeters } = DISCOVERY_CONFIG.convenience;
  const values: NonNullable<DiscoveryEvidence['subratings']> = {};
  for (const key of DISCOVERY_SUBRATINGS.convenience) {
    const distance = input.distancesMeters[key];
    if (nonnegative(distance)) values[key] = observation(distanceScore(distance, fullAccessMeters, limitMeters), input);
  }
  return opportunity('convenience', values);
}
export function scoreConvenience(input: Parameters<typeof convenienceEvidence>[0]): ScoreObservation | null {
  return convenienceEvidence(input).observation;
}
export function scoreAffordability(input: { monthlyRent?: number; referenceMonthlyRent?: number } & ObservationProvenance): ScoreObservation | null {
  if (!positive(input.monthlyRent) || !positive(input.referenceMonthlyRent)) return null;
  const { fullValueRatio, lowValueRatio } = DISCOVERY_CONFIG.affordability;
  return observation(100 * clamp((lowValueRatio - input.monthlyRent / input.referenceMonthlyRent) / (lowValueRatio - fullValueRatio)), input);
}

export type AreaMeasure = {
  eligible: number;
  observed: number;
  scoreSum: number;
  coverageSum: number;
  confidenceSum: number;
  checkedAt: string;
  sources: string[];
};
export type AreaDiscoveryStats = {
  eligible: number;
  categories: Partial<Record<DiscoveryCategory, AreaMeasure>>;
  subratings: Partial<Record<DiscoverySubrating, AreaMeasure>>;
};

function areaMeasure<K extends string>(
  groups: readonly AreaDiscoveryStats[],
  key: K,
  select: (group: AreaDiscoveryStats) => Partial<Record<K, AreaMeasure>>,
): AreaMeasure {
  const result: AreaMeasure = {eligible: 0, observed: 0, scoreSum: 0, coverageSum: 0, confidenceSum: 0, checkedAt: '', sources: []};
  const sources = new Set<string>();
  for (const group of groups) {
    const value = select(group)[key];
    result.eligible += value?.eligible ?? group.eligible;
    if (!value?.observed) continue;
    result.observed += value.observed;
    result.scoreSum += value.scoreSum;
    result.coverageSum += value.coverageSum;
    result.confidenceSum += value.confidenceSum;
    if (value.checkedAt && (!result.checkedAt || value.checkedAt < result.checkedAt)) result.checkedAt = value.checkedAt;
    for (const source of value.sources) sources.add(source);
  }
  result.sources = [...sources].sort();
  return result;
}

export function combineAreaDiscoveryStats(groups: readonly AreaDiscoveryStats[]): AreaDiscoveryStats {
  const result: AreaDiscoveryStats = {
    eligible: groups.reduce((sum, group) => sum + group.eligible, 0), categories: {}, subratings: {},
  };
  for (const key of DISCOVERY_CATEGORIES) {
    const value = areaMeasure(groups, key, group => group.categories);
    if (value.observed || value.eligible !== result.eligible) result.categories[key] = value;
  }
  for (const key of subratings) {
    const value = areaMeasure(groups, key, group => group.subratings);
    if (value.observed || value.eligible !== result.eligible) result.subratings[key] = value;
  }
  return result;
}

export function areaDiscoveryStats(buildings: readonly DiscoveryEvidence[]): AreaDiscoveryStats {
  function measure<K extends DiscoveryCategory | DiscoverySubrating>(
    key: K, select: (building: DiscoveryEvidence) => ScoreObservation | undefined,
  ) {
    const result: AreaMeasure = { eligible: 0, observed: 0, scoreSum: 0, coverageSum: 0, confidenceSum: 0, checkedAt: '', sources: [] };
    const sources = new Set<string>();
    for (const building of buildings) {
      if (building.inapplicable?.includes(key)) continue;
      result.eligible++;
      const value = select(building);
      if (!validObservation(value)) continue;
      result.observed++;
      result.scoreSum += value.score;
      result.coverageSum += value.coverage;
      result.confidenceSum += value.confidence;
      if (value.checkedAt && (!result.checkedAt || value.checkedAt < result.checkedAt)) result.checkedAt = value.checkedAt;
      for (const source of value.sources) sources.add(source);
    }
    result.sources = [...sources].sort();
    return result;
  }
  const stats: AreaDiscoveryStats = { eligible: buildings.length, categories: {}, subratings: {} };
  for (const key of DISCOVERY_CATEGORIES) {
    const value = measure(key, building => building.categories[key]);
    if (value.observed || value.eligible !== stats.eligible) stats.categories[key] = value;
  }
  for (const key of subratings) {
    const value = measure(key, building => building.subratings?.[key]);
    if (value.observed || value.eligible !== stats.eligible) stats.subratings[key] = value;
  }
  return stats;
}

export function areaDiscoveryEvidence(stats: AreaDiscoveryStats): DiscoveryEvidence {
  function toObservation(value?: AreaMeasure): ScoreObservation | null {
    if (!value?.observed || !value.eligible) return null;
    const result = {
      score: Math.min(100, value.scoreSum / value.observed),
      coverage: clamp(value.coverageSum / value.eligible),
      confidence: clamp(value.confidenceSum / value.eligible),
      checkedAt: value.checkedAt,
      sources: value.sources,
    };
    return validObservation(result) ? result : null;
  }
  const evidence: DiscoveryEvidence = {categories: {}, subratings: {}, warnings: [], criticalStatus: 'unknown'};
  for (const key of DISCOVERY_CATEGORIES) {
    const value = toObservation(stats.categories[key]);
    if (value) evidence.categories[key] = value;
  }
  for (const key of subratings) {
    const value = toObservation(stats.subratings[key]);
    if (value) evidence.subratings![key] = value;
  }
  return evidence;
}
