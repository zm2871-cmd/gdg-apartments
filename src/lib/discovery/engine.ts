import 'server-only';
import { createHash } from 'node:crypto';
import {
  DISCOVERY_VERSION, compareDiscoveryCandidates, inapplicableDiscoveryCategories, meetsDiscoveryFilters, rateDiscoveryCandidate, type DiscoveryEvidence,
} from '../../../shared/discovery';
import { admin } from '../db';
import { demoIdentities } from '../demo';
import { type Identity } from '../domain';
import { geocode } from '../nyc/geocode';
import { getIdentity, getReport, remember } from '../reports';
import {
  boroughCodes, cityBounds, compactScore, containsPoint, enclosingBounds, inBounds, intersectBounds,
  type Bounds, type BoroughCode, type DiscoveryCandidate, type DiscoveryEvent, type DiscoveryInput, type Neighborhood,
} from './model';
import { areasFor, explorationOrder, geographicWindows } from './geography';
import { ExpiringCache, SharedOperations } from './operations';
import { lotByBbl, lotsIn, tractNeighborhoods, type Charge, type Lot } from './source';
import { decodeCursor, encodeCursor } from './cursor';
import { cachedTransit, getTransit, withTransit } from './transit';
import { observedReportEvidence, rememberComparable, withComparables } from './ratings';

const empty: DiscoveryEvidence = { categories: {}, subratings: {}, warnings: [], criticalStatus: 'unknown' };
const ttl = 15 * 60_000;
const snapshots = new ExpiringCache<DiscoveryEvidence>(750, ttl);
const inspections = new SharedOperations<DiscoveryCandidate>();
const boroughKeys = Object.keys(boroughCodes) as BoroughCode[];

function fromIdentity(identity: Identity, neighborhood?: string, evidence?: DiscoveryEvidence): DiscoveryCandidate {
  return {
    id: identity.id, address: identity.address, borough: identity.borough, neighborhood,
    lng: identity.lng, lat: identity.lat, bbl: identity.bbl ?? '', bin: identity.bin,
    reportId: evidence ? identity.id : undefined,
    evidence: evidence ?? { ...empty, inapplicable: inapplicableDiscoveryCategories(identity) }, availability: 'unknown',
  };
}

function sampleCandidates(bounds: Bounds) {
  if (process.env.DEMO_MODE === 'false') return [];
  const stamp = '2026-01-01T00:00:00.000Z';
  return demoIdentities.filter(identity => inBounds(bounds, identity.lng, identity.lat)).map((identity, index) => {
    const observation = (score: number) => ({ score, checkedAt: stamp, sources: ['Synthetic fixture'], confidence: .95, coverage: 1 });
    return fromIdentity(identity, 'Synthetic neighborhood', {
      categories: { maintenance: observation(89 - index * 4), health: observation(76 + index * 6),
        safety: observation(93 - index * 8), noise: observation(70 + index * 5),
        transportation: observation(84 - index * 7), convenience: observation(87 + index * 4) },
      warnings: [], criticalStatus: 'unknown',
    });
  });
}

async function cachedScores(ids: string[], signal: AbortSignal) {
  const result = new Map<string, DiscoveryEvidence>();
  const missing = ids.filter(id => {
    const evidence = snapshots.get(id);
    if (evidence) result.set(id, evidence);
    return !evidence;
  });
  const db = admin();
  if (!db || !missing.length) return result;
  for (let index = 0; index < missing.length; index += 75) {
    const { data } = await db.from('building_discovery_scores').select('building_id,snapshot')
      .eq('scoring_version', DISCOVERY_VERSION).gt('expires_at', new Date().toISOString())
      .in('building_id', missing.slice(index, index + 75))
      .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(3000)]));
    signal.throwIfAborted();
    for (const row of data ?? []) {
      const parsed = compactScore.safeParse(row.snapshot);
      if (parsed.success) result.set(row.building_id, parsed.data);
    }
  }
  return result;
}

async function inspect(lot: Lot, signal: AbortSignal, charge: Charge) {
  return inspections.run(lot.identity.id, async operationSignal => {
    const previous = snapshots.get(lot.identity.id);
    if (previous) return fromIdentity(lot.identity, lot.neighborhood?.label, previous);
    await charge(42);
    operationSignal.throwIfAborted();
    const identity = await getIdentity(lot.identity.id) ?? await remember(lot.identity);
    const full = await getReport(identity.id, false, operationSignal);
    operationSignal.throwIfAborted();
    if (!full) return { ...fromIdentity(identity, lot.neighborhood?.label), reportId: identity.id };
    const evidence = observedReportEvidence(full);
    snapshots.set(identity.id, evidence);
    const db = admin();
    if (db) {
      await db.from('building_discovery_scores').upsert({
        building_id: identity.id, scoring_version: DISCOVERY_VERSION, snapshot: evidence,
        expires_at: new Date(Date.now() + ttl).toISOString(),
      }).abortSignal(AbortSignal.any([operationSignal, AbortSignal.timeout(3000)]));
    }
    return fromIdentity(full.identity, lot.neighborhood?.label, evidence);
  }, signal);
}

function distinctLots(lots: Lot[]) {
  return [...new Map(lots.map(lot => [lot.identity.bbl, lot])).values()];
}

function optionalFailure<T>(error: unknown, signal: AbortSignal, fallback: T) {
  signal.throwIfAborted();
  if (error instanceof Error && 'status' in error) throw error;
  return fallback;
}

async function loadSearchScope(scope: DiscoveryInput['scope'], signal: AbortSignal, charge: Charge) {
  let bounds = intersectBounds(scope.bounds ?? cityBounds, cityBounds);
  if (bounds && scope.polygon) bounds = intersectBounds(bounds, enclosingBounds(scope.polygon));
  if (bounds && scope.address) {
    await charge(3);
    const [match] = await geocode(scope.address, true, signal);
    if (!match) return null;
    const radius: Bounds = [match.lng - .018, match.lat - .014, match.lng + .018, match.lat + .014];
    bounds = intersectBounds(bounds, radius);
  }
  return bounds;
}

async function collectLots(input: DiscoveryInput, bounds: Bounds, signal: AbortSignal, charge: Charge) {
  const names = await tractNeighborhoods(signal, charge).catch(error => {
    if (input.scope.neighborhood) throw error;
    return optionalFailure(error, signal, new Map<string, Neighborhood>());
  });
  const target = input.scope.neighborhood?.toLowerCase();
  const tracts = target ? Array.from(names).filter(([, neighborhood]) =>
    [neighborhood.id.toLowerCase(), neighborhood.label.toLowerCase()].includes(target),
  ).map(([tract]) => tract) : undefined;
  if (target && !tracts?.length) return [];
  const selected = boroughKeys.filter(key => (!input.scope.borough || boroughCodes[key] === input.scope.borough) &&
    (!input.scope.boroughs || input.scope.boroughs.includes(boroughCodes[key])));
  const comprehensive = input.mode === 'comprehensive';
  const windows = geographicWindows(bounds, comprehensive);
  const lots: Lot[] = [];
  // Query one geographic window at a time. Limit parallel borough work to five requests.
  for (const window of windows) {
    signal.throwIfAborted();
    const portion = await Promise.all(selected.map(borough => lotsIn(window, comprehensive ? 12 : 25, signal, charge, borough, tracts)));
    lots.push(...portion.flat());
  }
  return distinctLots(lots).filter(({ identity }) => !input.scope.polygon ||
    containsPoint(input.scope.polygon, identity.lng, identity.lat),
  ).map(lot => ({ ...lot, neighborhood: names.get(lot.tract) }));
}

export async function listNeighborhoods(signal: AbortSignal, charge: Charge) {
  const names = await tractNeighborhoods(signal, charge);
  return [...new Map(Array.from(names.values(), area => [area.id, area])).values()]
    .sort((a, b) => a.borough.localeCompare(b.borough) || a.label.localeCompare(b.label));
}

export async function discover(input: DiscoveryInput, signal: AbortSignal, charge: Charge, publish: (event: DiscoveryEvent) => void) {
  type RankedCandidate = ReturnType<typeof rateDiscoveryCandidate<DiscoveryCandidate>>;
  const matches = (row: RankedCandidate) => meetsDiscoveryFilters(row, input.minRating, input.minConfidence);
  if (input.sample) {
    const candidates = sampleCandidates(input.scope.bounds ?? cityBounds).filter(candidate =>
      (!input.scope.borough || input.scope.borough === candidate.borough) &&
      (!input.scope.boroughs || input.scope.boroughs.includes(candidate.borough as (typeof boroughCodes)[BoroughCode])) &&
      (!input.scope.polygon || containsPoint(input.scope.polygon, candidate.lng, candidate.lat)),
    );
    for (const candidate of candidates) {
      signal.throwIfAborted();
      publish({ type: 'candidate', candidate });
    }
    for (const area of areasFor(candidates, 11)) publish({ type: 'area', area });
    publish({ type: 'done', visited: candidates.length, requests: 0, eligible: candidates.map(candidate => rateDiscoveryCandidate(candidate, input.preferences)).filter(matches).length, exact: false, reason: 'End of synthetic fixtures' });
    return;
  }

  const cursorScope = createHash('sha256').update(JSON.stringify({scope: input.scope, mode: input.mode})).digest('hex');
  const seen = input.cursor ? decodeCursor(input.cursor, cursorScope) : [];
  if (seen === null) {
    publish({ type: 'done', visited: 0, requests: 0, eligible: 0, exact: false, reason: 'This continuation expired. Start a new search.' });
    return;
  }
  const visited = new Set(seen);
  const deadline = AbortSignal.timeout(input.mode === 'comprehensive' ? 55_000 : 25_000);
  const internal = new AbortController();
  const active = AbortSignal.any([signal, deadline, internal.signal]);
  const candidates: DiscoveryCandidate[] = [];
  const delivered = new Map<string, RankedCandidate>();
  let requests = 0;
  let eligible = 0;
  function deliver(candidate: DiscoveryCandidate) {
    const before = delivered.get(candidate.id);
    const next = rateDiscoveryCandidate(candidate, input.preferences);
    eligible += Number(matches(next)) - Number(!!before && matches(before));
    delivered.set(candidate.id, next);
    publish({ type: 'candidate', candidate });
  }
  let queueSize = 0;
  let canResume = false;
  let limitedBySourceBudget = false;
  const chargeRequest: Charge = async cost => {
    await charge(cost);
    requests++;
  };
  try {
    const bounds = await loadSearchScope(input.scope, active, chargeRequest);
    if (!bounds) {
      publish({ type: 'done', visited: visited.size, requests, eligible, exact: false, reason: 'No matching NYC search area' });
      return;
    }
    const lots = await collectLots(input, bounds, active, chargeRequest);
    const [cached, transit] = await Promise.all([
      cachedScores(lots.map(lot => lot.identity.id), active),
      getTransit(active, chargeRequest).catch(error => optionalFailure(error, active, undefined)),
    ]);
    const byId = new Map(lots.map(lot => [lot.identity.id, lot]));
    const planned = lots.map(lot => {
      const candidate = fromIdentity(lot.identity, lot.neighborhood?.label, cached.get(lot.identity.id));
      return { ...candidate, evidence: withTransit(candidate.evidence, candidate, transit) };
    });
    for (const candidate of planned) {
      if (candidate.reportId) rememberComparable(candidate, candidate.evidence);
    }
    const queue = explorationOrder(planned.filter(candidate => !visited.has(candidate.id)), input.preferences);
    queueSize = queue.length;
    const checkedCount = Math.min(queueSize, input.mode === 'comprehensive' ? 20 : 10);
    for (const area of areasFor(queue.slice(0, checkedCount), 11)) {
      publish({ type: 'area', area: { ...area, status: 'investigating' } });
    }
    for (const candidate of queue) {
      const result = { ...candidate, evidence: withComparables(candidate, candidate.evidence) };
      deliver(result);
    }
    for (let offset = 0; offset < checkedCount; offset += 3) {
      active.throwIfAborted();
      const batch = queue.slice(offset, Math.min(offset + 3, checkedCount));
      await Promise.all(batch.map(async candidate => {
        let result = candidate;
        if (!candidate.reportId) {
          const lot = byId.get(candidate.id)!;
          const fresh = await inspect(lot, active, chargeRequest)
            .catch(error => optionalFailure(error, active, candidate));
          result = { ...fresh, evidence: withTransit(fresh.evidence, fresh, transit) };
        }
        active.throwIfAborted();
        if (result.reportId) rememberComparable(result, result.evidence);
        result = { ...result, evidence: withComparables(result, result.evidence) };
        visited.add(result.id);
        candidates.push(result);
        deliver(result);
      }));
      publish({ type: 'progress', visited: visited.size, requests, eligible, exact: false });
      for (const area of areasFor(candidates, 11)) publish({ type: 'area', area: { ...area, status: 'evaluated' } });
    }
    canResume = checkedCount < queueSize;
    for (const { candidate } of delivered.values()) {
      const evidence = withComparables(candidate, candidate.evidence);
      if (evidence !== candidate.evidence) deliver({ ...candidate, evidence });
    }
    const ranked = [...delivered.values()].filter(matches).sort(compareDiscoveryCandidates);
    publish({ type: 'ranking', ids: ranked.slice(0, 10).map(row => row.candidate.id) });
  } catch (error) {
    signal.throwIfAborted();
    limitedBySourceBudget = error instanceof Error && 'status' in error && error.status === 429;
    if (!deadline.aborted && !limitedBySourceBudget) throw error;
    canResume = queueSize > candidates.length;
    for (const area of areasFor(candidates, 11)) publish({ type: 'area', area: { ...area, status: 'evaluated' } });
  } finally { internal.abort(); }
  publish({
    type: 'done', visited: visited.size, requests, eligible, exact: false,
    reason: deadline.aborted ? 'Search time budget reached' : canResume || limitedBySourceBudget ? 'Search request budget reached'
      : 'Candidate sample scanned',
    cursor: canResume && visited.size > seen.length && visited.size < 80 ? encodeCursor(cursorScope, [...visited]) : undefined,
  });
}

export async function viewport(bounds: Bounds, zoom: number, sample: boolean, signal: AbortSignal, charge: Charge) {
  const city = intersectBounds(bounds, cityBounds);
  if (!city) return { areas: [], candidates: [], limited: false };
  if (sample) {
    const candidates = sampleCandidates(city);
    return { areas: areasFor(candidates, zoom), candidates, limited: false };
  }
  const active = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  const [lots, names] = await Promise.all([
    zoom <= 11 ? Promise.all(boroughKeys.map(borough => lotsIn(city, 22, active, charge, borough))).then(parts => parts.flat())
      : lotsIn(city, 140, active, charge),
    tractNeighborhoods(active, charge).catch(error => optionalFailure(error, active, new Map<string, Neighborhood>())),
  ]);
  const unique = distinctLots(lots);
  const cached = await cachedScores(unique.map(lot => lot.identity.id), active);
  const transit = cachedTransit();
  const candidates = unique.map(lot => {
    const candidate = fromIdentity(lot.identity, names.get(lot.tract)?.label, cached.get(lot.identity.id));
    return { ...candidate, evidence: withTransit(candidate.evidence, candidate, transit) };
  });
  for (const candidate of candidates) {
    if (candidate.reportId) rememberComparable(candidate, candidate.evidence);
  }
  for (const candidate of candidates) candidate.evidence = withComparables(candidate, candidate.evidence);
  return { areas: areasFor(candidates, zoom), candidates, limited: zoom <= 11 || lots.length >= 140 };
}

export async function resolveLot(bbl: string, signal: AbortSignal, charge: Charge) {
  const lot = await lotByBbl(bbl, signal, charge);
  if (!lot) return null;
  signal.throwIfAborted();
  return (await getIdentity(lot.identity.id) ?? await remember(lot.identity)).id;
}
