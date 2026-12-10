import {expect, test} from '@playwright/test'

// A live (non-sample) report shaped like real API data: raw city text and a failed noise source.
test('live report shows readable building records first, says when noise data failed and hides the empty change box', async ({page}) => {
  const id = 'nyc-123456789012345678901234'
  await page.route('**/api/account', route => route.fulfill({status: 401, json: {error: {message: 'Sign in required'}}}))
  await page.route('**/api/ai/summary', route => route.fulfill({status: 503, json: {error: {message: 'Unavailable'}}}))
  await page.route('**/api/buildings/' + id + '/landlord', route => route.fulfill({json: {
    registered: true, owner: {name: 'TEST OWNER LLC', kind: 'company'}, agent: {name: 'TEST MGMT CORP', kind: 'company'},
    lastRegistered: '2025-07-01', registrationEnds: '2026-09-01', registrationExpired: true, checkedAt: '2026-11-01T00:00:00Z',
    sources: ['https://data.cityofnewyork.us/d/tesw-yqqr'],
    portfolio: {company: 'TEST MGMT CORP', role: 'agent', buildings: 3, capped: false, thisBuildingOpen: 4, othersOpen: 33,
      others: [{address: '1 MAIN STREET', borough: 'BRONX', openViolations: 30}, {address: '9 PARK AVENUE', borough: 'MANHATTAN', openViolations: 3}]},
  }}))
  await page.route('**/api/buildings/' + id, route => route.fulfill({json: {
    identity: {id, address: 'Test building', borough: 'Queens', confidence: 'building', lat: 40.7, lng: -73.9},
    checkedAt: '2026-11-01', demo: false,
    scores: [{category: 'maintenance', grade: null, count: 1, explanation: 'Not graded yet: there is no citywide comparison. Compare buildings to see how this one ranks.'}],
    records: [{id: 'v1', source: 'HPD violations', category: 'maintenance', kind: 'violation', scope: 'building', date: '2026-10-01',
      status: 'Open', description: '§ 27-2005 ADM CODE REPAIR THE ROOF SO THAT IT WILL NOT LEAK', url: 'https://data.cityofnewyork.us/', positive: true},
    {id: 'p1', source: 'DOHMH rodent inspections', category: 'pests', kind: 'inspection', scope: 'tax_lot', date: '2026-09-01',
      status: 'Inspected', description: 'Passed', url: 'https://data.cityofnewyork.us/', positive: false},
    {id: 'n1', source: 'NYC 311 requests', category: 'noise', kind: 'complaint', scope: 'nearby', date: '2026-10-20',
      status: 'Closed', description: 'Noise - Street/Sidewalk — Loud Music/Party', url: 'https://data.cityofnewyork.us/'}],
    coverage: [
      {source: 'HPD violations', status: 'ok', checkedAt: '2026-11-01', count: 1},
      {source: 'NYC 311 nearby noise', status: 'error', checkedAt: '2026-11-01', count: 0, message: 'Source request failed'},
    ],
  }}))
  await page.goto('/building/' + id)
  await page.evaluate(async () => {
    // @ts-expect-error Vite browser module.
    const {default: {createElement}} = await import('/node_modules/.vite/deps/react.js')
    // @ts-expect-error Vite browser module.
    const {default: {createRoot}} = await import('/node_modules/.vite/deps/react-dom_client.js')
    // @ts-expect-error Vite source module.
    const {default: App} = await import('/src/app/App.tsx')
    // @ts-expect-error Vite source module.
    const {createServices} = await import('/src/services/runtime.ts')
    const services = createServices({VITE_DATA_PROVIDER: 'api', VITE_API_BASE_URL: '/api'}, localStorage)
    const container = document.createElement('div'); document.body.replaceChildren(container)
    createRoot(container).render(createElement(App, {services}))
  })

  // Ungraded rows show record facts instead of a blank badge, with one note about grading.
  const grades = page.getByRole('region', {name: 'Building records'})
  await expect(grades.getByText('Categories show the records returned by each source.')).toBeVisible()
  await expect(grades.getByRole('img', {name: '1 record in the past year, not graded'}).first()).toBeVisible()
  await expect(grades.getByText('1 in the past year · 1 still open · latest Oct 1, 2026')).toBeVisible()
  await expect(grades.getByText('Nearby: 1 in the past year · latest Oct 20, 2026')).toBeVisible()
  await expect(grades.getByText('Not graded yet')).toHaveCount(0)
  // A passed inspection is not counted as a problem.
  await expect(grades.getByText('No problems found in 1 record')).toBeVisible()

  // "Open right now" lists unresolved problems and opens their records.
  const openNow = page.getByRole('group', {name: 'Open right now'})
  await expect(openNow.getByRole('button')).toHaveText(['1 open repair problem'])
  await openNow.getByRole('button', {name: '1 open repair problem'}).click()
  await expect(grades.getByRole('button', {name: /Repairs/})).toHaveAttribute('aria-expanded', 'true')

  // Problems per year: the open repair counts in the latest period, the passed inspection never does.
  const trends = page.getByRole('region', {name: 'Getting better or worse?'})
  await expect(trends.getByRole('row', {name: /Repairs/})).toContainText('001About the same')
  await expect(trends.getByRole('row', {name: /Rats & pests/})).toContainText('000None on record')

  // Who runs the building, from the HPD registration.
  const landlord = page.getByRole('region', {name: 'Who runs this building?'})
  await expect(landlord.getByText('TEST OWNER LLC')).toBeVisible()
  await expect(landlord.getByText('TEST MGMT CORP', {exact: true})).toBeVisible()
  await expect(landlord.getByText('Expired Sep 1, 2026')).toBeVisible()
  await expect(landlord).toContainText('Its other buildings average 16.5 open housing violations each (33 in total); this building has 4.')
  await expect(landlord.getByRole('listitem').first()).toHaveText('1 MAIN STREET, Bronx30 open violations')

  const records = page.getByRole('region', {name: 'Recent issue records'})
  await expect(records.getByRole('heading', {name: 'Repair the roof so that it will not leak'})).toBeVisible()
  await expect(records).not.toContainText('ADM CODE')
  // Nearby street noise stays out of the building's own list until asked for.
  await expect(records.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByText('2 recorded building issues')).toBeVisible()
  await page.getByRole('button', {name: 'Show 1 nearby complaint'}).click()
  await expect(records.getByRole('listitem')).toHaveCount(3)
  await expect(records.getByText('311 complaint · nearby')).toBeVisible()
  await page.getByRole('button', {name: 'Hide 1 nearby complaint'}).click()
  await expect(records.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByText('Nearby noise data is unavailable right now. Try again later.')).toBeVisible()
  await expect(page.getByText('No mapped issues for this filter.')).toHaveCount(0)
  await expect(page.getByRole('heading', {name: 'What changed?'})).toHaveCount(0)

  // Street View loads only when asked, without a Maps key, standing on the building's street and facing it.
  await page.route('https://www.google.com/maps/embed**', route => route.fulfill({contentType: 'text/html', body: '<p>panorama</p>'}))
  let viewpointRequests = 0
  await page.route('**/api/buildings/' + id + '/street-view', route => { viewpointRequests++; return route.fulfill({json: {lat: 40.6995, lng: -73.9001, heading: 23.4}}) })
  const imagery = page.getByRole('region', {name: 'Street-level view'})
  await expect(imagery.locator('iframe')).toHaveCount(0)
  expect(viewpointRequests).toBe(0)
  await imagery.getByRole('button', {name: 'Load Street View'}).click()
  await expect(imagery.locator('iframe')).toHaveAttribute('src', 'https://www.google.com/maps/embed?pb=!6m7!1m6!2m2!1d40.6995!2d-73.9001!3f23!4f0!5f1')
})

test('landlord panel keeps the owner when other buildings fail and says when there is no registration', async ({page}) => {
  const id = 'nyc-123456789012345678901234'
  let landlord: object = {registered: true, owner: {name: 'OWNER LLC', kind: 'company'}, portfolio: null, checkedAt: '2026-11-01T00:00:00Z', sources: []}
  await page.route('**/api/account', route => route.fulfill({status: 401, json: {error: {message: 'Sign in required'}}}))
  await page.route('**/api/ai/summary', route => route.fulfill({status: 503, json: {error: {message: 'Unavailable'}}}))
  await page.route('**/api/buildings/' + id + '/landlord', route => route.fulfill({json: landlord}))
  await page.route('**/api/buildings/' + id, route => route.fulfill({json: {
    identity: {id, address: 'Test building', borough: 'Queens', confidence: 'building', lat: 40.7, lng: -73.9},
    checkedAt: '2026-11-01', demo: false, scores: [], records: [], coverage: [],
  }}))
  const mount = async () => {
    await page.goto('/building/' + id)
    await page.evaluate(async () => {
      // @ts-expect-error Vite browser module.
      const {default: {createElement}} = await import('/node_modules/.vite/deps/react.js')
      // @ts-expect-error Vite browser module.
      const {default: {createRoot}} = await import('/node_modules/.vite/deps/react-dom_client.js')
      // @ts-expect-error Vite source module.
      const {default: App} = await import('/src/app/App.tsx')
      // @ts-expect-error Vite source module.
      const {createServices} = await import('/src/services/runtime.ts')
      const services = createServices({VITE_DATA_PROVIDER: 'api', VITE_API_BASE_URL: '/api'}, localStorage)
      const container = document.createElement('div'); document.body.replaceChildren(container)
      createRoot(container).render(createElement(App, {services}))
    })
  }
  await mount()
  const panel = page.getByRole('region', {name: 'Who runs this building?'})
  await expect(panel.getByText('OWNER LLC')).toBeVisible()
  await expect(panel.getByText("Couldn't load this company's other buildings right now.")).toBeVisible()

  landlord = {registered: false, checkedAt: '2026-11-01T00:00:00Z', sources: []}
  await mount()
  await expect(panel.getByText(/No HPD registration found/)).toBeVisible()
})

for (const [name, answers, src, calls] of [
  ['retries once when the street lookup fails, then stands on the street', [503, 200], 'https://www.google.com/maps/embed?pb=!6m7!1m6!2m2!1d40.6995!2d-73.9001!3f23!4f0!5f1', 2],
  ['falls back to the building point when the street lookup fails twice', [503, 503], 'https://www.google.com/maps/embed?pb=!6m6!1m5!2m2!1d40.7!2d-73.9!4f0!5f1', 2],
] as const) test('Street View ' + name, async ({page}) => {
  const id = 'nyc-123456789012345678901234'
  await page.route('**/api/account', route => route.fulfill({status: 401, json: {error: {message: 'Sign in required'}}}))
  await page.route('**/api/ai/summary', route => route.fulfill({status: 503, json: {error: {message: 'Unavailable'}}}))
  await page.route('**/api/buildings/' + id + '/landlord', route => route.fulfill({status: 503, json: {error: {message: 'Unavailable'}}}))
  let viewpointRequests = 0
  await page.route('**/api/buildings/' + id + '/street-view', route => answers[viewpointRequests++] === 200
    ? route.fulfill({json: {lat: 40.6995, lng: -73.9001, heading: 23.4}})
    : route.fulfill({status: 503, json: {error: {message: 'Unavailable'}}}))
  await page.route('https://www.google.com/maps/embed**', route => route.fulfill({contentType: 'text/html', body: '<p>panorama</p>'}))
  await page.route('**/api/buildings/' + id, route => route.fulfill({json: {
    identity: {id, address: 'Test building', borough: 'Queens', confidence: 'building', lat: 40.7, lng: -73.9},
    checkedAt: '2026-11-01', demo: false, scores: [], records: [], coverage: [],
  }}))
  await page.goto('/building/' + id)
  await page.evaluate(async () => {
    // @ts-expect-error Vite browser module.
    const {default: {createElement}} = await import('/node_modules/.vite/deps/react.js')
    // @ts-expect-error Vite browser module.
    const {default: {createRoot}} = await import('/node_modules/.vite/deps/react-dom_client.js')
    // @ts-expect-error Vite source module.
    const {default: App} = await import('/src/app/App.tsx')
    // @ts-expect-error Vite source module.
    const {createServices} = await import('/src/services/runtime.ts')
    const services = createServices({VITE_DATA_PROVIDER: 'api', VITE_API_BASE_URL: '/api'}, localStorage)
    const container = document.createElement('div'); document.body.replaceChildren(container)
    createRoot(container).render(createElement(App, {services}))
  })
  const imagery = page.getByRole('region', {name: 'Street-level view'})
  await imagery.getByRole('button', {name: 'Load Street View'}).click()
  await expect(imagery.locator('iframe')).toHaveAttribute('src', src)
  expect(viewpointRequests).toBe(calls)
})
