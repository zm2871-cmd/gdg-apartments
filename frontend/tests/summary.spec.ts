import {expect, test} from '@playwright/test'

async function mount(page: import('@playwright/test').Page, sample = false) {
  const id = 'nyc-123456789012345678901234'
  await page.route('**/api/account', route => route.fulfill({status: 401, json: {error: {message: 'Sign in required'}}}))
  await page.route('**/api/buildings/' + id, route => route.fulfill({json: {
    identity: {id, address: 'Test building', borough: 'Queens', confidence: 'building', lat: 40.7, lng: -73.9},
    checkedAt: '2026-01-01', demo: sample, scores: [], records: [], coverage: [],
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
}
test('shows shimmer, retries errors, labels fallback and safely renders plain text', async ({page}) => {
  let calls = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => {release = resolve})
  await page.route('**/api/ai/summary', async route => {
    expect(route.request().postDataJSON()).toEqual({buildingId: 'nyc-123456789012345678901234'})
    if (++calls === 1) { await gate; return route.fulfill({status: 503, json: {error: {message: 'Unavailable'}}}) }
    return route.fulfill({json: {summary: '<script>alert(1)</script> Recorded heat complaint.', fallback: true, checkedAt: '2026-01-01'}})
  })
  await mount(page)
  await expect(page.getByText('Generating summary…')).toBeVisible()
  release()
  await expect(page.locator('.glance').getByRole('alert')).toContainText('Summary unavailable')
  await page.getByRole('button', {name: 'Retry summary'}).click()
  await expect(page.getByText('Records summary · AI unavailable')).toBeVisible()
  await expect(page.locator('.glance script')).toHaveCount(0)
  await expect(page.getByText('<script>alert(1)</script> Recorded heat complaint.')).toBeVisible()
})
test('does not request an AI summary for a sample report', async ({page}) => {
  let calls = 0
  await page.route('**/api/ai/summary', route => {calls++; return route.abort()})
  await mount(page, true)
  await expect(page.getByText('Not enough data for a summary.')).toBeVisible()
  expect(calls).toBe(0)
})
