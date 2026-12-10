import { expect, test } from '@playwright/test'

test('guest Discovery preserves current rankings and priorities without a new search', async ({ page }) => {
  await page.goto('/discover')
  await expect(page.getByRole('heading', { name: 'Find NYC buildings that fit your priorities' })).toBeVisible()
  await page.getByRole('button', { name: 'Brooklyn', exact: true }).click()
  await page.getByRole('button', { name: 'Queens', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Brooklyn', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Queens', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'All NYC' }).click()
  await expect(page.locator('details.discovery-advanced')).not.toHaveAttribute('open')
  await page.getByText('Search options', { exact: true }).click()
  await expect(page.getByRole('radio', { name: /Quick Search/ })).toBeChecked()
  await page.getByRole('radio', { name: /Detailed Search/ }).check()
  await expect(page.getByRole('radio', { name: /Detailed Search/ })).toBeChecked()
  await page.getByRole('radio', { name: /Quick Search/ }).check()
  await page.getByText('Search options', { exact: true }).click()
  await page.getByRole('button', { name: 'Find my top 10 properties' }).click()
  await expect(page.getByRole('heading', { name: /matches/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: '123 Example Street' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit priorities' }).click()
  await page.getByRole('button', { name: 'Advanced', exact: true }).click()
  await page.getByLabel('Monthly budget').fill('1800')
  await expect(page.getByLabel('Maximum monthly rent')).toHaveValue('1800')
  await expect(page.getByRole('heading', { name: 'More buildings' })).toBeVisible()
  await page.getByText('Rating evidence and requirements', { exact: true }).first().click()
  await expect(page.getByText('Some preferences, including any rent limit, cannot be verified with available evidence.').first()).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Edit priorities' }).click()
  await expect(page.getByLabel('Maximum monthly rent')).toHaveValue('1800')
  await expect(page.getByRole('heading', { name: '123 Example Street' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page.getByRole('complementary', { name: 'Keep your priorities' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Compare', exact: true }).first().click()
  await page.getByRole('button', { name: 'View report' }).first().click()
  await expect(page.getByText('Rating priorities:', { exact: true })).toBeVisible()
  await expect(page.locator('.overall-rating-metrics').first()).toContainText('% confidence')
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /^Compare\b/ }).click()
  await expect(page.getByText('Rating priorities:', { exact: true })).toBeVisible()
  await expect(page.locator('.overall-rating-metrics').first()).toContainText('% confidence')
})

test('guest Map narrows the visible properties for a custom boundary', async ({ page }) => {
  await page.goto('/discover')
  await page.getByRole('link', { name: 'Select an area on the map' }).click()
  await expect(page.getByRole('heading', { name: 'Explore the map' })).toBeVisible()
  await expect(page.getByText('Move or zoom the map to frame the part of NYC you want to search.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Properties in view' })).toBeVisible()
  await page.goto('/map?bounds=-73.975,40.709,-73.949,40.726&selectArea=1')
  await page.getByRole('link', { name: 'Use visible map area' }).click()
  await expect(page.getByText('Map area selected')).toBeVisible()
  await page.getByRole('link', { name: 'Change map area' }).click()
  await expect(page.getByRole('heading', { name: '123 Example Street' })).toBeVisible()
  await page.getByRole('button', { name: '123 Example Street' }).click()
  await expect(page.getByRole('button', { name: '123 Example Street' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByText('Rating evidence', { exact: true }).click()
  await expect(page.getByText('Synthetic example', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  await page.getByLabel('Minimum confidence').selectOption('1')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeFocused()
  await expect(page.getByRole('heading', { name: 'No matching properties' })).toBeVisible()
})

test('the mobile results and property details remain available when tiles fail', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('https://tiles.openfreemap.org/**', route => route.abort())
  await page.goto('/map')
  await page.goto('/discover')
  await expect(page.getByRole('heading', { name: 'Find NYC buildings that fit your priorities' })).toBeVisible()
  await page.getByRole('button', { name: 'Find my top 10 properties' }).click()
  await expect(page.getByRole('heading', { name: '123 Example Street' })).toBeVisible()
  await page.goto('/map')
  await expect(page.getByRole('region', { name: 'NYC map', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry street map' })).toBeVisible({ timeout: 16_000 })
  await page.getByRole('button', { name: 'List view' }).click()
  const property = page.getByRole('button', { name: '123 Example Street' })
  await property.click()
  const sheet = page.getByRole('dialog', { name: 'Property details' })
  await expect(sheet.getByRole('link', { name: 'Open report' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(property).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('explicit guest transfer uses the account revision and exposes a cloud conflict', async ({ page }) => {
  const guest = { mode: 'advanced', weights: { transportation: 5 }, dealbreakers: { maxMonthlyRent: 1750 } }
  const cloud = { mode: 'default', dealbreakers: { maxMonthlyRent: 2300 } }
  const revision = 'e9a0e688-015b-4dec-83bf-f6bdc318e13f'
  const concurrent = { mode: 'default', dealbreakers: { maxMonthlyRent: 2450 } }
  const nextRevision = 'a7bbd914-f8e1-4058-b596-ae79317fd12a'
  const writes: unknown[] = []
  await page.addInitScript(value => localStorage.setItem('hearthstone:v1:discovery-priorities', JSON.stringify(value)), guest)
  await page.route('**/api/account', route => route.fulfill({ json: { id: 'verified-visitor', email: 'renter@example.com' } }))
  await page.route('**/api/saved', route => route.fulfill({ json: { buildings: [] } }))
  await page.route('**/api/discovery/areas', route => route.fulfill({ json: { areas: [] } }))
  await page.route('**/api/discovery/profile', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { preferences: cloud, revision } })
    writes.push(route.request().postDataJSON())
    return route.fulfill({ status: 409, json: { preferences: concurrent, revision: nextRevision } })
  })
  await page.goto('/discover')
  await expect(page.getByRole('heading', { name: 'Find NYC buildings that fit your priorities' })).toBeVisible()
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
  await expect(page.getByRole('complementary', { name: 'Transfer discovery priorities' })).toBeVisible()
  expect(writes).toHaveLength(0)
  await page.getByRole('button', { name: 'Use guest priorities' }).click()
  await expect(page.getByRole('complementary', { name: 'Resolve discovery priorities' })).toBeVisible()
  expect(writes).toEqual([{ preferences: guest, revision }])
  await page.getByRole('button', { name: 'Use account version' }).click()
  await page.getByRole('button', { name: 'Edit priorities' }).click()
  await expect(page.getByLabel('Maximum monthly rent')).toHaveValue('2450')
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('hearthstone:v1:discovery-priorities')!))).toEqual(guest)
})

test('API discovery shows real streamed evidence, supports cancellation, and keeps guest saves gated', async ({ page }) => {
  const id = 'nyc-' + 'a'.repeat(24)
  const observed = { score: 82, checkedAt: '2026-12-04T00:00:00.000Z', sources: ['NYC records'], confidence: .9, coverage: 1 }
  const keys = ['maintenance', 'health', 'safety', 'noise', 'transportation', 'convenience', 'affordability']
  const evidence = { categories: Object.fromEntries(keys.map(key => [key, observed])), warnings: [], criticalStatus: 'clear' }
  const stats = { eligible: 1, categories: Object.fromEntries(keys.map(key => [key, {
    eligible: 1, observed: 1, scoreSum: 82, coverageSum: 1, confidenceSum: .9, checkedAt: observed.checkedAt, sources: observed.sources,
  }])), subratings: {} }
  let requests = 0
  const queries: unknown[] = []
  await page.route('**/api/account', route => route.fulfill({ status: 401, json: { error: 'Sign in required' } }))
  await page.route('**/api/discovery/areas', route => route.fulfill({ json: { areas: [{ id: 'QN0101', label: 'Astoria', borough: 'Queens' }] } }))
  await page.route('**/api/discovery', async route => {
    const input = route.request().postDataJSON()
    queries.push(input)
    if (requests++ === 0) {
      await new Promise(resolve => setTimeout(resolve, 1200))
      await route.abort().catch(() => {})
      return
    }
    const events = [
      { type: 'candidate', candidate: { id, reportId: id, bbl: '4000000001', address: '24 Sample Avenue', borough: 'Queens', neighborhood: 'Astoria', lat: 40.76, lng: -73.93, evidence, availability: 'unknown' } },
      { type: 'progress', visited: 1, eligible: 1, requests: 1, exact: false },
      { type: 'area', area: { id: 'neighborhood:Astoria', label: 'Astoria', level: 'neighborhood', lat: 40.76, lng: -73.93, stats } },
      { type: 'done', visited: 1, eligible: 1, requests: 1, exact: false, reason: 'Search request budget reached' },
    ]
    await route.fulfill({ contentType: 'application/x-ndjson', body: events.map(event => JSON.stringify({ requestId: input.requestId, ...event })).join('\n') + '\n' })
  })
  await page.goto('/discover')
  await expect(page.getByRole('heading', { name: 'Find NYC buildings that fit your priorities' })).toBeVisible()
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
    const fetchResponse = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const response = await fetchResponse(input, init)
      if (!response.headers.get('content-type')?.includes('application/x-ndjson')) return response
      const lines = (await response.text()).trim().split('\n')
      const done = lines.pop()
      const encoder = new TextEncoder()
      return new Response(new ReadableStream({ start(controller) {
        controller.enqueue(encoder.encode(lines.join('\n') + '\n'))
        window.addEventListener('finish-discovery-fixture', () => {
          controller.enqueue(encoder.encode(done + '\n'))
          controller.close()
        }, { once: true })
      } }), { headers: response.headers })
    }
    createRoot(container).render(createElement(App, { services: createServices({ VITE_DATA_PROVIDER: 'api', VITE_API_BASE_URL: '/api' }, localStorage) }))
  })
  await page.getByRole('button', { name: 'Queens', exact: true }).click()
  await page.getByRole('button', { name: 'Brooklyn', exact: true }).click()
  await page.getByRole('combobox', { name: /Neighborhood/ }).fill('Ast')
  await page.getByRole('combobox', { name: /Neighborhood/ }).press('ArrowDown')
  await page.getByRole('combobox', { name: /Neighborhood/ }).press('Enter')
  await expect(page.getByText('Astoria · Queens')).toBeVisible()
  await page.getByRole('button', { name: 'Find my top 10 properties' }).click()
  await expect(page.getByRole('button', { name: 'Cancel search' })).toBeVisible()
  await expect(page.getByText('0 buildings evaluated')).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel search' }).click()
  await expect(page.getByRole('heading', { name: 'Search canceled' })).toBeVisible()
  await page.getByRole('button', { name: 'Find my top 10 properties' }).click()
  await expect(page.getByRole('heading', { name: '24 Sample Avenue' })).toBeVisible()
  await expect(page.getByText('1 building evaluated · 1 with an evidence-based rating')).toBeVisible()
  await expect(page.getByText('Astoria', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('82/100', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Searching NYC buildings' })).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('finish-discovery-fixture')))
  await expect(page.getByRole('heading', { name: 'Search finished' })).toBeVisible()
  await expect(page.getByText('Search limit reached.', { exact: false })).toBeVisible()
  await expect(page.getByText('Search coverage is partial; more buildings may qualify.', { exact: false })).toBeVisible()
  expect(queries).toHaveLength(2)
  expect(queries[1]).toMatchObject({ scope: { boroughs: ['Brooklyn', 'Queens'], neighborhood: 'QN0101' }, mode: 'quick' })
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove from compare' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Save to your account' })).toBeVisible()
})

test('a verified account can save a discovered building', async ({ page }) => {
  const id = 'nyc-' + 'b'.repeat(24)
  const writes: unknown[] = []
  const observed = { score: 88, checkedAt: '2026-12-04T00:00:00.000Z', sources: ['NYC records'], confidence: .9, coverage: 1 }
  const categories = Object.fromEntries(['maintenance', 'health', 'safety', 'noise', 'transportation', 'convenience', 'affordability'].map(key => [key, observed]))
  await page.route('**/api/account', route => route.fulfill({ json: { id: 'verified-visitor', email: 'renter@example.com' } }))
  await page.route('**/api/saved', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { buildings: [] } })
    writes.push(route.request().postDataJSON())
    return route.fulfill({ json: { saved: true } })
  })
  await page.route('**/api/discovery/profile', route => route.fulfill({ json: { preferences: { mode: 'default' }, revision: 'b903f7d9-c4f8-42ea-9d60-18f8a6176821' } }))
  await page.route('**/api/discovery/areas', route => route.fulfill({ json: { areas: [] } }))
  await page.route('**/api/discovery', route => {
    const requestId = route.request().postDataJSON().requestId
    const events = [
      { requestId, type: 'candidate', candidate: { id, reportId: id, bbl: '4000000002', address: '42 Sample Road', borough: 'Queens', neighborhood: 'Astoria', lat: 40.76, lng: -73.93, evidence: { categories, warnings: [], criticalStatus: 'clear' }, availability: 'unknown' } },
      { requestId, type: 'done', visited: 1, eligible: 1, requests: 1, exact: false, reason: 'Candidate sample scanned' },
    ]
    return route.fulfill({ contentType: 'application/x-ndjson', body: events.map(event => JSON.stringify(event)).join('\n') + '\n' })
  })
  await page.goto('/discover')
  await expect(page.getByRole('heading', { name: 'Find NYC buildings that fit your priorities' })).toBeVisible()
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
    createRoot(container).render(createElement(App, { services: createServices({ VITE_DATA_PROVIDER: 'api', VITE_API_BASE_URL: '/api' }, localStorage) }))
  })
  await page.getByRole('button', { name: 'Find my top 10 properties' }).click()
  await expect(page.getByRole('heading', { name: '42 Sample Road' })).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible()
  expect(writes).toEqual([{ kind: 'building', ids: [id] }])
  await expect(page.getByRole('dialog', { name: 'Save to your account' })).toHaveCount(0)
})

test('tablet Discover remains usable with reduced motion and keyboard controls', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/discover')
  await expect(page.getByRole('heading', { name: 'Find NYC buildings that fit your priorities' })).toBeVisible()
  await page.getByRole('button', { name: 'Brooklyn', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Brooklyn', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Edit priorities' }).click()
  await expect(page.locator('#preferences')).toHaveAttribute('open')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(768)
})
