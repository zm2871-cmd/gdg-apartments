import {expect, test} from '@playwright/test'

async function mount(page: import('@playwright/test').Page, sample = false) {
  await page.goto('/')
  await page.evaluate(async sample => {
    // @ts-expect-error Vite browser module.
    const {default: {createElement}} = await import('/node_modules/.vite/deps/react.js')
    // @ts-expect-error Vite browser module.
    const {default: {createRoot}} = await import('/node_modules/.vite/deps/react-dom_client.js')
    // @ts-expect-error Vite source module.
    const {AtAGlance} = await import('/src/components/AtAGlance.tsx')
    // @ts-expect-error Vite source module.
    const {WorkspaceProvider} = await import('/src/app/workspace.tsx')
    // @ts-expect-error Vite source module.
    const {createServices} = await import('/src/services/runtime.ts')
    // @ts-expect-error Vite source module.
    const {ApiClient, ApiHousingDataProvider} = await import('/src/services/api.ts')
    const services = createServices({VITE_DATA_PROVIDER: 'mock'}, localStorage)
    services.housing = new ApiHousingDataProvider(new ApiClient('/api'))
    const container = document.createElement('div'); document.body.replaceChildren(container)
    createRoot(container).render(createElement(WorkspaceProvider, {services}, createElement(AtAGlance, {report: {building: {id: 'nyc-123456789012345678901234', sample}, checkedAt: '2026-01-01', summary: 'Sample summary.'}})))
  }, sample)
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
  await expect(page.getByRole('alert')).toContainText('Summary unavailable')
  await page.getByRole('button', {name: 'Retry summary'}).click()
  await expect(page.getByText('Records summary · AI unavailable')).toBeVisible()
  await expect(page.locator('.glance script')).toHaveCount(0)
  await expect(page.getByText('<script>alert(1)</script> Recorded heat complaint.')).toBeVisible()
})
test('preserves sample summaries without making an AI request', async ({page}) => {
  let calls = 0
  await page.route('**/api/ai/summary', route => {calls++; return route.abort()})
  await mount(page, true)
  await expect(page.getByText('Sample summary.')).toBeVisible()
  expect(calls).toBe(0)
})
