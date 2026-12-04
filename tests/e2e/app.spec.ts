import {test,expect} from '@playwright/test';
for(const width of [375,768,1440])test(`homepage responsive at ${width}`,async({page})=>{await page.setViewportSize({width,height:1000});await page.goto('/');await expect(page.getByRole('heading',{name:/Know the building/,level:1})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`test-results/home-${width}.png`,fullPage:true});});
test('demo report evidence filters history and map fallback',async({page})=>{await page.goto('/building/demo-1');await expect(page.getByText(/DEMO \/ SYNTHETIC DATA —/)).toBeVisible();await page.getByLabel('Filter records').selectOption('heat');await expect(page.locator('.record')).toHaveCount(3);await page.getByLabel('History window').selectOption('3');await expect(page.locator('.chart-col')).toHaveCount(3);await expect(page.getByText('Fictional location for this example report.')).toBeVisible();});
test('compare supports weights and truthful fallback',async({page})=>{await page.goto('/compare?ids=demo-1,demo-2');await expect(page.getByRole('heading',{name:'What matters most to you?'})).toBeVisible();await page.getByRole('button',{name:'Explain my shortlist'}).click();await expect(page.getByText('Deterministic summary · not AI-generated')).toBeVisible();await page.getByRole('button',{name:'7 Storybook Court',exact:true}).click();await expect(page.locator('.compare-card')).toHaveCount(3);});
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


test('legacy comparison lets visitors retry unavailable reports', async ({ page }) => {
  let interrupted = true;
  await page.route('**/api/buildings/demo-1', route => {
    if (!interrupted) return route.fallback();
    return route.fulfill({ status: 503, json: { error: { message: 'Temporarily unavailable' } } });
  });
  await page.goto('/compare?ids=demo-1,demo-2');
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('A selected report could not be loaded.');
  await expect(page.getByRole('heading', { name: 'Loading building…' })).toHaveCount(0);
  interrupted = false;
  await page.getByRole('button', { name: 'Retry reports' }).click();
  await expect(page.getByRole('heading', { name: 'What matters most to you?' })).toBeVisible();
});
