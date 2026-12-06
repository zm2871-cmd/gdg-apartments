import {expect, test} from '@playwright/test'

// A live (non-sample) report shaped like real API data: raw city text and a failed noise source.
test('live report shows readable building records first, says when noise data failed and hides the empty change box', async ({page}) => {
  const id = 'nyc-123456789012345678901234'
  await page.route('**/api/account', route => route.fulfill({status: 401, json: {error: {message: 'Sign in required'}}}))
  await page.route('**/api/ai/summary', route => route.fulfill({status: 503, json: {error: {message: 'Unavailable'}}}))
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
  const grades = page.getByRole('region', {name: 'Building grades'})
  await expect(grades.getByText('Letter grades need a citywide comparison')).toBeVisible()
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
})
