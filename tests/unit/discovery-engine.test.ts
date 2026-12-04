import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity, Report } from '@/lib/domain';
import { areasFor, explorationOrder } from '@/lib/discovery/geography';
import { encodeCursor, decodeCursor } from '@/lib/discovery/cursor';
import { DEFAULT_PREFERENCES } from '../../shared/discovery';
import type { DiscoveryCandidate, DiscoveryEvent, DiscoveryInput } from '@/lib/discovery/model';

const { lotsIn, getReport } = vi.hoisted(() => ({ lotsIn: vi.fn(), getReport: vi.fn() }));
vi.mock('@/lib/db', () => ({ admin: () => null }));
vi.mock('@/lib/reports', () => ({ getIdentity: async () => null, remember: async (identity: Identity) => identity, getReport }));
vi.mock('@/lib/discovery/transit', () => ({ getTransit: async () => undefined, withTransit: (evidence: unknown) => evidence }));
vi.mock('@/lib/discovery/source', () => ({
  lotsIn, lotByBbl: async () => null,
  tractNeighborhoods: async () => new Map([['1000900', { id: 'MN0101', label: 'Financial District', borough: 'Manhattan' }]]),
}));
import { discover, viewport } from '@/lib/discovery/engine';

const input: DiscoveryInput = {
  requestId: '81610954-9543-41b9-9a12-00ed2be56968', scope: {}, mode: 'quick', preferences: DEFAULT_PREFERENCES,
  minRating: 0, minConfidence: 0, sample: false,
};
function lot(index: number, borough = 'Manhattan', lat = 40.707) {
  const identity: Identity = {
    id: 'nyc-' + index.toString(16).padStart(24, '0'), address: index + ' Fixture Street', borough, lat, lng: -74.01,
    bbl: String(1000000000 + index), confidence: 'tax_lot', lotUnits: 10,
  };
  return { identity, tract: '1000900' };
}
function candidates(): DiscoveryCandidate[] {
  return [lot(1), lot(2), lot(3, 'Brooklyn', 40.68)].map(({identity}) => ({
    id: identity.id, bbl: identity.bbl!, address: identity.address, borough: identity.borough,
    lat: identity.lat, lng: identity.lng, evidence: { categories: {}, warnings: [] }, availability: 'unknown',
  }));
}
const report = (): Report => ({
  identity: lot(1).identity, records: [], coverage: [], scores: [], checkedAt: '2026-12-03T00:00:00.000Z', demo: false,
});

describe('budgeted geographical discovery', () => {
  beforeEach(() => { lotsIn.mockReset(); getReport.mockReset(); });
  afterEach(() => vi.unstubAllEnvs());

  it('round robins boroughs and turns adjacent markers into an H3 area with eligible counts', () => {
    expect(new Set(explorationOrder(candidates(), DEFAULT_PREFERENCES).slice(0, 2).map(item => item.borough)).size).toBe(2);
    const areas = areasFor(candidates(), 15);
    expect(areas).toHaveLength(2);
    expect(areas[0]).toMatchObject({level: 'fine', stats: {eligible: 2}});
    expect(areas[0].polygon?.length).toBeGreaterThanOrEqual(6);
  });

  it('streams samples without spending a source budget and returns only in-bounds map locations', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    const events: DiscoveryEvent[] = [];
    const charge = vi.fn();
    const signal = new AbortController().signal;
    await discover({...input, sample: true}, signal, charge, event => events.push(event));
    expect(events.filter(event => event.type === 'candidate')).toHaveLength(3);
    expect(events.at(-1)).toMatchObject({type: 'done', requests: 0, exact: false});
    const result = await viewport([-74.0, 40.73, -73.98, 40.74], 15, true, signal, charge);
    expect(result.candidates).toHaveLength(3);
    expect(result.areas.every(area => area.level === 'fine')).toBe(true);
    expect(charge).not.toHaveBeenCalled();
  });

  it('limits one search to selected boroughs and streams observed areas during evaluation', async () => {
    const lots = [lot(131, 'Manhattan'), lot(132, 'Brooklyn'), lot(133, 'Queens')];
    lotsIn.mockImplementation(async (_bounds, _limit, _signal, _charge, borough) =>
      lots.filter(item => ({MN: 'Manhattan', BK: 'Brooklyn', QN: 'Queens'} as Record<string, string>)[borough] === item.identity.borough));
    getReport.mockImplementation(async id => ({...report(), identity: lots.find(item => item.identity.id === id)!.identity}));
    const events: DiscoveryEvent[] = [];
    await discover({...input, scope: {boroughs: ['Manhattan', 'Queens']}}, new AbortController().signal, vi.fn(), event => events.push(event));
    const found = events.flatMap(event => event.type === 'candidate' ? [event.candidate.borough] : []);
    expect(new Set(found)).toEqual(new Set(['Manhattan', 'Queens']));
    const activeArea = events.findIndex(event => event.type === 'area' && event.area.status === 'investigating');
    const finishedArea = events.findIndex(event => event.type === 'area' && event.area.status === 'evaluated');
    expect(activeArea).toBeGreaterThanOrEqual(0);
    expect(activeArea).toBeLessThan(events.findIndex(event => event.type === 'candidate'));
    expect(finishedArea).toBeGreaterThan(activeArea);
    expect(finishedArea).toBeLessThan(events.findIndex(event => event.type === 'done'));
  });

  it('bounds a quick scan, resumes without repeating emitted identities, and reuses compact observations', async () => {
    const lots = Array.from({length: 13}, (_, index) => lot(index + 20));
    lotsIn.mockImplementation(async (_bounds, _limit, _signal, _charge, borough) => borough === 'MN' ? lots : []);
    getReport.mockImplementation(async id => ({...report(), identity: lots.find(row => row.identity.id === id)!.identity}));
    const first: DiscoveryEvent[] = [];
    const second: DiscoveryEvent[] = [];
    const charge = vi.fn();
    const signal = new AbortController().signal;
    await discover(input, signal, charge, event => first.push(event));
    const progress = first.at(-1);
    expect(progress).toMatchObject({type: 'done', visited: 10, requests: 10, exact: false, cursor: expect.any(String)});
    if (progress?.type !== 'done' || !progress.cursor) throw new Error('Missing cursor');
    await discover({...input, cursor: progress.cursor}, signal, charge, event => second.push(event));
    expect(second.at(-1)).toMatchObject({type: 'done', visited: 13, requests: 3, exact: false});
    const all = [...first, ...second].flatMap(event => event.type === 'candidate' ? [event.candidate.id] : []);
    expect(new Set(all).size).toBe(13);
    expect(getReport).toHaveBeenCalledTimes(13);
    const repeated: DiscoveryEvent[] = [];
    await discover(input, signal, charge, event => repeated.push(event));
    expect(repeated.at(-1)).toMatchObject({type: 'done', visited: 10, requests: 0});
    expect(getReport).toHaveBeenCalledTimes(13);
  });

  it('rejects a tampered or cross-scope resume cursor', () => {
    const id = lot(10).identity.id;
    const cursor = encodeCursor('same scope', [id]);
    expect(decodeCursor(cursor, 'same scope')).toEqual([id]);
    expect(decodeCursor(cursor, 'different scope')).toBeNull();
    expect(decodeCursor(cursor + 'a', 'same scope')).toBeNull();
  });

  it('aborts sample iteration without publishing a terminal result', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    const abort = new AbortController();
    const publish = vi.fn(() => abort.abort());
    await expect(discover({...input, sample: true}, abort.signal, vi.fn(), publish)).rejects.toThrow();
    expect(publish).toHaveBeenCalledTimes(1);
  });
});
