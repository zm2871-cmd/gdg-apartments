import {test,expect} from '@playwright/test';
for(const width of [375,768,1440])test(`homepage responsive at ${width}`,async({page})=>{await page.setViewportSize({width,height:1000});await page.goto('/');await expect(page.getByRole('heading',{name:/Know the building/,level:1})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`test-results/home-${width}.png`,fullPage:true});});
test('legacy demo report labels synthetic records, filters evidence and history, and makes no AI calls', async ({page}) => {
  let aiCalls=0;
  await page.route('**/api/ai/**', route=>{aiCalls++;return route.abort();});
  await page.goto('/building/demo-1');
  await expect(page.getByRole('heading',{name:'12 Lantern Walk · DEMO',exact:true})).toBeVisible();
  await expect(page.getByText(/DEMO \/ SYNTHETIC DATA —/)).toBeVisible();
  await page.getByLabel('Filter records').selectOption('heat');
  await expect(page.locator('.record')).toHaveCount(3);
  for(const record of await page.locator('.record').all())await expect(record).toContainText('Synthetic heat observation; not an official record.');
  await page.getByLabel('History window').selectOption('3');
  await expect(page.locator('.chart-col')).toHaveCount(3);
  await expect(page.getByText('Fictional location for this example report.')).toBeVisible();
  expect(aiCalls).toBe(0);
});

test('compare applies account weights, preserves ranking in fallback, and supports three saved buildings', async ({page}) => {
  const ids = ['nyc-000000000000000000000001', 'nyc-000000000000000000000002', 'nyc-000000000000000000000003'];
  const addresses = ['1 First Street', '2 Second Street', '3 Third Street'];
  const checkedAt = '2026-12-04T00:00:00Z';
  let preferences = {maintenance: 0, heat: 5, pests: 0, bedbugs: 0, noise: 0};
  const comparisons: {ids: string[]; weights: typeof preferences}[] = [];
  const adviceRequests: unknown[] = [];
  const preferenceWrites: unknown[] = [];
  const report = (id: string) => ({
    identity: {id, address: addresses[ids.indexOf(id)], borough: 'Brooklyn', lat: 40.71, lng: -73.9, confidence: 'building', lotUnits: 20},
    checkedAt, demo: false, records: [], scores: [],
    coverage: [{source: 'HPD violations', status: 'ok', checkedAt, count: 0}],
  });
  // Exercise the real production frontend; mock only authentication and API data.
  await page.route('**/api/account', async route => {
    if (route.request().method() === 'PATCH') {preferences = route.request().postDataJSON(); preferenceWrites.push(preferences); return route.fulfill({json: {saved: true}});}
    return route.fulfill({json: {email: 'test-renter@example.com', preferences}});
  });
  await page.route('**/api/saved', route => route.fulfill({json: {buildings: ids.map(id => ({building_id: id})), comparisons: []}}));
  await page.route('**/api/buildings/*', route => route.fulfill({json: report(route.request().url().split('/').at(-1)!)}));
  const order = (selected: string[], weights: typeof preferences) => [...selected].sort((a, b) => weights.noise > weights.heat ? ids.indexOf(a) - ids.indexOf(b) : ids.indexOf(b) - ids.indexOf(a));
  await page.route('**/api/compare', route => {
    const body = route.request().postDataJSON(); comparisons.push(body);
    const inputWeights = body.weights ?? {maintenance:3,heat:3,pests:3,bedbugs:3,noise:3};
    const ordered = order(body.ids, inputWeights);
    return route.fulfill({json: {
      reports: body.ids.map(report), common: ['heat', 'noise'], missing: ['maintenance', 'pests', 'bedbugs'],
      ranked: body.ids.map((id: string) => ({id, value: ordered.indexOf(id) / (ordered.length - 1), grade: ordered.indexOf(id) === 0 ? 'A' : ordered.indexOf(id) === ordered.length - 1 ? 'F' : 'C'})),
      method: 'relative_shortlist', details: {status: 'ranked', reason: 'Relative order follows the selected priorities and comparable records.', categories: (['heat','noise'] as const).map(category => ({
        category,comparable:true,close:false,reason:null,sources:['HPD violations'],measure:category==='heat'?'per_100_units':'nearby_200m',
        values:body.ids.map((id:string)=>({id,burden:category==='heat'?30-ids.indexOf(id)*15:ids.indexOf(id)*15,evidenceIds:[]})),
      }))},
    }});
  });
  await page.route('**/api/ai/shortlist', route => {
    const body = route.request().postDataJSON(); adviceRequests.push(body);
    const rankedIds = order(body.ids, body.weights);
    return route.fulfill({json: {
      mode: 'fallback', status: 'ranked', rankedIds, summary: 'Relative order follows the selected priorities and comparable records.',
      buildings: rankedIds.map(id => ({id, fit: null, reasons: ['Review the comparable weighted burden for this building.']})),
      watchOuts: ['Public records do not verify current conditions.'], dataGaps: ['Some categories are unavailable.'], checkedAt,
    }});
  });
  await page.goto('/compare');
  await expect(page.getByRole('heading', {name: 'Compare buildings'})).toBeVisible();
  await page.getByRole('button', {name: addresses[0], exact: true}).click();
  await page.getByRole('button', {name: addresses[1], exact: true}).click();
  const ranking = page.getByRole('region', {name: 'Your ranking', exact: true});
  await expect(ranking.locator('ol > li').first()).toContainText(addresses[1]);
  await expect(page.locator('.compare-building')).toHaveCount(2);
  await page.getByText('Rating preferences', {exact: true}).click();
  await page.getByRole('slider', {name: 'Heat & hot water', exact: true}).press('Home');
  await page.getByRole('slider', {name: 'Nearby noise', exact: true}).press('End');
  await page.getByRole('button', {name: 'Save preferences', exact: true}).click();
  const expectedWeights = {maintenance: 0, heat: 0, pests: 0, bedbugs: 0, noise: 5};
  await expect.poll(() => preferenceWrites).toEqual([expectedWeights]);
  await expect(ranking.locator('ol > li').first()).toContainText(addresses[0]);
  expect(preferences).toEqual(expectedWeights);
  await page.reload();
  await expect(ranking.locator('ol > li').first()).toContainText(addresses[0]);
  await page.getByText('Rating preferences', {exact: true}).click();
  await expect(page.getByRole('slider', {name: 'Heat & hot water', exact: true})).toHaveValue('0');
  await expect(page.getByRole('slider', {name: 'Nearby noise', exact: true})).toHaveValue('5');
  // Main fetches neutral category evidence once, then reranks locally. The
  // assistant request below must carry the current displayed priority weights.
  expect(comparisons.at(-1)?.ids).toEqual(ids.slice(0,2));
  expect(comparisons.at(-1)?.weights).toBeUndefined();
  await page.getByRole('button', {name: 'Shortlist assistant', exact: true}).click();
  await page.getByRole('button', {name: 'Ask Hearthstone about this shortlist', exact: true}).click();
  await expect(page.getByText('AI unavailable. Showing the ranking explanation.', {exact: true})).toBeVisible();
  await expect(page.locator('.shortlist-fit')).toHaveCount(0);
  await expect(page.locator('.shortlist-advice-card').first()).toContainText(addresses[0]);
  await expect(page.getByText('Public records do not verify current conditions.', {exact: true})).toBeVisible();
  expect(adviceRequests).toEqual([{ids: ids.slice(0, 2), weights: preferences}]);
  await page.getByRole('button', {name: 'Close shortlist assistant'}).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button', {name: addresses[2], exact: true}).click();
  await expect(page.locator('.compare-building')).toHaveCount(3);
  for (const address of addresses) await expect(page.locator('.compare-building').getByRole('heading', {name: address, exact: true})).toBeVisible();
  await expect(page.locator('.shortlist-answer')).toHaveCount(0);
});
test('lease demonstration is explicitly synthetic and grounded',async({page})=>{await page.goto('/lease-checker');await page.getByRole('button',{name:'Explore a synthetic example'}).click();await expect(page.locator('.lease-flag')).toHaveCount(3);await expect(page.getByText(/These excerpts are invented/)).toBeVisible();await expect(page.locator('.lease-flag blockquote').first()).toContainText('$100');});
test('live search outage is explicit and never synthetic',async({page})=>{await page.route('**/api/address/autocomplete**',route=>route.fulfill({status:502,json:{error:{message:'Official address source unavailable.'}}}));await page.goto('/');await page.getByRole('combobox').fill('120 Broadway');await expect(page.getByRole('status')).toContainText('Official address source unavailable');await expect(page.getByRole('option')).toHaveCount(0);});
test('keyboard autocomplete selection routes to matched report',async({page})=>{const candidate={id:'nyc-aaaaaaaaaaaaaaaaaaaaaaaa',address:'120 Broadway, Manhattan, NY',borough:'Manhattan',lat:40.708,lng:-74.01,confidence:'unverified'};await page.route('**/api/address/autocomplete**',r=>r.fulfill({json:{candidates:[candidate]}}));await page.route('**/api/address/resolve**',r=>r.fulfill({json:candidate}));await page.goto('/');const input=page.getByRole('combobox');await input.fill('120 Broadway');await expect(page.getByRole('option')).toHaveCount(1);await input.press('ArrowDown');await input.press('Enter');await expect(page).toHaveURL(/building\/nyc-/);});
test('security API gates and input validation',async({request})=>{expect((await request.get('/api/internal/ingest')).status()).toBe(401);expect((await request.get('/api/leases/00000000-0000-4000-8000-000000000000')).status()).toBe(503);expect((await request.post('/api/compare',{data:{ids:['demo-1','demo-2','demo-3','demo-4']}})).status()).toBe(400);expect((await request.get('/api/address/autocomplete?q=x')).status()).toBe(400);});

test('routes browser and legacy authentication callbacks to their respective handlers', async ({ request }) => {
  for (const path of ['/login', '/signup', '/auth/callback?flow=browser&code=test']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('/hearthstone/assets/');
  }
  const legacy = await request.get('/auth/callback', { maxRedirects: 0 });
  expect(legacy.status()).toBe(303);
  expect(legacy.headers().location).toMatch(/\/login\?.*error=signin/);
});


test('shared and saved comparison links open the Hearthstone compare page', async ({ request }) => {
  for (const path of ['/compare', '/compare?ids=nyc-aaaaaaaaaaaaaaaaaaaaaaaa,nyc-bbbbbbbbbbbbbbbbbbbbbbbb']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('/hearthstone/assets/');
  }
});
