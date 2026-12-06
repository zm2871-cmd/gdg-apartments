import {expect, test} from '@playwright/test'
const ids = ['nyc-000000000000000000000001', 'nyc-000000000000000000000002']
function answer(mode = 'ai') {return {mode, status: 'ranked', rankedIds: [...ids].reverse(), summary: 'The comparison favors the building with less weighted heat burden.', buildings: [{id: ids[1], fit: mode === 'fallback' ? null : 'great', reasons: ['Less weighted heat burden.']}, {id: ids[0], fit: mode === 'fallback' ? null : 'poor', reasons: ['More weighted heat burden.']}], watchOuts: ['Check current repair conditions.'], dataGaps: ['Some sources are incomplete.'], checkedAt: '2026-12-04T00:00:00Z'}}
async function mount(page: import('@playwright/test').Page) {
  await page.goto('/')
  await page.evaluate(async ids => {
    // @ts-expect-error Vite browser module.
    const {default: React} = await import('/node_modules/.vite/deps/react.js')
    // @ts-expect-error Vite browser module.
    const {default: {createRoot}} = await import('/node_modules/.vite/deps/react-dom_client.js')
    // @ts-expect-error Vite source module.
    const {ShortlistAdvisor} = await import('/src/components/ShortlistAdvisor.tsx')
    // @ts-expect-error Vite source module.
    const {ApiClient, ApiHousingDataProvider} = await import('/src/services/api.ts')
    // @ts-expect-error Vite source module.
    const {defaultPreferences} = await import('/src/services/preferences.ts')
    const service = new ApiHousingDataProvider(new ApiClient('/api'))
    const send = service.explainShortlist.bind(service)
    const events = {aborts: 0}
    service.explainShortlist = (input: unknown, signal: AbortSignal) => {signal.addEventListener('abort', () => {events.aborts++}); return send(input, signal)}
    ;(window as unknown as {shortlistEvents: typeof events}).shortlistEvents = events
    function Harness() {
      const [revision, setRevision] = React.useState(0)
      const [removed, setRemoved] = React.useState(false)
      const [weight, setWeight] = React.useState(3)
      const [accountId, setAccountId] = React.useState('account-1')
      ;(window as unknown as {switchShortlistAccount: () => void}).switchShortlistAccount = () => setAccountId('account-2')
      const comparison = React.useMemo(() => ({reports: ids.slice(0, removed ? 1 : 2).map((id, index) => ({building: {id, address: index ? '2 Second Street' : '1 First Street', sample: false}, checkedAt: `2026-12-0${revision + 1}T00:00:00Z`})), weighted: [{id: ids[0], value: 1}, {id: ids[1], value: 0}], sharedCategories: ['heat'], missingCategories: [], scoreLabel: 'Relative points', method: 'relative_shortlist', details: {status: 'ranked', reason: 'Supplied ranking', categories: []}}), [revision, removed])
      const preferences = React.useMemo(() => ({...defaultPreferences(service.scoring), mode: 'semi', weights: {maintenance: 0, heat: weight, pests: 0, bedbugs: 0, noise: 0}}), [weight])
      return React.createElement('main', {className: 'container page'},
        React.createElement('button', {onClick: () => setRevision(revision + 1)}, 'Refresh shortlist'),
        React.createElement('button', {onClick: () => setWeight(weight === 3 ? 5 : 3)}, 'Change priorities'),
        React.createElement('button', {onClick: () => setRemoved(true)}, 'Remove a building'),
        React.createElement(ShortlistAdvisor, {comparison, preferences, service, accountId}))
    }
    const container = document.createElement('div'); document.body.replaceChildren(container)
    const root = createRoot(container); root.render(React.createElement(Harness))
    ;(window as unknown as {unmountShortlist: () => void}).unmountShortlist = () => root.unmount()
  }, ids)
  await page.getByRole('button', {name: 'Shortlist assistant', exact: true}).click()
}
test('renders ordered cards, fallback without badges, and server limit errors', async ({page}) => {
  let count = 0
  await page.route('**/api/ai/shortlist', route => {
    count++
    return route.fulfill(count === 3 ? {status: 429, json: {error: {message: "You've reached today's limit for shortlist answers. Try again tomorrow."}}} : {json: answer(count === 2 ? 'fallback' : 'ai')})
  })
  await mount(page)
  const button = page.getByRole('button', {name: 'Ask Hearthstone about this shortlist', exact: true})
  await button.click()
  await expect(page.locator('.shortlist-advice-card').first()).toContainText('2 Second Street')
  await expect(page.getByText('Great fit', {exact: true})).toBeVisible()
  await expect(page.getByRole('heading', {name: 'Watch outs'})).toBeVisible()
  await expect(page.getByText('AI-generated from public records.', {exact: false})).toBeVisible()
  await button.click()
  await expect(page.getByText('AI unavailable. Showing the ranking explanation.')).toBeVisible()
  await expect(page.locator('.shortlist-fit')).toHaveCount(0)
  await button.click()
  await expect(page.getByRole('alert')).toContainText('Try again tomorrow.')
})
test('clears old answers on situation, priority, and shortlist changes', async ({page}) => {
  await page.route('**/api/ai/shortlist', route => route.fulfill({json: answer()}))
  await mount(page)
  const button = page.getByRole('button', {name: 'Ask Hearthstone about this shortlist', exact: true})
  for (const action of ['situation', 'priorities', 'shortlist']) {
    await button.click(); await expect(page.locator('.shortlist-answer')).toBeVisible()
    if (action === 'situation') await page.getByRole('textbox').fill('Light sleeper')
    if (action === 'priorities') {
      await page.getByRole('button', {name: 'Close shortlist assistant'}).click()
      await expect(page.getByRole('dialog')).not.toBeVisible()
      await page.getByRole('button', {name: 'Change priorities'}).click()
      await page.getByRole('button', {name: 'Shortlist assistant', exact: true}).click()
    }
    if (action === 'shortlist') {
      await page.getByRole('button', {name: 'Close shortlist assistant'}).click()
      await expect(page.getByRole('dialog')).not.toBeVisible()
      await page.getByRole('button', {name: 'Refresh shortlist'}).click()
      await page.getByRole('button', {name: 'Shortlist assistant', exact: true}).click()
    }
    await expect(page.locator('.shortlist-answer')).toHaveCount(0)
  }
  await page.getByRole('button', {name: 'Close shortlist assistant'}).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  // Returning to previous inputs must not resurrect the earlier answer.
  await page.getByRole('button', {name: 'Change priorities'}).click()
  await expect(page.locator('.shortlist-answer')).toHaveCount(0)
  await page.getByRole('button', {name: 'Remove a building'}).click()
  await expect(page.getByRole('heading', {name: 'Shortlist assistant', exact: true})).toHaveCount(0)
})
test('shows skeletons, aborts pending requests, and ignores late replies', async ({page}) => {
  let release!: () => void
  const gate = new Promise<void>(resolve => {release = resolve})
  await page.route('**/api/ai/shortlist', async route => {await gate; await route.fulfill({json: answer()}).catch(() => {})})
  await mount(page)
  const button = page.getByRole('button', {name: 'Ask Hearthstone about this shortlist', exact: true})
  await button.click(); await expect(page.getByRole('status', {name: 'Preparing your shortlist answer'})).toBeVisible()
  await page.getByRole('textbox').fill('Work from home')
  await expect.poll(() => page.evaluate(() => (window as unknown as {shortlistEvents: {aborts: number}}).shortlistEvents.aborts)).toBe(1)
  release(); await expect(page.locator('.shortlist-answer')).toHaveCount(0)
  await button.click(); await expect(page.locator('.shortlist-answer')).toBeVisible()
})
test('aborts a pending request when unmounted', async ({page}) => {
  await page.route('**/api/ai/shortlist', () => {})
  await mount(page)
  await page.getByRole('button', {name: 'Ask Hearthstone about this shortlist', exact: true}).click()
  await page.evaluate(() => (window as unknown as {unmountShortlist: () => void}).unmountShortlist())
  await expect.poll(() => page.evaluate(() => (window as unknown as {shortlistEvents: {aborts: number}}).shortlistEvents.aborts)).toBe(1)
})
for (const width of [375, 1440]) test(`sample panel fits ${width}px and never calls the API`, async ({page}) => {
  await page.setViewportSize({width, height: 1000})
  let calls = 0
  await page.route('**/api/ai/shortlist', route => {calls++; return route.abort()})
  await page.goto('/compare')
  await page.getByRole('button', {name: 'Compare two sample buildings'}).click()
  await page.getByRole('button', {name: 'Shortlist assistant', exact: true}).click()
  await page.getByRole('button', {name: 'Ask Hearthstone about this shortlist', exact: true}).click()
  await expect(page.getByText('Example — not AI-generated.')).toBeVisible()
  await expect(page.locator('.shortlist-advice-card')).toHaveCount(2)
  await expect(page.getByRole('textbox', {name: 'Anything about your situation? (optional)'})).toHaveAttribute('maxlength', '300')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const cards = await page.locator('.shortlist-advice-card').all()
  const first = (await cards[0].boundingBox())!, second = (await cards[1].boundingBox())!
  expect(second.y > first.y).toBe(true)
  const drawer = (await page.getByRole('dialog').boundingBox())!
  expect(drawer.width).toBeLessThanOrEqual(Math.min(width, 500))
  expect(drawer.x + drawer.width).toBeLessThanOrEqual(width)
  expect(calls).toBe(0)
})

test('closes with Escape, restores focus, and preserves the draft and answer on reopen', async ({page}) => {
  await page.route('**/api/ai/shortlist', route => route.fulfill({json: answer()}))
  await mount(page)
  await page.getByRole('textbox').fill('Light sleeper')
  await page.getByRole('button', {name: 'Ask Hearthstone about this shortlist', exact: true}).click()
  await expect(page.locator('.shortlist-answer')).toBeVisible()
  await page.getByRole('textbox').press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(page.getByRole('button', {name: 'Shortlist assistant', exact: true})).toBeFocused()
  await page.getByRole('button', {name: 'Shortlist assistant', exact: true}).click()
  await expect(page.getByRole('textbox')).toHaveValue('Light sleeper')
  await expect(page.locator('.shortlist-answer')).toBeVisible()
})


test('account changes cancel pending work and clear the previous account draft and result', async ({page}) => {
  await page.route('**/api/ai/shortlist', () => {})
  await mount(page)
  await page.getByRole('textbox').fill('Previous account needs')
  await page.getByRole('button', {name: 'Ask Hearthstone about this shortlist', exact: true}).click()
  await expect(page.getByRole('status', {name: 'Preparing your shortlist answer'})).toBeVisible()
  await page.evaluate(() => (window as unknown as {switchShortlistAccount: () => void}).switchShortlistAccount())
  await expect(page.getByRole('textbox')).toHaveValue('')
  await expect(page.locator('.shortlist-answer')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as unknown as {shortlistEvents: {aborts: number}}).shortlistEvents.aborts)).toBe(1)
})
