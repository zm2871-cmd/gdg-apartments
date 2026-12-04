import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {Report} from '../../src/lib/domain';
import {defaultWeights} from '../../src/lib/domain';
import {compare} from '../../src/lib/scoring';
import {sourceNames} from '../../src/lib/nyc/client';
const {generate} = vi.hoisted(() => ({generate: vi.fn()}));
vi.mock('@google/genai', () => ({GoogleGenAI: class {models = {generateContent: generate};}}));
const now = new Date('2026-11-19T12:00:00Z');
const weights = {...defaultWeights, pests: 0, maintenance: 0, bedbugs: 0, noise: 0};
function report(id: string, count: number): Report {
  return {identity: {id, address: `${id} Test Street`, borough: 'Manhattan', confidence: 'building', lat: 40.7, lng: -74, lotUnits: 100, lotBuildings: 1, bbl: '1012345678', bin: '9876543', hpd: '7654321'}, records: Array.from({length: count}, (_, i) => ({id: `secret-evidence-${id}-${i}`, externalId: `secret-external-${i}`, source: sourceNames.violations, category: 'heat', kind: 'violation', scope: 'building', date: '2026-11-01', status: 'Open', severity: 3, description: 'Heat violation', url: 'https://example.com', positive: true})), coverage: [sourceNames.violations, sourceNames.requests, sourceNames.rodents, sourceNames.bedbugs, sourceNames.noise].map(source => ({source, status: 'ok', count: source === sourceNames.violations ? count : 0, checkedAt: now.toISOString()})), scores: [], demo: false, checkedAt: now.toISOString()};
}
function input() {
  const reports = [report('worse', 5), report('better', 1)];
  return {reports, comparison: compare(reports, weights, now), weights};
}
const answer = () => ({summary: 'Comparable heat records favor the building with less weighted burden.', buildings: [{id: 'better', fit: 'great', reasons: ['Less weighted heat burden.']}, {id: 'worse', fit: 'poor', reasons: ['More weighted heat burden.']}], watchOuts: [], dataGaps: []});
const response = () => ({text: JSON.stringify(answer())});
let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {vi.resetModules(); vi.clearAllMocks(); vi.stubEnv('GEMINI_API_KEY', 'mock-only'); errors = vi.spyOn(console, 'error').mockImplementation(() => {});});
afterEach(() => {vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers();});

it('uses fallback without a key and never reserves quota or calls Gemini', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  const beforeGenerate = vi.fn();
  const result = await explainShortlist({...input(), beforeGenerate});
  expect(result.advice.mode).toBe('fallback'); expect(beforeGenerate).not.toHaveBeenCalled(); expect(generate).not.toHaveBeenCalled();
});
it('sends sanitized context and shared rules as structured generation, then reuses the cached answer', async () => {
  const {explainShortlist, SHORTLIST_MODEL} = await import('../../src/lib/shortlist-advice');
  generate.mockResolvedValue(response()); const beforeGenerate = vi.fn(async () => {});
  const request = {...input(), situation: '  light sleeper  ', beforeGenerate};
  const result = await explainShortlist(request);
  expect(result).toMatchObject({cached: false, shared: false, advice: {mode: 'ai', rankedIds: ['better', 'worse'], status: 'ranked'}});
  const call = generate.mock.calls[0][0];
  expect(call).toMatchObject({model: SHORTLIST_MODEL, config: {httpOptions: {timeout: 20000}, responseMimeType: 'application/json'}});
  expect(call.config.responseJsonSchema).toHaveProperty('properties');
  expect(call.config.responseJsonSchema).not.toHaveProperty('$schema');
  expect(call.config.systemInstruction).toContain('Fair housing'); expect(call.config.systemInstruction).toContain('no overall pick');
  expect(call.config.systemInstruction).not.toContain('light sleeper');
  expect(JSON.parse(call.contents).situation).toBe('light sleeper');
  for (const forbidden of ['1012345678', '9876543', '7654321', 'secret-evidence', 'secret-external']) expect(call.contents).not.toContain(forbidden);
  const cached = await explainShortlist({...request, situation: 'light sleeper'});
  expect(cached.cached).toBe(true); expect(generate).toHaveBeenCalledTimes(1); expect(beforeGenerate).toHaveBeenCalledTimes(1);
  expect(errors).not.toHaveBeenCalled();
});
it.each([429, 503])('waits one second and retries %s once using one quota reservation', async status => {
  vi.useFakeTimers(); const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  generate.mockRejectedValueOnce({status}).mockResolvedValueOnce(response()); const beforeGenerate = vi.fn(async () => {});
  const task = explainShortlist({...input(), beforeGenerate});
  await vi.advanceTimersByTimeAsync(999); expect(generate).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1); expect((await task).advice.mode).toBe('ai');
  expect(generate).toHaveBeenCalledTimes(2); expect(beforeGenerate).toHaveBeenCalledTimes(1);
  expect(errors).toHaveBeenCalledWith({attempt: 1, status});
});
it('does not retry a permanent error and logs only attempt/status', async () => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  generate.mockRejectedValue({status: 400, message: 'private note and provider payload'});
  expect((await explainShortlist({...input(), situation: 'private note'})).advice.mode).toBe('fallback');
  expect(generate).toHaveBeenCalledTimes(1);
  expect(errors.mock.calls).toEqual([[{attempt: 1, status: 400}]]);
});
it.each(['json', 'schema', 'ranking', 'tie'] as const)('retries invalid %s output once then falls back', async kind => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice'); const request = input(); const bad = answer();
  if (kind === 'schema') bad.summary = 'short';
  if (kind === 'ranking') {bad.buildings[0].fit = 'poor'; bad.buildings[1].fit = 'great';}
  if (kind === 'tie') {
    request.reports = [report('better', 1), report('worse', 1)]; request.comparison = compare(request.reports, weights, now);
  }
  generate.mockResolvedValue({text: kind === 'json' ? 'private invalid payload' : JSON.stringify(bad)});
  const result = await explainShortlist(request);
  expect(result.advice.mode).toBe('fallback'); expect(result.advice.status).toBe(request.comparison.details?.status);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(errors.mock.calls).toEqual([[{attempt: 1, status: 'invalid_output'}], [{attempt: 2, status: 'invalid_output'}]]);
});
it('accepts a corrected second output after validation failure', async () => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  generate.mockResolvedValueOnce({text: 'bad JSON'}).mockResolvedValueOnce(response());
  expect((await explainShortlist(input())).advice.mode).toBe('ai'); expect(generate).toHaveBeenCalledTimes(2);
});
it('deduplicates concurrent requests before quota starts and isolates cached output from mutation', async () => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  let release!: () => void; const gate = new Promise<void>(resolve => {release = resolve;});
  const beforeGenerate = vi.fn(async () => gate); const secondQuota = vi.fn(async () => {});
  generate.mockResolvedValue(response());
  const first = explainShortlist({...input(), beforeGenerate});
  const second = explainShortlist({...input(), beforeGenerate: secondQuota});
  await Promise.resolve(); expect(generate).not.toHaveBeenCalled(); release();
  const [a, b] = await Promise.all([first, second]);
  expect(a.shared).toBe(false); expect(b.shared).toBe(true); expect(beforeGenerate).toHaveBeenCalledTimes(1); expect(secondQuota).not.toHaveBeenCalled();
  expect(generate).toHaveBeenCalledTimes(1);
  a.advice.buildings[0].fit = 'poor';
  expect((await explainShortlist(input())).advice.buildings[0].fit).toBe('great');
});
it('propagates quota rejection without generating, caching, or poisoning future requests', async () => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  const denied = new Error('RATE_LIMIT');
  await expect(explainShortlist({...input(), beforeGenerate: async () => {throw denied;}})).rejects.toBe(denied);
  expect(generate).not.toHaveBeenCalled(); expect(errors).not.toHaveBeenCalled();
  generate.mockResolvedValue(response());
  expect((await explainShortlist(input())).cached).toBe(false); expect(generate).toHaveBeenCalledTimes(1);
});
it('reuses timestamp-only refreshes, but invalidates changed evidence, weights, situation, or scoring', async () => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice'); generate.mockResolvedValue(response());
  const original = input(); await explainShortlist(original);
  const refreshed = structuredClone(original); refreshed.reports.forEach(report => {report.checkedAt = '2026-11-20T12:00:00Z'; report.coverage.forEach(source => {source.checkedAt = report.checkedAt;});});
  expect(await explainShortlist(refreshed)).toMatchObject({cached: true, advice: {checkedAt: '2026-11-20T12:00:00Z'}});
  const changed = structuredClone(original); changed.reports[0].records[0].status = 'Closed';
  expect((await explainShortlist(changed)).cached).toBe(false);
  expect((await explainShortlist({...original, weights: {...weights, heat: 5}})).cached).toBe(false);
  expect((await explainShortlist({...original, situation: 'Work from home'})).cached).toBe(false);
  const scored = structuredClone(original); scored.comparison.details!.reason += ' Updated scoring.';
  expect((await explainShortlist(scored)).cached).toBe(false);
  expect(generate).toHaveBeenCalledTimes(5);
});
it('expires AI answers at 24 hours and fallbacks at 60 seconds', async () => {
  vi.useFakeTimers(); const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  generate.mockResolvedValue(response()); await explainShortlist(input());
  vi.advanceTimersByTime(86400000 - 1); expect((await explainShortlist(input())).cached).toBe(true);
  vi.advanceTimersByTime(1); expect((await explainShortlist(input())).cached).toBe(false);
  const other = {...input(), situation: 'different context'}; generate.mockRejectedValue({status: 400});
  await explainShortlist(other); vi.advanceTimersByTime(59999); expect((await explainShortlist(other)).cached).toBe(true);
  vi.advanceTimersByTime(1); expect((await explainShortlist(other)).cached).toBe(false);
});
it('does not cache answers that echo the raw situation note', async () => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  const output = answer(); output.summary = 'The note says private situation sentinel. Review heat records.';
  generate.mockResolvedValue({text: JSON.stringify(output)});
  await explainShortlist({...input(), situation: 'private situation sentinel'});
  expect((await explainShortlist({...input(), situation: 'private situation sentinel'})).cached).toBe(false);
  expect(generate).toHaveBeenCalledTimes(2); expect(errors).not.toHaveBeenCalled();
});
it('keeps at most 500 cached entries', async () => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice'); generate.mockResolvedValue(response());
  for (let i = 0; i <= 500; i++) await explainShortlist({...input(), situation: `context ${i}`});
  expect((await explainShortlist({...input(), situation: 'context 500'})).cached).toBe(true);
  expect((await explainShortlist({...input(), situation: 'context 0'})).cached).toBe(false);
  expect(generate).toHaveBeenCalledTimes(502);
});

it.each(['tied', 'insufficient_evidence'] as const)('generates a valid equal-fit explanation for %s without naming a server winner', async status => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  const request = input();
  request.reports = [report('better', status === 'tied' ? 1 : 0), report('worse', status === 'tied' ? 1 : 0)];
  request.comparison = compare(request.reports, weights, now);
  const output = answer(); output.summary = 'There is no overall pick from the available comparable records.';
  output.buildings.forEach(building => {building.fit = 'ok';});
  generate.mockResolvedValue({text: JSON.stringify(output)});
  const result = await explainShortlist(request);
  expect(result.advice).toMatchObject({mode: 'ai', status, rankedIds: ['better', 'worse']});
  expect(result.advice.buildings.every(building => building.fit === 'ok')).toBe(true);
  expect(request.comparison.recommendedBuildingId).toBeNull();
});
it('does not retain echoed notes containing JSON escape characters', async () => {
  const {explainShortlist} = await import('../../src/lib/shortlist-advice');
  const situation = 'private "note"\nsecond line';
  const output = answer(); output.buildings[0].reasons = [situation];
  generate.mockResolvedValue({text: JSON.stringify(output)});
  await explainShortlist({...input(), situation});
  expect((await explainShortlist({...input(), situation})).cached).toBe(false);
  expect(generate).toHaveBeenCalledTimes(2);
});
