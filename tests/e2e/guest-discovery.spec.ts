import {expect,test} from '@playwright/test';
import featured from '../../shared/featured-properties.json';

test('the embedded NYC Insight frontend serves guest Map, Discover, and Saved pages', async ({page}) => {
  await page.route('**/api/discovery/viewport?**', route => route.fulfill({json:{areas:[],candidates:[],limited:false}}));
  await page.route('**/api/discovery/areas', route => route.fulfill({json:{areas:[]}}));
  await page.goto('/');
  await expect(page.getByRole('link',{name:'NYC Insight'}).first()).toBeVisible();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Discover',exact:true}).click();
  await expect(page).toHaveURL(/\/discover/);
  await expect(page.getByRole('heading',{level:1})).toHaveText('Find NYC buildings that fit your priorities');
  await expect(page.getByLabel('Use fictional sample reports')).toHaveCount(0);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Map',exact:true}).click();
  await expect(page).toHaveURL(/\/map/);
  await expect(page.getByRole('heading',{level:1})).toContainText(/map/i);
  await expect(page.getByLabel('Show sample data')).toHaveCount(0);
  await page.goto('/saved');
  await expect(page.getByRole('heading',{name:'Keep track of your shortlist'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Sign up',exact:true}).last()).toBeVisible();
});

test('Google sign-in from a featured report restores the page and saves the requested building once', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-04T00:00:00Z'));
  const {identity, checkedAt} = featured[0];
  const path = '/building/' + identity.id;
  let verified = false;
  const writes: unknown[] = [];
  await page.route('**/api/account', route => route.fulfill(verified
    ? {json:{id:'verified-google-user',email:'renter@example.test'}}
    : {status:401,json:{error:{message:'Sign in required'}}}));
  await page.route('**/api/buildings/' + identity.id, route => route.fulfill({json:{identity,checkedAt,records:[],coverage:[],scores:[],demo:false}}));
  await page.route('**/api/discovery/profile', route => route.fulfill({json:{preferences:null,revision:null}}));
  await page.route('**/api/saved', route => {
    if (route.request().method() === 'POST') {
      expect(verified).toBe(true);
      writes.push(route.request().postDataJSON());
      return route.fulfill({json:{saved:true}});
    }
    return route.fulfill({json:{buildings:writes.length ? [{building_id:identity.id}] : []}});
  });
  await page.route('**/api/auth', route => {
    expect(route.request().postDataJSON()).toMatchObject({action:'oauth',destination:path});
    const callback = new URL('/auth/callback?code=fixture&next=' + encodeURIComponent(path), route.request().url());
    return route.fulfill({json:{redirect:callback.href}});
  });
  await page.route('**/auth/callback?code=fixture&next=**', route => {
    verified = true;
    return route.fulfill({status:303,headers:{location:path}});
  });
  await page.goto('/');
  await page.getByRole('link',{name:'Read the full report'}).click();
  await expect(page).toHaveURL(new RegExp(path + '$'));
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByRole('dialog',{name:'Save to your account'}).getByRole('button',{name:'Continue with Google'}).click();
  await expect(page).toHaveURL(new RegExp(path + '$'));
  await expect(page.getByRole('button',{name:'Saved',exact:true})).toBeVisible();
  expect(writes).toEqual([{kind:'building',ids:[identity.id]}]);
  await page.reload();
  await expect(page.getByRole('button',{name:'Saved',exact:true})).toBeVisible();
  expect(writes).toHaveLength(1);
});

test('guest discovery streams sample results and rejects a direct guest save', async ({request}) => {
  const requestId = crypto.randomUUID();
  const response = await request.post('/api/discovery',{data:{
    requestId,mode:'quick',scope:{},preferences:{mode:'default'},minRating:0,minConfidence:0,sample:true,
  }});
  expect(response.ok()).toBeTruthy();
  expect(response.headers()['content-type']).toContain('application/x-ndjson');
  const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
  expect(events.some(event => event.type === 'candidate' && event.requestId === requestId)).toBeTruthy();
  expect(events.at(-1)).toMatchObject({requestId,type:'done'});
  expect((await request.post('/api/saved',{data:{kind:'building',ids:['nyc-'+'a'.repeat(24)]}})).status()).toBe(401);
});

test('embedded account forms guide users through a confirmation link and password recovery', async ({page}) => {
  const requests: {action:string;email:string;code?:string}[] = [];
  await page.route('**/api/account', route => route.fulfill({status:401,json:{error:{message:'Sign in required'}}}));
  await page.route('**/api/auth', route => {
    const body = route.request().postDataJSON();
    requests.push({action:body.action,email:body.email,code:body.code});
    const messages: Record<string,string> = {register:'Check your inbox for a confirmation link.',recover:'Check your inbox for a reset link.'};
    return route.fulfill({json:{message:messages[body.action]}});
  });
  await page.goto('/signup');
  await page.getByLabel('Email address').fill('renter@example.com');
  await page.getByLabel('Password',{exact:true}).fill('Sky wave');
  await page.getByLabel('Confirm password',{exact:true}).fill('Sky wave');
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('a special character');
  expect(requests).toHaveLength(0);
  await page.getByLabel('Password',{exact:true}).fill('Sky!wave');
  await page.getByLabel('Confirm password',{exact:true}).fill('Sky!wave');
  await expect(page.getByRole('list',{name:'Password requirements'}).locator('[data-met="true"]')).toHaveCount(4);
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Verify your email'})).toBeVisible();
  await expect(page.getByText('Open the confirmation link from your email in this browser.')).toBeVisible();
  await expect(page.getByLabel('Six-digit verification code')).toHaveCount(0);
  await expect(page.getByRole('button', {name:/Resend email/})).toBeVisible();
  await page.route('**/auth/callback?code=signup-fixture&next=**', route =>
    route.fulfill({status:303,headers:{location:'/saved'}}));
  await page.goto('/auth/callback?code=signup-fixture&next=%2Fsaved');
  await expect(page).toHaveURL(/\/saved$/);
  await page.goto('/login');
  await page.getByRole('button',{name:'Forgot password?'}).click();
  await page.getByLabel('Email address').fill('renter@example.com');
  await page.getByRole('button',{name:'Send reset link'}).click();
  await expect(page.getByText('Check your inbox for a reset link.')).toBeVisible();
  expect(requests.map(request=>request.action)).toEqual(['register','recover']);
});

test('sign-in distinguishes an outage with Retry-After from an actual rate limit', async ({page}) => {
  await page.route('**/api/account', route => route.fulfill({status:401,json:{error:{message:'Sign in required'}}}));
  let limited = false;
  await page.route('**/api/auth', route => route.fulfill({
    status:limited ? 429 : 503, headers:{'Retry-After':'30'},
    json:{error:{code:limited ? 'RATE_LIMIT' : 'RATE_LIMIT_UNAVAILABLE',message:'Please try again.'}},
  }));
  await page.goto('/login');
  await page.getByLabel('Email address').fill('renter@example.test');
  await page.getByLabel('Password',{exact:true}).fill('test password');
  await page.getByRole('button',{name:'Log in',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('The account service is temporarily unavailable.');
  limited = true;
  await page.getByRole('button',{name:'Log in',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Too many attempts. Try again in 30 seconds.');
});

test('Map keeps its controls available during a property service outage and can retry', async ({page}) => {
  let unavailable = true;
  await page.route('**/api/discovery/viewport?**', route => unavailable
    ? route.fulfill({status:503,headers:{'Retry-After':'30'},json:{error:{code:'RATE_LIMIT_UNAVAILABLE',message:'Request protection is temporarily unavailable.'}}})
    : route.fulfill({json:{areas:[],candidates:[],limited:false}}));
  await page.goto('/map');
  const notice = page.getByRole('alert').filter({hasText:'Couldn’t load properties'});
  await expect(notice).toContainText('Property results are temporarily unavailable.');
  await expect(page.getByRole('button',{name:'Boundary',exact:true})).toBeVisible();
  unavailable = false;
  await notice.getByRole('button',{name:'Try again'}).click();
  await expect(page.getByRole('heading',{name:'No matching properties'})).toBeVisible();
});

for (const width of [1440, 390]) {
  test(`report rating and Street View at ${width}px`, async ({page}, testInfo) => {
    await page.setViewportSize({width, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    const id = 'nyc-123456789012345678901234';
    let verified = true;
    const checkedAt = '2026-12-01T00:00:00.000Z';
    await page.route('**/api/account', route => route.fulfill({status: 401, json: {error: {message: 'Sign in required'}}}));
    await page.route('**/api/buildings/' + id + '/landlord', route => route.fulfill({json: {
      registered: false, checkedAt: '2026-12-01', sources: [],
    }}));
    await page.route('**/api/buildings/' + id, route => route.fulfill({json: {
      identity: {id, address: '120 Broadway, Manhattan, NY', borough: 'Manhattan',
        lat: 40.708, lng: -74.01, confidence: verified ? 'building' : 'tax_lot'},
      checkedAt: '2026-12-01', demo: false, records: [], coverage: [], scores: [],
      discoveryEvidence: {
        warnings: [], categories: verified ? {
          maintenance: {score: 94, confidence: .9, coverage: 1, checkedAt, sources: ['HPD']},
          safety: {score: 72, confidence: .8, coverage: 1, checkedAt, sources: ['HPD']},
        } : {},
      },
    }}));
    await page.route('https://www.google.com/maps/embed/v1/streetview?**', route =>
      route.fulfill({status: 503, contentType: 'text/html', body: '<p>Street View provider unavailable</p>'}));
    await page.goto('/building/' + id);

    const rating = page.getByRole('region', {name: 'Overall rating'});
    await expect(rating.getByRole('img', {name: 'Grade B'})).toBeVisible();
    await expect(rating).toContainText('83 / 100');
    await expect(rating).toContainText('34% confidence');
    await rating.getByText('Rating evidence').click();
    await expect(rating.getByText('94/100 · HPD')).toBeVisible();
    await expect(rating.getByText('72/100 · HPD')).toBeVisible();
    await expect(page.getByRole('heading', {name: 'What’s nearby?'})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    const imagery = page.getByRole('region', {name: 'Street-level view'});
    const streetView = imagery.getByRole('link', {name: 'Open Street View'});
    await streetView.focus();
    await expect(streetView).toBeFocused();
    await expect(streetView).toHaveAttribute('href', /viewpoint=40\.708%2C-74\.01/);
    if (process.env.VITE_GOOGLE_MAPS_EMBED_KEY) {
      const frame = imagery.locator('iframe');
      await expect(frame).toHaveAttribute('src', /location=40\.708%2C-74\.01&source=outdoor&radius=25/);
      await expect(frame).toHaveAttribute('loading', 'lazy');
      await expect(frame.contentFrame().getByText('Street View provider unavailable')).toBeVisible();
    } else {
      await expect(imagery.getByText('An inline preview is unavailable.')).toBeVisible();
    }
    await rating.screenshot({path: testInfo.outputPath('overall-rating.png')});
    await imagery.screenshot({path: testInfo.outputPath('street-view.png')});

    verified = false;
    await page.reload();
    await expect(rating).toContainText('75 / 100');
    await expect(rating).toContainText('0% confidence · Estimated only');
    await expect(rating.getByRole('img', {name: 'Grade C'})).toBeVisible();
    await expect(imagery.locator('iframe')).toHaveCount(0);
    await expect(imagery.getByText(/building location is approximate/)).toBeVisible();
    await expect(streetView).toBeVisible();
  });
}

test('live Compare and its assistant use the same building-rating order', async ({ page }) => {
  const ids = ['nyc-000000000000000000000001', 'nyc-000000000000000000000002'];
  const checkedAt = '2026-12-10T12:00:00.000Z';
  await page.route('**/api/account', route => route.fulfill({ status: 401, json: { error: { message: 'Sign in required' } } }));
  await page.route('**/api/compare', route => route.fulfill({ json: {
    reports: ids.map((id, index) => ({
      identity: { id, address: index ? '2 Second Street' : '1 First Street', borough: 'Queens',
        lat: 40.71, lng: -73.91, confidence: 'building' },
      checkedAt, demo: false, records: [], coverage: [], scores: [],
      discoveryEvidence: { warnings: [], categories: {
        safety: { score: index ? 70 : 90, coverage: 1, confidence: .75, checkedAt, sources: ['HPD'] },
      } },
    })),
    method: 'relative_shortlist', common: [], missing: [],
    ranked: ids.map((id, index) => ({ id, value: 1 - index })),
    details: { status: 'ranked', reason: 'Legacy burden order', categories: [] },
  } }));
  await page.route('**/api/ai/shortlist', route => {
    expect(route.request().postDataJSON()).toMatchObject({ ids, ratingPriorities: { mode: 'default' } });
    return route.fulfill({ json: {
      mode: 'fallback', status: 'ranked', rankedIds: ids, checkedAt,
      summary: 'Buildings are ordered by your evidence-based NYC Insight ratings.',
      buildings: ids.map((id, index) => ({ id, fit: null, reasons: [`Rating ${index ? 70 : 90}/100.`] })),
      dataGaps: [], watchOuts: [],
    } });
  });
  await page.goto('/compare?' + new URLSearchParams({ ids: ids.join(',') }));
  const first = page.locator('.compare-building').first();
  await expect(first.getByRole('heading')).toHaveText('1 First Street');
  await expect(first.getByRole('img', { name: 'Grade A' })).toBeVisible();
  await expect(first.getByText('Shortlist grade')).toHaveCount(0);
  await page.getByRole('button', { name: 'Shortlist assistant', exact: true }).click();
  await page.getByRole('button', { name: 'Ask about this shortlist', exact: true }).click();
  await expect(page.locator('.shortlist-advice-card').first()).toContainText('1 First Street');
});
