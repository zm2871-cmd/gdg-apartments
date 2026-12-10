import { expect, test } from '@playwright/test'

const first = 'nyc-000000000000000000000001'
const second = 'nyc-000000000000000000000002'
const checkedAt = '2026-11-19T12:00:00.000Z'
const weights = { maintenance: 0, heat: 5, pests: 0, bedbugs: 0, noise: 0 }

function report(id: string) {
  return {
    identity: { id, address: id === first ? '1 First Street, Brooklyn, NY' : '2 Second Street, Brooklyn, NY',
      borough: 'Brooklyn', lat: 40.71, lng: -73.9, confidence: 'building', lotUnits: 20 },
    checkedAt, demo: false,
    records: id === first ? [{ id: 'violations:heat-1', source: 'HPD violations', category: 'heat',
      kind: 'violation', scope: 'building', date: checkedAt, status: 'Open',
      description: 'Heat violation reported', url: 'https://data.cityofnewyork.us/d/wvxf-dwi5' }] : [],
    coverage: [{ source: 'HPD violations', status: 'ok', checkedAt, count: id === first ? 1 : 0 }],
    scores: [],
  }
}

test('ranks selected saved buildings and shows the records behind the order', async ({ page }) => {
  const requests: unknown[] = []
  await page.route('**/api/account', route => route.fulfill({ json: { id: 'verified-visitor', email: 'renter@example.com', preferences: weights } }))
  await page.route('**/api/discovery/profile', route => route.fulfill({ json: { preferences: null, revision: null } }))
  const comparisonId = 'saved-shortlist'
  let saved = false
  await page.route('**/api/saved', route => {
    const request = route.request()
    if (request.method() === 'POST') {
      expect(request.postDataJSON()).toMatchObject({ kind: 'comparison', ids: [first, second], operation: expect.any(String) })
      saved = true
      return route.fulfill({ json: { saved: true } })
    }
    if (request.method() === 'DELETE') {
      expect(request.postDataJSON()).toEqual({ kind: 'comparison', id: comparisonId })
      saved = false
      return route.fulfill({ json: { deleted: true } })
    }
    return route.fulfill({ json: {
      buildings: [{ building_id: first }, { building_id: second }],
      comparisons: saved ? [{ id: comparisonId, name: 'My shortlist', building_ids: [first, second] }] : [],
    } })
  })
  await page.route('**/api/buildings/*', route => route.fulfill({ json: report(decodeURIComponent(route.request().url().split('/').at(-1)!)) }))
  await page.route('**/api/compare', route => {
    requests.push(route.request().postDataJSON())
    return route.fulfill({ json: {
      reports: [report(first), report(second)], common: ['heat'], missing: ['maintenance', 'pests', 'bedbugs', 'noise'],
      ranked: [{ id: first, value: 1, grade: 'F' }, { id: second, value: 0, grade: 'A' }], method: 'relative_shortlist',
      details: { status: 'ranked', reason: 'Relative order uses comparable official records.', categories: [{
        category: 'heat', comparable: true, reason: null, sources: ['HPD violations'], measure: 'per_100_units',
        values: [{ id: first, burden: 2, evidenceIds: ['violations:heat-1'], share: 1, grade: 'F' },
          { id: second, burden: 0, evidenceIds: [], share: 0, grade: 'A' }],
      }, {
        category: 'pests', comparable: true, close: true, reason: 'About the same across this shortlist.', sources: ['HPD violations'],
        measure: 'per_100_units', values: [{ id: first, burden: .2, evidenceIds: [], share: null, grade: null },
          { id: second, burden: 0, evidenceIds: [], share: null, grade: null }],
      }] },
    } })
  })
  await page.goto('/compare')
  await page.evaluate(async () => {
    // @ts-expect-error Vite serves browser modules directly.
    const { default: { createElement } } = await import('/node_modules/.vite/deps/react.js')
    // @ts-expect-error Vite serves browser modules directly.
    const { default: { createRoot } } = await import('/node_modules/.vite/deps/react-dom_client.js')
    // @ts-expect-error Vite serves source modules directly.
    const { default: App } = await import('/src/app/App.tsx')
    // @ts-expect-error Vite serves source modules directly.
    const { createServices } = await import('/src/services/runtime.ts')
    const container = document.createElement('div')
    document.body.replaceChildren(container)
    createRoot(container).render(createElement(App, {
      services: createServices({ VITE_DATA_PROVIDER: 'api', VITE_API_BASE_URL: '/api' }, localStorage),
    }))
  })
  await expect(page.getByRole('heading', { name: 'Compare buildings' })).toBeVisible()
  await page.getByRole('button', { name: '1 First Street' }).click()
  await page.getByRole('button', { name: '2 Second Street' }).click()
  const summary = page.locator('.compare-summary')
  await expect(summary.getByRole('heading', { name: 'Record-by-record comparison' })).toBeVisible()
  await expect(summary.getByText('Compared: Heat & hot water.')).toBeVisible()
  await expect(summary.getByText(/Left out:.*Nearby noise/)).toBeVisible()
  await expect(summary.locator('ol li').first()).toContainText('2 Second Street')
  await expect(summary.locator('.grade-legend')).toContainText('An F is not a citywide grade.')
  // Grade colors are shared by the legend and live ranking cards.
  for (const [letter, foreground, background] of [
    ['A', 'rgb(20, 83, 45)', 'rgb(205, 238, 214)'],
    ['B', 'rgb(61, 90, 10)', 'rgb(228, 242, 189)'],
    ['C', 'rgb(107, 80, 0)', 'rgb(253, 238, 176)'],
    ['D', 'rgb(138, 58, 0)', 'rgb(253, 217, 184)'],
    ['F', 'rgb(142, 31, 26)', 'rgb(248, 207, 202)'],
  ]) {
    for (const badge of await page.locator(`.grade-${letter}`).all()) {
      await expect(badge).toHaveCSS('color', foreground)
      await expect(badge).toHaveCSS('background-color', background)
    }
  }

  const [firstCard, secondCard] = [page.locator('.compare-building').filter({ hasText: '1 First Street' }), page.locator('.compare-building').filter({ hasText: '2 Second Street' })]
  for (const [card, grade] of [[firstCard, 'F'], [secondCard, 'A']] as const) {
    await expect(card.locator('div', { hasText: 'Shortlist grade' }).getByRole('img', { name: 'Grade ' + grade })).toBeVisible()
    await expect(card.locator('div', { hasText: 'Heat & hot water' }).last().getByRole('img', { name: 'Grade ' + grade })).toBeVisible()
    await expect(card.locator('div', { hasText: 'Pests' }).last()).toContainText('About the same')
    await expect(card.locator('div', { hasText: 'Bedbugs' }).last()).toContainText('Not compared')
  }
  await summary.getByText('Ranking details').click()
  await expect(summary.getByText('Heat violation reported')).toBeVisible()
  await expect(summary.getByRole('link', { name: 'HPD violations' })).toHaveAttribute('href', 'https://data.cityofnewyork.us/d/wvxf-dwi5')
  await expect(summary.getByText('100% of your priority weight could be compared', { exact: false })).toBeVisible()
  expect(requests).toEqual([{ ids: [first, second] }])
  await page.getByRole('button', { name: 'Save comparison' }).click()
  await expect(page.getByText('Comparison saved.')).toBeVisible()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Saved', exact: true }).click()
  await expect(page.getByRole('link', { name: 'My shortlist' })).toHaveAttribute('href', '/compare?ids=' + first + '%2C' + second)
  await page.getByRole('button', { name: 'Remove comparison' }).click()
  await expect(page.getByRole('link', { name: 'My shortlist' })).toHaveCount(0)
  expect(saved).toBe(false)
})
