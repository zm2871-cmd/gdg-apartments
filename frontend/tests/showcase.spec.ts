import { expect, test, type Locator } from '@playwright/test'

function pixels(canvas: Locator) { return canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL()) }
const firstDay = new Date('2026-12-04T00:00:00Z')

test('featured buildings rotate, switch without data requests, and disclose limited ratings', async ({ page }) => {
  await page.clock.setFixedTime(firstDay)
  const dataRequests: string[] = []
  page.on('request', request => { if (request.resourceType() === 'fetch' || request.resourceType() === 'xhr') dataRequests.push(request.url()) })
  await page.goto('/')
  const heading = page.getByRole('heading', { name: '4610 Center Boulevard' })
  await expect(heading).toBeVisible()
  await expect(page.getByText('Long Island City, Queens')).toBeVisible()
  const showcase = page.locator('.property-showcase')
  await expect(showcase.locator('.overall-rating-metrics')).toContainText('% confidence')
  const model = page.locator('.model-canvas')
  await expect(model).toBeVisible()
  const original = await pixels(model)
  await expect.poll(() => pixels(model)).not.toBe(original)
  await page.getByRole('button', { name: 'Pause showcase' }).click()
  const paused = await pixels(model)
  await page.waitForTimeout(100)
  expect(await pixels(model)).toBe(paused)
  await page.getByRole('button', { name: 'Play showcase' }).press('Enter')
  await expect.poll(() => pixels(model)).not.toBe(paused)
  await page.getByRole('button', { name: 'Pause showcase' }).click()
  const beforeManualTurn = await pixels(model)
  await page.getByRole('button', { name: 'Rotate model right' }).click()
  await expect.poll(() => pixels(model)).not.toBe(beforeManualTurn)
  await expect(heading).toBeVisible()
  await page.getByRole('button', { name: 'Next property' }).click()
  await expect(page.getByRole('heading', { name: '175 Kent Avenue' })).toBeVisible()
  await page.getByRole('button', { name: 'Next property' }).click()
  await expect(page.getByRole('heading', { name: '350 Grand Street' })).toBeVisible()
  await expect(showcase.locator('.overall-rating-metrics')).toContainText(/\d+% confidence/)
  expect(dataRequests).toEqual([])
})

test('the showcase works on mobile with reduced motion, touch drag and keyboard controls', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    await page.clock.setFixedTime(firstDay)
    const origin = test.info().project.use.baseURL!
    await page.goto(origin)
    const canvas = page.locator('.model-canvas')
    await canvas.scrollIntoViewIfNeeded()
    await expect(canvas).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pause showcase' })).toHaveCount(0)
    const before = await pixels(canvas)
    const bounds = (await canvas.boundingBox())!
    const cdp = await context.newCDPSession(page)
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 56 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => pixels(canvas)).not.toBe(before)
    const next = page.getByRole('button', { name: 'Next property' })
    await next.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: '175 Kent Avenue' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  } finally { await context.close() }
})

test('the featured property advances at midnight UTC and survives reload', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-04T23:50:00Z') })
  await page.goto('/')
  await expect(page.locator('.model-canvas')).toBeVisible()
  await page.clock.fastForward(5 * 60_000)
  await expect(page.getByRole('heading', { name: '4610 Center Boulevard' })).toBeVisible()
  await page.clock.fastForward(5 * 60_000)
  await expect(page.getByRole('heading', { name: '175 Kent Avenue' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '175 Kent Avenue' })).toBeVisible()
  await page.getByRole('button', { name: 'Pause showcase' }).click()
  await page.mouse.move(1, 1)
  await page.getByRole('heading', { name: '175 Kent Avenue' }).click()
  await page.clock.fastForward(86_400_000)
  await expect(page.getByRole('heading', { name: '175 Kent Avenue' })).toBeVisible()
})

test('a failed 3D bundle leaves the measured footprint and property information visible', async ({ page }) => {
  await page.clock.setFixedTime(firstDay)
  await page.route('**/property-model/PropertyModel.tsx', route => route.abort())
  await page.goto('/')
  await expect(page.locator('.model-poster-plan')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rotate model right' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Next property' }).click()
  await expect(page.getByRole('heading', { name: '175 Kent Avenue' })).toBeVisible()
  await expect(page.locator('.model-poster-plan')).toBeVisible()
})


test('footer sources link stays readable on hover', async ({ page }) => {
  await page.goto('/')
  const link = page.getByRole('link', { name: 'Sources and limitations' })
  await link.hover()
  await expect(link).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(link).toHaveCSS('text-decoration-line', 'underline')
})
