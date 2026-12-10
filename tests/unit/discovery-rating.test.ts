import { describe, expect, it } from 'vitest';
import {
  DISCOVERY_CATEGORIES, confidenceLabel, assessDealbreakers, normalizeDiscoveryPreferences,
  rateDiscovery, reportDiscoveryEvidence, standardAndPersonalRatings,
  type DiscoveryCategory, type DiscoveryPreferences,
} from '../../shared/discovery';
import type { Coverage, Evidence, Report } from '../../src/lib/domain';
import { sourceNames } from '../../src/lib/nyc/client';

const snapshot = '2026-12-03T17:00:00.000Z';
const { violations, requests, noise, rodents, bedbugs } = sourceNames;
function report(records: Evidence[] = [], overrides: Partial<Report> = {}): Report {
  return {
    identity: { id: 'nyc-test', address: 'Example', borough: 'Queens', lat: 40.7, lng: -73.8,
      confidence: 'building', lotBuildings: 1, lotUnits: 20 },
    records, coverage: [violations, requests, noise, rodents, bedbugs].map(source => ({
      source, checkedAt: snapshot, status: 'ok', count: records.filter(r => r.source === source).length,
    })),
    scores: [], checkedAt: snapshot, demo: false, ...overrides,
  };
}
function violation(overrides: Partial<Evidence> = {}): Evidence {
  return { id: 'violations:1', externalId: '1', source: violations, scope: 'building', category: 'heat',
    kind: 'violation', date: snapshot, status: 'Open', severity: 6, description: 'Heat violation',
    positive: true, url: 'https://data.cityofnewyork.us/d/wvxf-dwi5', ...overrides };
}
function complaint(id: string, overrides: Partial<Evidence> = {}): Evidence {
  return violation({ id: 'requests:' + id, externalId: id, source: requests, kind: 'complaint',
    scope: 'tax_lot', severity: 1, analysisKey: 'HEAT:HOT WATER:100 MAIN ST', ...overrides });
}
function personal(category: DiscoveryCategory): DiscoveryPreferences {
  return { mode: 'personal', weights: Object.fromEntries(DISCOVERY_CATEGORIES.map(c => [c, Number(c === category)])) };
}
const avoidHazards = { mode: 'default', dealbreakers: { avoidCriticalHazards: true } } as const;

describe('discovery preferences', () => {
  it('validates category and subrating weights before normalizing', () => {
    for (const value of [-1, Infinity, NaN, 6]) {
      expect(() => normalizeDiscoveryPreferences({ mode: 'personal', weights: { noise: value } })).toThrow(RangeError);
    }
    const zero = Object.fromEntries(DISCOVERY_CATEGORIES.map(c => [c, 0]));
    expect(() => normalizeDiscoveryPreferences({ mode: 'advanced', weights: zero })).toThrow(RangeError);
    expect(() => normalizeDiscoveryPreferences({ mode: 'advanced', subweights: { repairs: 0, heat: 0 } })).toThrow(RangeError);
    expect(() => normalizeDiscoveryPreferences({ mode: 'advanced', weights: { typo: 1 } } as DiscoveryPreferences)).toThrow(RangeError);
    const weights = normalizeDiscoveryPreferences({ mode: 'advanced', weights: { safety: Number.MAX_VALUE } }).categoryWeights;
    expect(Object.values(weights).reduce((a, b) => a + b)).toBeCloseTo(1);
  });

  it('keeps the standard rating independent of personal priorities', () => {
    const evidence = reportDiscoveryEvidence(report([violation()]));
    const { standard, personal: tailored } = standardAndPersonalRatings(evidence, personal('safety'));
    expect(standard).toEqual(rateDiscovery(evidence));
    expect(standard.estimated).toBe(false);
    expect(standard.score).toBeGreaterThan(tailored.score);
    expect(tailored.score).toBe(evidence.categories.safety?.score);
    expect(tailored.grade).not.toBe('N/A');
  });
});

describe('discovery report evidence', () => {
  it('distinguishes a completed zero-violation query from unavailable data', () => {
    const good: Coverage = { source: violations, checkedAt: snapshot, status: 'ok', count: 0 };
    const scored = rateDiscovery(reportDiscoveryEvidence(report([], { coverage: [good] })), personal('safety'));
    expect(scored).toMatchObject({ score: 100, grade: 'A', confidence: 1, estimated: false });
    for (const status of ['error', 'unmatched', 'truncated', 'stale'] as const) {
      const result = rateDiscovery(reportDiscoveryEvidence(report([], { coverage: [{ ...good, status }] })), personal('safety'));
      expect(result).toMatchObject({ score: 75, grade: 'C', confidence: 0, estimated: true, estimateScope: 'baseline' });
    }
    for (const input of [report([], { coverage: [] }), report([violation()], { demo: true }), report([violation()], { checkedAt: 'invalid' })]) {
      expect(rateDiscovery(reportDiscoveryEvidence(input))).toMatchObject({ score: 75, grade: 'C', coverage: 0, estimated: true });
    }
  });

  it('keeps missing applicable weight in confidence and redistributes score weight', () => {
    const heat = { score: 30, coverage: .5, confidence: .5, checkedAt: snapshot, sources: [violations] };
    const evidence = { categories: {}, subratings: { heat }, warnings: [] };
    expect(rateDiscovery(evidence)).toMatchObject({ score: 30, grade: 'F', confidence: .05, estimated: false });
    expect(rateDiscovery({ ...evidence, inapplicable: ['repairs', 'health'] }).confidence).toBeCloseTo(.125);
    expect(rateDiscovery(evidence, { mode: 'advanced', subweights: { repairs: 0, heat: 3 } }).confidence).toBeCloseTo(.1);
  });

  it('uses the first weighted comparable scope before the neutral fallback', () => {
    const observation = { score: 61, confidence: .5, coverage: 1, checkedAt: snapshot, sources: [violations] };
    const estimated = rateDiscovery({ categories: {}, warnings: [], comparables: [
      { scope: 'local', categories: { noise: observation } },
      { scope: 'borough', categories: { safety: observation } },
    ] }, personal('safety'));
    expect(estimated).toMatchObject({ estimateScope: 'borough', score: 61, grade: 'D', confidence: 0, categories: {} });
  });

  it('classifies confidence at every published boundary', () => {
    expect([0, .01, .25, .5, .75, .9, 1].map(confidenceLabel))
      .toEqual(['Estimated only', 'Very low', 'Low', 'Moderate', 'High', 'Very high', 'Very high']);
  });

  it('rates a report using available incident categories', () => {
    const records = [
      violation(),
      violation({ id: 'violations:2', externalId: '2', category: 'maintenance', description: 'Damaged plumbing' }),
      complaint('3', { category: 'maintenance', description: 'UNSANITARY CONDITION' }),
      violation({ source: rodents, kind: 'inspection', category: 'pests', scope: 'tax_lot', severity: 1 }),
      complaint('4', { source: noise, category: 'noise', scope: 'nearby' }),
    ];
    const rating = rateDiscovery(reportDiscoveryEvidence(report(records)));
    expect(rating.coverage).toBeCloseTo(.675);
    expect(rating.partial).toBe(true);
    expect(rating.grade).not.toBe('N/A');
    expect(rating.categories.affordability).toBeUndefined();
  });

  it('uses severity, reliability, the one-year half-life and smoothed building exposure', () => {
    const heat = (row: Evidence, units: number) => reportDiscoveryEvidence(report([row], {
      identity: { ...report().identity, lotUnits: units },
    })).subratings?.heat?.score;
    const expected = (burden: number, units: number) => 100 * Math.exp(-0.8 * burden / (units + 5));
    expect(heat(violation(), 20)).toBeCloseTo(expected(6, 20));
    expect(heat(violation({ date: '2025-12-03T17:00:00Z' }), 20)).toBeCloseTo(expected(3, 20));
    expect(heat(violation({ date: '2026-07-15T11:30:00' }), 20))
      .toBe(heat(violation({ date: '2026-07-15T15:30:00Z' }), 20));
    expect(heat(complaint('1'), 80)).toBeCloseTo(expected(.25, 80));
  });

  it('groups complaints on the NYC day and deduplicates official IDs without changing the report', () => {
    const first = complaint('1', { date: '2026-12-01T23:15:00' });
    const latest = complaint('2', { date: '2026-12-02T04:55:00Z' });
    const nextDay = complaint('3', { date: '2026-12-02T05:05:00Z' });
    const otherAddress = complaint('4', { date: latest.date, analysisKey: 'HEAT:HOT WATER:200 MAIN ST' });
    const canonical = [latest, nextDay, otherAddress, violation()];
    const copies = [...canonical, first, { ...latest, analysisKey: 'Corrected descriptor' }, violation()];
    const expected = reportDiscoveryEvidence(report(canonical));
    const both = reportDiscoveryEvidence(report(copies));
    expect(both).toEqual(expected);
    expect(reportDiscoveryEvidence(report([...copies].reverse()))).toEqual(expected);
    expect(both.subratings!.heat!.score).toBeLessThan(reportDiscoveryEvidence(report([latest, violation()])).subratings!.heat!.score);
    expect(copies).toHaveLength(7);
  });

  it('discounts only an explicitly resolved violation and retains its historical burden', () => {
    const heat = (event: Evidence) => reportDiscoveryEvidence(report([event])).subratings!.heat!.score;
    for (const status of ['Close', 'CLOSED', 'Resolved']) {
      expect(heat(violation({ status }))).toBeCloseTo(100 * Math.exp(-.8 * 6 * .3 / 25));
    }
    expect(heat(violation({ status: 'Certification submitted' }))).toBe(heat(violation()));
    expect(heat(complaint('1', { status: 'Closed' }))).toBe(heat(complaint('1')));
  });

  it('attributes sanitation, pests and nearby noise to the appropriate observations', () => {
    const inspection = violation({ source: rodents, kind: 'inspection', category: 'pests', scope: 'tax_lot',
      severity: 1, positive: false, description: 'Inspection passed' });
    const sanitation = complaint('2', { category: 'maintenance', description: 'UNSANITARY CONDITION — sewage' });
    const nearby = complaint('3', { source: noise, category: 'noise', scope: 'nearby' });
    const evidence = reportDiscoveryEvidence(report([inspection, sanitation, nearby]));
    expect(evidence.subratings?.pests?.score).toBe(100);
    expect(evidence.subratings?.sanitation?.score).toBeLessThan(100);
    expect(evidence.subratings?.repairs?.score).toBe(100);
    expect(evidence.subratings?.nearbyNoise?.score).toBeCloseTo(100 * Math.exp(-.16 * .25 / 12));
    expect(rateDiscovery(evidence, personal('noise')).grade).toBe('A');
    expect(reportDiscoveryEvidence(report([{ ...nearby, scope: 'building' }])).categories.noise).toBeUndefined();
  });

  it('uses observed partial records and discounts stale or truncated coverage', () => {
    const earlier = '2026-06-06T17:00:00.000Z';
    const heat = (status: Coverage['status'], checkedAt: string, periodStart?: string) => reportDiscoveryEvidence(
      report([violation()], { coverage: [{ source: violations, checkedAt, periodStart, status, count: 1 }] }),
    ).subratings!.heat;
    const fresh = heat('ok', snapshot)!;
    expect(heat('error', snapshot)).toBeUndefined();
    expect(heat('unmatched', snapshot)).toBeUndefined();
    expect(heat('stale', earlier)).toMatchObject({ score: fresh.score, coverage: .5, confidence: .25 });
    expect(heat('truncated', snapshot)).toMatchObject({ score: fresh.score, coverage: .25, confidence: .25 });
    expect(heat('ok', snapshot, earlier)!.confidence).toBeLessThan(fresh.confidence);
    const conflicting = reportDiscoveryEvidence(report([violation(), violation({ status: 'Closed' })]));
    const uncontested = reportDiscoveryEvidence(report([violation()]));
    expect(conflicting.subratings?.hazards?.score).toEqual(uncontested.subratings?.hazards?.score);
    expect(conflicting.subratings?.hazards?.confidence).toBeLessThan(uncontested.subratings!.hazards!.confidence);
  });

  it('withholds building rates without a confirmed single-building denominator and keeps noise independent', () => {
    const nearby = complaint('9', { source: noise, category: 'noise', scope: 'nearby' });
    const baseline = report([violation(), nearby]);
    for (const patch of [{ lotUnits: undefined }, { lotUnits: 0 }, { lotUnits: Infinity }, { lotBuildings: 2 }]) {
      const evidence = reportDiscoveryEvidence({ ...baseline, identity: { ...baseline.identity, ...patch } });
      expect(evidence.subratings?.hazards).toBeUndefined();
      expect(evidence.categories.noise).toBeDefined();
      expect(evidence.warnings.map(w => w.id)).toEqual(['violations:1']);
    }
    const ambiguous = reportDiscoveryEvidence({ ...baseline, identity: { ...baseline.identity, confidence: 'ambiguous' } });
    expect(ambiguous.categories).toEqual({});
    expect(assessDealbreakers(ambiguous, avoidHazards)).toBe('unknown');
    const sharedLot = reportDiscoveryEvidence(report([violation({ scope: 'tax_lot' })], {
      identity: { ...baseline.identity, lotBuildings: 2 },
    }));
    expect(sharedLot.warnings).toEqual([]);
    expect(assessDealbreakers(sharedLot, avoidHazards)).toBe('unknown');
  });

  it('preserves unresolved class C warnings across preferences, including conflicting copies', () => {
    const open = violation({ status: 'Unknown' });
    const closed = violation({ status: 'Closed' });
    const evidence = reportDiscoveryEvidence(report([closed, open, open]));
    expect(evidence.warnings).toEqual([{ id: open.id, source: open.source, date: open.date, url: open.url, description: open.description }]);
    expect(rateDiscovery(evidence, personal('transportation')).warnings).toEqual(evidence.warnings);
    expect(assessDealbreakers(evidence, avoidHazards)).toBe('excluded');
    expect(assessDealbreakers(reportDiscoveryEvidence(report([closed])), avoidHazards)).toBe('eligible');
    expect(assessDealbreakers(reportDiscoveryEvidence(report([], { coverage: [] })), avoidHazards)).toBe('unknown');
    for (const row of [complaint('2', { severity: 6 }), violation({ severity: 3 }), violation({ scope: 'nearby' })]) {
      expect(reportDiscoveryEvidence(report([row])).warnings).toEqual([]);
    }
  });

  it('excludes invalid dates, future instants and future NYC floating times from scores and warnings', () => {
    for (const date of ['invalid', '2026-02-30', '2026-03-08T02:30:00', '2026-12-03T17:00:01Z', '2026-12-03T12:00:01']) {
      const evidence = reportDiscoveryEvidence(report([violation({ date })]));
      expect(evidence.subratings?.hazards).toBeUndefined();
      expect(evidence.subratings?.heat?.sources).not.toContain(violations);
      expect(evidence.warnings).toEqual([]);
    }
  });
});
