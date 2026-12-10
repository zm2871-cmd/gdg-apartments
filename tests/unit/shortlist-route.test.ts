import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {Report} from '../../src/lib/domain';
import {sourceNames} from '../../src/lib/nyc/client';
const {generate, getProtectedReports, requireRateAccount, protect, rpc} = vi.hoisted(() => ({generate: vi.fn(), getProtectedReports: vi.fn(), requireRateAccount: vi.fn(), protect: vi.fn(), rpc: vi.fn()}));
vi.mock('@google/genai', () => ({GoogleGenAI: class {models = {generateContent: generate};}}));
vi.mock('../../src/lib/reports', () => ({getProtectedReports}));
vi.mock('../../src/lib/rate-limit', () => ({requireRateAccount, protect}));
const ids = ['nyc-000000000000000000000001', 'nyc-000000000000000000000002'];
const recordedAt = new Date().toISOString();
const weights = {pests: 0, bedbugs: 0, maintenance: 0, noise: 0, heat: 5};
function report(id: string): Report {
  return {identity: {id, address: 'Test building', borough: 'Brooklyn', lat: 40.7, lng: -74, confidence: 'building', lotUnits: 100, lotBuildings: 1}, records: id === ids[0] ? [{id: 'heat-1', externalId: '1', source: sourceNames.violations, category: 'heat', kind: 'violation', scope: 'building', date: recordedAt, status: 'Open', severity: 3, description: 'Heat violation', url: 'https://example.com', positive: true}] : [], coverage: [sourceNames.violations, sourceNames.requests].map(source => ({source, status: 'ok', count: id === ids[0] ? 1 : 0, checkedAt: '2026-12-04T00:00:00Z'})), scores: [], checkedAt: '2026-12-04T00:00:00Z', demo: false};
}
const output = () => ({text: JSON.stringify({buildings: [{id: ids[1], fit: 'great', selections: []}, {id: ids[0], fit: 'poor', selections: []}]})});
function request(body: unknown = {ids, weights}, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/ai/shortlist', {method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body)});
}
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); vi.stubEnv('GEMINI_API_KEY', 'mock-only'); vi.stubEnv('NEXT_PUBLIC_SITE_URL','http://localhost');
  getProtectedReports.mockImplementation(async (_req, requested) => requested.map(report));
  requireRateAccount.mockResolvedValue({user: {id:'user-1'}, db:{rpc}});
  rpc.mockResolvedValue({data: true, error: null}); protect.mockResolvedValue(undefined); generate.mockResolvedValue(output());
});
afterEach(() => {vi.unstubAllEnvs(); vi.restoreAllMocks();});
it('loads protected reports, recomputes ranking, and preserves the v4 public response contract', async () => {
  const {POST, maxDuration} = await import('../../src/app/api/ai/shortlist/route');
  const req = request(); const response = await POST(req); const body = await response.json();
  expect(response.status).toBe(200); expect(maxDuration).toBe(60);
  expect(getProtectedReports).toHaveBeenCalledWith(req, ids);
  expect(body).toMatchObject({mode:'ai',status:'ranked',rankedIds:[ids[1],ids[0]],checkedAt:'2026-12-04T00:00:00Z'});
  expect(body).not.toHaveProperty('cached'); expect(body).not.toHaveProperty('shared');
  expect(protect).toHaveBeenCalledWith(req,'shortlist',{userId:null,cost:30});
  expect(protect.mock.invocationCallOrder[0]).toBeLessThan(generate.mock.invocationCallOrder[0]);
  expect(JSON.parse(generate.mock.calls[0][0].contents).priorities.weights).toEqual(weights);
});
it.each([{ids:['demo-1','demo-2']},{ids:[ids[0],ids[0]]},{ids:[ids[0]]},{ids,situation:'x'.repeat(301)},{ids,situation:' '},{ids,weights:{...weights,heat:6}},{ids,weights:{...weights,extra:1}},{ids,ranking:ids}])('rejects invalid/injected input before loading %#',async input=>{
  const {POST}=await import('../../src/app/api/ai/shortlist/route');
  expect((await POST(request(input))).status).toBe(400);expect(getProtectedReports).not.toHaveBeenCalled();expect(generate).not.toHaveBeenCalled();
});
it('preserves main’s bounded JSON and same-origin security checks',async()=>{
  const {POST}=await import('../../src/app/api/ai/shortlist/route');
  expect((await POST(new Request('http://localhost/api/ai/shortlist',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'}))).status).toBe(400);
  expect((await POST(request({ids,situation:'x'.repeat(5000)}))).status).toBe(413);
  expect((await POST(request(undefined,{'Origin':'https://other.example'}))).status).toBe(403);
  expect(getProtectedReports).not.toHaveBeenCalled();
});
it.each([{authorization:'Bearer token'} as Record<string,string>,{cookie:'sb-project-auth-token=token'},{'x-hearthstone-account':'user-1'}])('verifies explicit credentials before reports and uses the user-bound ten/day RPC: %j',async headers=>{
  const {POST}=await import('../../src/app/api/ai/shortlist/route'); const req=request(undefined,headers);
  expect((await POST(req)).status).toBe(200);
  expect(requireRateAccount).toHaveBeenCalledWith(req);
  expect(requireRateAccount.mock.invocationCallOrder[0]).toBeLessThan(getProtectedReports.mock.invocationCallOrder[0]);
  expect(protect).toHaveBeenCalledWith(req,'shortlist',{userId:'user-1',cost:30});
  expect(rpc).toHaveBeenCalledWith('consume_ai_quota',{daily_limit:10});
});
it.each(['UNAUTHORIZED','FORBIDDEN','AUTH_UNAVAILABLE'])('does not downgrade explicit auth failures to guest: %s',async error=>{
  requireRateAccount.mockRejectedValue(new Error(error));const {POST}=await import('../../src/app/api/ai/shortlist/route');
  expect((await POST(request(undefined,{authorization:'Bearer invalid'}))).status).toBe(error==='UNAUTHORIZED'?401:error==='FORBIDDEN'?403:503);
  expect(getProtectedReports).not.toHaveBeenCalled();expect(protect).not.toHaveBeenCalled();expect(generate).not.toHaveBeenCalled();
});
it('keeps cached and concurrent followers free of generation budgets and daily reservations',async()=>{
  const {POST}=await import('../../src/app/api/ai/shortlist/route');
  const call=()=>POST(request(undefined,{authorization:'Bearer token'}));
  expect((await Promise.all([call(),call()])).map(response=>response.status)).toEqual([200,200]);
  expect((await call()).status).toBe(200);expect(protect).toHaveBeenCalledTimes(1);expect(rpc).toHaveBeenCalledTimes(1);expect(generate).toHaveBeenCalledTimes(1);
  expect(getProtectedReports).toHaveBeenCalledTimes(3); // Request/report protection remains required on cache hits.
});
it('reserves shared budget before daily quota, propagates challenge/limiter failures, and never starts Gemini',async()=>{
  const {ServiceError}=await import('../../src/lib/security');
  const {POST}=await import('../../src/app/api/ai/shortlist/route');
  for(const error of [new ServiceError('RATE_LIMIT',429,'Try later.',{retryAfter:120}),new ServiceError('RATE_LIMIT_UNAVAILABLE',503,'Protection unavailable.')]){
    protect.mockRejectedValueOnce(error); const result=await POST(request(undefined,{authorization:'Bearer token'}));
    expect(result.status).toBe(error.status); expect((await result.json()).error.code).toBe(error.code);
    if(error.status===429)expect(result.headers.get('Retry-After')).toBe('120');
  }
  expect(rpc).not.toHaveBeenCalled();expect(generate).not.toHaveBeenCalled();
});
it('rejects exhausted daily quota and persistence outages before generation',async()=>{
  const {POST}=await import('../../src/app/api/ai/shortlist/route');rpc.mockResolvedValueOnce({data:false,error:null});
  const response=await POST(request(undefined,{authorization:'Bearer token'}));expect(response.status).toBe(429);expect(response.headers.get('Retry-After')).toBe('86400');expect((await response.json()).error.message).toContain('tomorrow');
  rpc.mockResolvedValueOnce({data:null,error:{message:'unavailable'}});expect((await POST(request(undefined,{authorization:'Bearer token'}))).status).toBe(503);expect(generate).not.toHaveBeenCalled();
});
it('skips generation budgets without a key, but retains protected report loading',async()=>{
  vi.stubEnv('GEMINI_API_KEY','');const {POST}=await import('../../src/app/api/ai/shortlist/route');
  expect((await (await POST(request())).json()).mode).toBe('fallback');expect(protect).not.toHaveBeenCalled();expect(rpc).not.toHaveBeenCalled();expect(generate).not.toHaveBeenCalled();expect(getProtectedReports).toHaveBeenCalledTimes(1);
});
it('preserves missing reports, synthetic rejection and upstream protection errors',async()=>{
  const {ServiceError}=await import('../../src/lib/security');
  const {POST}=await import('../../src/app/api/ai/shortlist/route');
  getProtectedReports.mockResolvedValueOnce([null,report(ids[1])]);expect((await POST(request())).status).toBe(404);
  getProtectedReports.mockResolvedValueOnce([{...report(ids[0]),demo:true},report(ids[1])]);expect((await POST(request())).status).toBe(400);
  getProtectedReports.mockRejectedValueOnce(new ServiceError('RATE_LIMIT_UNAVAILABLE',503,'Unavailable'));expect((await POST(request())).status).toBe(503);
  expect(generate).not.toHaveBeenCalled();
});

it('uses the shared rating order and evidence confidence for current comparison requests', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  const first = report(ids[0]);
  first.records = first.records.map(record => ({ ...record, date: first.checkedAt }));
  getProtectedReports.mockResolvedValueOnce([first, report(ids[1])]);
  const { POST } = await import('../../src/app/api/ai/shortlist/route');
  const response = await POST(request({ ids, ratingPriorities: { mode: 'default' } }));
  expect(response.status).toBe(200);
  const answer = await response.json();
  expect(answer).toMatchObject({ mode: 'fallback', status: 'ranked', rankedIds: [ids[1], ids[0]] });
  expect(answer.buildings[0].reasons[0]).toMatch(/^Rating 100\/100 \(A\)\. \d+% evidence confidence\.$/);
  expect(generate).not.toHaveBeenCalled();
});

it('labels estimated ratings and withholds a shortlist recommendation when evidence is missing', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  const missing = { ...report(ids[0]), records: [], coverage: [] };
  getProtectedReports.mockResolvedValueOnce([missing, report(ids[1])]);
  const { POST } = await import('../../src/app/api/ai/shortlist/route');
  const response = await POST(request({ ids, ratingPriorities: { mode: 'default' } }));
  expect(response.status).toBe(200);
  const answer = await response.json();
  expect(answer.status).toBe('insufficient_evidence');
  expect(answer.buildings.find((building: {id: string}) => building.id === ids[0]).reasons[0])
    .toMatch(/^Estimated rating .* 0% evidence confidence\.$/);
});
