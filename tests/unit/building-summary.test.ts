import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {Report} from '../../src/lib/domain';
const {generate, getProtectedReports, protect} = vi.hoisted(() => ({generate: vi.fn(), getProtectedReports: vi.fn(), protect: vi.fn()}));
vi.mock('@google/genai', () => ({GoogleGenAI: class {models = {generateContent: generate};}}));
vi.mock('../../src/lib/reports', () => ({getProtectedReports}));
vi.mock('../../src/lib/rate-limit', () => ({protect}));
import {buildingSummary, fallbackSummary} from '../../src/lib/building-summary';
import {POST} from '../../src/app/api/ai/summary/route';
const report: Report = {identity: {id: 'nyc-123456789012345678901234', address: 'Test address', borough: 'Brooklyn', lat: 40.7, lng: -74, confidence: 'building'}, records: [{id: 'r1', source: 'Test source', externalId: '1', category: 'heat', kind: 'complaint', scope: 'building', date: '2026-01-01', status: 'unknown', severity: 1, description: 'Reported heat issue', url: 'https://example.com', positive: false}], coverage: [{source: 'Test source', status: 'stale', checkedAt: '2026-01-02', count: 1}], scores: [], checkedAt: '2026-01-02', demo: false};
let sequence = 0;
function fresh(): Report { return {...report, identity: {...report.identity, address: `Test ${sequence++}`}}; }
function request(body: unknown, origin?: string) { return new Request('http://localhost/api/ai/summary', {method: 'POST', headers: {'Content-Type': 'application/json', 'x-forwarded-for': `summary-${sequence++}`, ...(origin ? {origin} : {})}, body: JSON.stringify(body)}); }
beforeEach(() => {vi.clearAllMocks(); vi.stubEnv('GEMINI_API_KEY', ''); getProtectedReports.mockResolvedValue([fresh()]);});
afterEach(() => {vi.unstubAllEnvs(); vi.useRealTimers();});
it('uses honest scoped fallback without a key or records', async () => {
  const result = await buildingSummary(fresh());
  expect(result.fallback).toBe(true); expect(result.summary).toContain('No building problems on record');
  expect(generate).not.toHaveBeenCalled();
  expect(fallbackSummary({...report, records: [{...report.records[0], positive: true, status: 'Open'}]})).toContain('Still open: 1 heat or hot water problem.');
  expect(fallbackSummary({...report, records: [], coverage: [{...report.coverage[0], status: 'error'}]})).toContain("We couldn't check Test source.");
});
it('deduplicates concurrent generation and reuses unchanged report data', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test-only'); const input = fresh();
  generate.mockResolvedValue({text: JSON.stringify({summary: 'A heat complaint is recorded. Current conditions are unverified.'})});
  const [one, two] = await Promise.all([buildingSummary(input), buildingSummary(input)]);
  expect(one).toEqual(two); expect(one.fallback).toBe(false);
  await buildingSummary({...input, checkedAt: '2026-02-01', coverage: input.coverage.map(source => ({...source, checkedAt: '2026-02-01'}))});
  expect(generate).toHaveBeenCalledTimes(1);
  await buildingSummary({...input, records: []});
  expect(generate.mock.calls[0][0].contents).toContain('Reported heat issue');
  expect(JSON.parse(generate.mock.calls[0][0].contents).renterFacts.categories).toHaveLength(4);
  await buildingSummary({...input, records: [{...input.records[0], status: 'changed'}]});
  expect(generate).toHaveBeenCalledTimes(2);
});
it('falls back on malformed output or provider errors and retries after short fallback TTL', async () => {
  vi.useFakeTimers(); vi.stubEnv('GEMINI_API_KEY', 'test-only'); const input = fresh();
  generate.mockResolvedValueOnce({text: 'not json'}).mockRejectedValueOnce(new Error('private provider payload'));
  expect((await buildingSummary(input)).fallback).toBe(true);
  await buildingSummary(input); expect(generate).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(61000);
  expect((await buildingSummary(input)).fallback).toBe(true); expect(generate).toHaveBeenCalledTimes(2);
});
it('validates canonical IDs and rejects injected input, demos, missing reports and bad origins', async () => {
  expect((await POST(request({buildingId: 'demo-test'}))).status).toBe(400);
  expect((await POST(request({buildingId: report.identity.id, records: []}))).status).toBe(400);
  expect((await POST(request({}, 'https://other.example'))).status).toBe(403);
  getProtectedReports.mockResolvedValueOnce([null]); expect((await POST(request({buildingId: report.identity.id}))).status).toBe(404);
  getProtectedReports.mockResolvedValueOnce([{...report, demo: true}]); expect((await POST(request({buildingId: report.identity.id}))).status).toBe(400);
  expect(generate).not.toHaveBeenCalled();
});
it('returns summary provenance and checked timestamp from server data', async () => {
  const response = await POST(request({buildingId: report.identity.id}));
  expect(response.status).toBe(200); expect(await response.json()).toMatchObject({buildingId: report.identity.id, checkedAt: report.checkedAt, fallback: true});
  expect(protect).toHaveBeenCalledWith(expect.any(Request), 'summary', {cost: 1});
  expect(protect.mock.invocationCallOrder[0]).toBeLessThan(getProtectedReports.mock.invocationCallOrder[0]);
});
