import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {Report} from '../../src/lib/domain';
import {sourceNames} from '../../src/lib/nyc/client';
const {generate, getReport, session, getUser, rpc} = vi.hoisted(() => ({generate: vi.fn(), getReport: vi.fn(), session: vi.fn(), getUser: vi.fn(), rpc: vi.fn()}));
vi.mock('@google/genai', () => ({GoogleGenAI: class {models = {generateContent: generate};}}));
vi.mock('../../src/lib/reports', () => ({getReport}));
vi.mock('../../src/lib/db', () => ({session}));
const ids = ['nyc-000000000000000000000001', 'nyc-000000000000000000000002'];
const recordedAt = new Date().toISOString();
const weights = {pests: 0, bedbugs: 0, maintenance: 0, noise: 0, heat: 5};
function report(id: string): Report {
  return {identity: {id, address: 'Test building', borough: 'Brooklyn', lat: 40.7, lng: -74, confidence: 'building', lotUnits: 100, lotBuildings: 1}, records: id === ids[0] ? [{id: 'heat-1', externalId: '1', source: sourceNames.violations, category: 'heat', kind: 'violation', scope: 'building', date: recordedAt, status: 'Open', severity: 3, description: 'Heat violation', url: 'https://example.com', positive: true}] : [], coverage: [sourceNames.violations, sourceNames.requests].map(source => ({source, status: 'ok', count: id === ids[0] ? 1 : 0, checkedAt: '2026-12-04T00:00:00Z'})), scores: [], checkedAt: '2026-12-04T00:00:00Z', demo: false};
}
const output = () => ({text: JSON.stringify({summary: 'Heat records favor the building with less weighted heat burden.', buildings: [{id: ids[1], fit: 'great', reasons: ['Less weighted heat burden.']}, {id: ids[0], fit: 'poor', reasons: ['More weighted heat burden.']}], watchOuts: [], dataGaps: []})});
function request(body: unknown = {ids, weights}, ip = 'test-visitor', origin?: string) {
  return new Request('http://localhost/api/ai/shortlist', {method: 'POST', headers: {'Content-Type': 'application/json', 'x-forwarded-for': ip, ...(origin ? {origin} : {})}, body: JSON.stringify(body)});
}
beforeEach(() => {vi.resetModules(); vi.clearAllMocks(); vi.stubEnv('GEMINI_API_KEY', 'mock-only'); getReport.mockImplementation(async id => report(id)); session.mockResolvedValue(null); getUser.mockResolvedValue({data: {user: {id: 'user-1'}}, error: null}); rpc.mockResolvedValue({data: true, error: null}); generate.mockResolvedValue(output());});
afterEach(() => {vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers();});
it('recomputes ranking from reports and returns the spec response without internal cache flags', async () => {
  const {POST, maxDuration} = await import('../../src/app/api/ai/shortlist/route');
  const response = await POST(request()); const body = await response.json();
  expect(response.status).toBe(200); expect(maxDuration).toBe(60);
  expect(body).toMatchObject({mode: 'ai', status: 'ranked', rankedIds: [ids[1], ids[0]], checkedAt: '2026-12-04T00:00:00Z'});
  expect(body).not.toHaveProperty('cached'); expect(body).not.toHaveProperty('shared');
  expect(JSON.parse(generate.mock.calls[0][0].contents).priorities.weights).toEqual(weights);
});
it.each([
  {ids: ['demo-1', 'demo-2']}, {ids: [ids[0], ids[0]]}, {ids: [ids[0]]},
  {ids, situation: 'x'.repeat(301)}, {ids, situation: '  '}, {ids, weights: {...weights, heat: 6}},
  {ids, weights: {...weights, extra: 1}}, {ids, ranking: [ids[0], ids[1]]},
])('rejects invalid or injected input %# before report loading', async input => {
  const {POST} = await import('../../src/app/api/ai/shortlist/route');
  expect((await POST(request(input))).status).toBe(400); expect(getReport).not.toHaveBeenCalled(); expect(generate).not.toHaveBeenCalled();
});
it('handles malformed JSON, missing reports, demo flags, upstream errors, and cross-origin requests', async () => {
  const {POST} = await import('../../src/app/api/ai/shortlist/route');
  expect((await POST(new Request('http://localhost/api/ai/shortlist', {method: 'POST', body: '{'}))).status).toBe(400);
  expect((await POST(request({ids}, 'cross-origin', 'https://other.example'))).status).toBe(403);
  getReport.mockResolvedValueOnce(null); expect((await POST(request())).status).toBe(404);
  getReport.mockResolvedValueOnce({...report(ids[0]), demo: true}); expect((await POST(request())).status).toBe(400);
  getReport.mockRejectedValueOnce(new Error('source error')); expect((await POST(request())).status).toBe(502);
  expect(generate).not.toHaveBeenCalled();
});
it('enforces five uncached signed-out generations per hour while cache hits are free', async () => {
  const {POST} = await import('../../src/app/api/ai/shortlist/route');
  for (let i = 0; i < 5; i++) expect((await POST(request({ids, weights, situation: `context ${i}`}))).status).toBe(200);
  expect((await POST(request({ids, weights, situation: 'context 0'}))).status).toBe(200);
  const response = await POST(request({ids, weights, situation: 'context 5'}));
  expect(response.status).toBe(429); expect((await response.json()).error.message).toContain('hour');
  expect(response.headers.get('Retry-After')).toBe('3600'); expect(generate).toHaveBeenCalledTimes(5);
});
it('uses the user session RPC with ten/day, skips cache hits, and rejects exhausted quota', async () => {
  session.mockResolvedValue({auth: {getUser}, rpc});
  const {POST} = await import('../../src/app/api/ai/shortlist/route');
  expect((await POST(request())).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('consume_ai_quota', {daily_limit: 10});
  expect((await POST(request())).status).toBe(200); expect(rpc).toHaveBeenCalledTimes(1);
  rpc.mockResolvedValue({data: false, error: null});
  const response = await POST(request({ids, weights, situation: 'other'}));
  expect(response.status).toBe(429); expect((await response.json()).error.message).toContain('tomorrow'); expect(generate).toHaveBeenCalledTimes(1);
});
it('shares one reservation across concurrent requests and skips reservations without a key', async () => {
  session.mockResolvedValue({auth: {getUser}, rpc});
  const {POST} = await import('../../src/app/api/ai/shortlist/route');
  const responses = await Promise.all([POST(request()), POST(request())]);
  expect(responses.map(response => response.status)).toEqual([200, 200]); expect(rpc).toHaveBeenCalledTimes(1); expect(generate).toHaveBeenCalledTimes(1);
  vi.stubEnv('GEMINI_API_KEY', '');
  const response = await POST(request({ids, weights, situation: 'no key'}));
  expect((await response.json()).mode).toBe('fallback'); expect(rpc).toHaveBeenCalledTimes(1);
});
it('fails closed on quota persistence and authentication outages', async () => {
  session.mockResolvedValue({auth: {getUser}, rpc}); rpc.mockResolvedValue({data: null, error: {message: 'database unavailable'}});
  const {POST} = await import('../../src/app/api/ai/shortlist/route');
  expect((await POST(request())).status).toBe(503);
  getUser.mockResolvedValue({data: {user: null}, error: {name: 'AuthRetryableFetchError'}});
  expect((await POST(request())).status).toBe(503); expect(generate).not.toHaveBeenCalled();
});
it('uses default weights and treats an absent auth session as signed out', async () => {
  session.mockResolvedValue({auth: {getUser}, rpc}); getUser.mockResolvedValue({data: {user: null}, error: {name: 'AuthSessionMissingError'}});
  const {POST} = await import('../../src/app/api/ai/shortlist/route');
  // The default weights can yield insufficient evidence; use fallback to isolate quota and input behavior.
  generate.mockRejectedValue({status: 400}); vi.spyOn(console, 'error').mockImplementation(() => {});
  const response = await POST(request({ids})); expect(response.status).toBe(200);
  expect(JSON.parse(generate.mock.calls[0][0].contents).priorities.weights).toEqual({pests: 3, bedbugs: 3, maintenance: 3, heat: 3, noise: 3});
  expect(rpc).not.toHaveBeenCalled();
});

it('resets the signed-out quota after an hour and keeps visitors separate', async () => {
  vi.useFakeTimers();
  const {POST} = await import('../../src/app/api/ai/shortlist/route');
  for (let i = 0; i < 5; i++) expect((await POST(request({ids, weights, situation: `first ${i}`}, 'visitor-a'))).status).toBe(200);
  expect((await POST(request({ids, weights, situation: 'extra-a'}, 'visitor-a'))).status).toBe(429);
  expect((await POST(request({ids, weights, situation: 'extra-b'}, 'visitor-b'))).status).toBe(200);
  vi.advanceTimersByTime(3600001);
  expect((await POST(request({ids, weights, situation: 'new hour'}, 'visitor-a'))).status).toBe(200);
});
