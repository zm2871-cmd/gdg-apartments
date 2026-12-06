import {expect, it, vi} from 'vitest'
import type {BuildingComparison, BuildingReport, ShortlistAdviceInput} from '../src/domain'
import {ApiClient, ApiHousingDataProvider} from '../src/services/api'
import {MockHousingDataProvider} from '../src/services/mock'
import {defaultPreferences} from '../src/services/preferences'
const ids = ['nyc-000000000000000000000001', 'nyc-000000000000000000000002']
const checkedAt = '2026-12-04T00:00:00Z'
function report(id: string): BuildingReport {return {building: {id, address: 'Test building', borough: 'Brooklyn', sample: false}, checkedAt, summary: null, grades: [], overall: null, issues: [], coverage: [], confidence: 'Building match', nearby: [], changes: null, questions: null}}
function input(): ShortlistAdviceInput {
  const comparison: BuildingComparison = {reports: ids.map(report), weighted: [{id: ids[0], value: 1}, {id: ids[1], value: 0}], sharedCategories: ['heat'], missingCategories: [], scoreLabel: 'Relative rank points', method: 'relative_shortlist', details: {status: 'ranked', reason: 'Heat records explain the order.', categories: []}}
  return {comparison}
}
function response(fallback = false) {return {mode: fallback ? 'fallback' : 'ai', status: 'ranked', rankedIds: [...ids].reverse(), summary: 'The comparison favors the building with less weighted heat burden.', buildings: [{id: ids[1], fit: fallback ? null : 'great', reasons: ['Less weighted heat burden.']}, {id: ids[0], fit: fallback ? null : 'poor', reasons: ['More weighted heat burden.']}], watchOuts: [], dataGaps: [], checkedAt}}
function setup(value: unknown = response()) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(value))
  return {fetcher, provider: new ApiHousingDataProvider(new ApiClient('/api', fetcher))}
}
it.each([false, true])('sends minimal input and preserves fallback=%s', async fallback => {
  const {provider, fetcher} = setup(response(fallback)); const signal = new AbortController().signal
  const preferences = {...defaultPreferences(provider.scoring), mode: 'semi' as const, weights: {maintenance: 0, heat: 5, pests: 0, bedbugs: 0, noise: 0}}
  const answer = await provider.explainShortlist({...input(), preferences, situation: '  Light sleeper  '}, signal)
  expect(answer.mode).toBe(fallback ? 'fallback' : 'ai')
  expect(fetcher).toHaveBeenCalledWith('/api/ai/shortlist', expect.objectContaining({method: 'POST', signal, credentials: 'include', body: JSON.stringify({ids, weights: preferences.weights, situation: 'Light sleeper'})}))
  expect(answer.checkedAt).toBe(checkedAt)
})
it('sends the displayed default weights and omits an empty situation', async () => {
  const {provider, fetcher} = setup()
  await provider.explainShortlist({...input(), preferences: defaultPreferences(provider.scoring), situation: '  '})
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual({ids, weights: defaultPreferences(provider.scoring).weights})
})
it('rejects invalid input before sending', async () => {
  const {provider, fetcher} = setup(); const preferences = defaultPreferences(provider.scoring)
  const candidates = [
    {...input(), situation: 'x'.repeat(301)}, {...input(), preferences: {...preferences, mode: 'advanced' as const}},
    {...input(), preferences: {...preferences, mode: 'semi' as const, weights: {...preferences.weights, heat: -1}}},
    {...input(), comparison: {...input().comparison, reports: [report(ids[0])]}},
    {...input(), comparison: {...input().comparison, reports: [report(ids[0]), report(ids[0])]}},
    {...input(), comparison: {...input().comparison, reports: [report('invalid'), report(ids[1])]}},
    {...input(), comparison: {...input().comparison, reports: [{...report(ids[0]), building: {...report(ids[0]).building, sample: true}}, report(ids[1])]}},
  ]
  for (const candidate of candidates) await expect(provider.explainShortlist(candidate)).rejects.toMatchObject({status: 400})
  expect(fetcher).not.toHaveBeenCalled()
})
it.each(['ranking', 'buildings', 'status', 'duplicate', 'fit', 'schema', 'mode'] as const)('discards invalid %s output', async kind => {
  const value = response()
  if (kind === 'ranking') value.rankedIds.reverse()
  if (kind === 'buildings') value.buildings.reverse()
  if (kind === 'status') value.status = 'tied'
  if (kind === 'duplicate') value.buildings[1].id = ids[1]
  if (kind === 'fit') {value.buildings[0].fit = 'poor'; value.buildings[1].fit = 'great'}
  if (kind === 'schema') value.buildings[0].reasons = []
  if (kind === 'mode') value.mode = 'example'
  await expect(setup(value).provider.explainShortlist(input())).rejects.toThrow()
})
it.each(['tied', 'insufficient_evidence'] as const)('requires equal fits and stable order for %s', async status => {
  const request = input(); request.comparison.details!.status = status
  const value = response(); value.status = status; value.rankedIds = [...ids]; value.buildings.reverse(); value.buildings.forEach(building => {building.fit = 'ok'})
  expect((await setup(value).provider.explainShortlist(request)).status).toBe(status)
  value.buildings[1].fit = 'great'
  await expect(setup(value).provider.explainShortlist(request)).rejects.toThrow('conflicts')
})
it('preserves a 429 message and status', async () => {
  const message = "You've reached today's limit for shortlist answers. Try again tomorrow."
  const {provider, fetcher} = setup(); fetcher.mockResolvedValue(Response.json({error: {message}}, {status: 429}))
  await expect(provider.explainShortlist(input())).rejects.toMatchObject({status: 429, message})
})
it('supports pre-request, in-flight and late-response cancellation', async () => {
  const {provider, fetcher} = setup(); const before = new AbortController(); before.abort()
  await expect(provider.explainShortlist(input(), before.signal)).rejects.toMatchObject({name: 'AbortError'}); expect(fetcher).not.toHaveBeenCalled()
  fetcher.mockImplementation((_url, options) => new Promise((_resolve, reject) => options!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))))
  const controller = new AbortController(); const task = provider.explainShortlist(input(), controller.signal); controller.abort()
  await expect(task).rejects.toMatchObject({name: 'AbortError'})
  const late = new AbortController(); fetcher.mockImplementation(async () => {late.abort(); return Response.json(response())})
  await expect(provider.explainShortlist(input(), late.signal)).rejects.toMatchObject({name: 'AbortError'})
})
it('returns the same handwritten example in mock and API mode without network calls', async () => {
  const mock = new MockHousingDataProvider(); const comparison = await mock.compareBuildings(['example-street', 'sample-avenue'])
  const request = {comparison, situation: 'Private situation note'}; const example = await mock.explainShortlist(request)
  const {provider, fetcher} = setup(); expect(await provider.explainShortlist(request)).toEqual(example)
  expect(example.mode).toBe('example')
  const expectedOrder = [...comparison.weighted].sort((a, b) => b.value! - a.value!).map(row => row.id)
  expect(example.rankedIds).toEqual(expectedOrder); expect(example.buildings.map(row => row.id)).toEqual(expectedOrder)
  expect(JSON.stringify(example)).not.toContain('Private situation note'); expect(fetcher).not.toHaveBeenCalled()
})

it('binds optional shortlist auth to the displayed account without leaking it into request facts',async()=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValue(Response.json(response()));
  const token=vi.fn().mockResolvedValue('verified-token');
  const provider=new ApiHousingDataProvider(new ApiClient('/api',fetcher,token));
  await provider.explainShortlist({...input(),accountId:'user-1'});
  expect(token).toHaveBeenCalledWith('user-1');
  const options=fetcher.mock.calls[0][1]!;
  expect(new Headers(options.headers).get('Authorization')).toBe('Bearer verified-token');
  expect(new Headers(options.headers).get('X-Hearthstone-Account')).toBe('user-1');
  expect(options.credentials).toBe('omit');
  expect(JSON.parse(options.body as string)).toEqual({ids});
});
it('allows real guest requests with no SDK session, but never downgrades a displayed account',async()=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValue(Response.json(response()));
  const provider=new ApiHousingDataProvider(new ApiClient('/api',fetcher,async()=>null));
  await provider.explainShortlist(input());expect(fetcher.mock.calls[0][1]?.credentials).toBe('include');
  await expect(provider.explainShortlist({...input(),accountId:'signed-out-account'})).rejects.toMatchObject({status:401});
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('passes exact current UI weights even when local reranking uses default mode',async()=>{
  const {provider,fetcher}=setup();
  const preferences={...defaultPreferences(provider.scoring),weights:{maintenance:0,heat:5,pests:0,bedbugs:0,noise:0}};
  await provider.explainShortlist({...input(),preferences});
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string).weights).toEqual(preferences.weights);
});
it('retries a shared-budget challenge with a fresh token and preserves identity, weights and body',async()=>{
  const {subscribeChallenges}=await import('../src/services/securityChallenge');
  const headers:Headers[]=[];const bodies:unknown[]=[];
  const fetcher=vi.fn<typeof fetch>().mockImplementation(async(_url,options)=>{
    headers.push(new Headers(options?.headers));bodies.push(JSON.parse(options!.body as string));
    return headers.length===1 ? Response.json({error:{code:'CAPTCHA_REQUIRED',action:'shortlist',message:'Verify'}},{status:403}) : Response.json(response());
  });
  const unsubscribe=subscribeChallenges(challenge=>{expect(challenge.action).toBe('shortlist');challenge.resolve('fresh-token')});
  try {
    const provider=new ApiHousingDataProvider(new ApiClient('/api',fetcher,async()=> 'verified-token'));
    const preferences={...defaultPreferences(provider.scoring),mode:'semi' as const,weights:{maintenance:0,heat:5,pests:0,bedbugs:0,noise:0}};
    expect((await provider.explainShortlist({...input(),preferences,accountId:'user-1'})).mode).toBe('ai');
    expect(headers).toHaveLength(2);expect(headers[0].get('X-Turnstile-Token')).toBeNull();expect(headers[1].get('X-Turnstile-Token')).toBe('fresh-token');
    expect(headers.every(header=>header.get('Authorization')==='Bearer verified-token'&&header.get('X-Hearthstone-Account')==='user-1')).toBe(true);
    expect(bodies).toEqual([{ids,weights:preferences.weights},{ids,weights:preferences.weights}]);
  }finally{unsubscribe()}
});
