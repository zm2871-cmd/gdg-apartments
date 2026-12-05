import { expect, test } from '@playwright/test'

test('keeps the search and verified showcase visible with a comparison table', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-04T00:00:00Z'))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '4610 Center Boulevard' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Featured discovery scores' })).toHaveCount(1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const section = page.locator('.home-section').first()
  await section.scrollIntoViewIfNeeded()
  await expect(section).toHaveCSS('opacity', '1')
})

test('requires a unit selection and keeps gallery photos separated by unit', async ({ page }) => {
  const requested: string[] = []
  await page.route('https://licensed.example/**', route => {
    requested.push(route.request().url())
    return route.abort()
  })
  await page.goto('/')
  await page.evaluate(async () => {
    // @ts-expect-error Vite browser module.
    const { default: { createElement } } = await import('/node_modules/.vite/deps/react.js')
    // @ts-expect-error Vite browser module.
    const { default: { createRoot } } = await import('/node_modules/.vite/deps/react-dom_client.js')
    // @ts-expect-error Vite source module.
    const { InteriorGallery } = await import('/src/components/InteriorGallery.tsx')
    const host = document.createElement('div')
    document.body.replaceChildren(host)
    createRoot(host).render(createElement(InteriorGallery, { photos: ['4A', '4B'].map(unit => ({
      unit, buildingId: 'test-only', address: 'Test address', imageUrl: `https://licensed.example/${unit}.jpg`,
      listingUrl: 'https://licensed.example/listing', caption: `Unit ${unit} interior`, attribution: 'Test broker',
      license: 'Test license', kind: 'interior', authorized: true, verifiedMatch: true,
    })) }))
  })
  await expect(page.getByRole('img')).toHaveCount(0)
  await page.getByLabel('Choose a unit').selectOption('4A')
  await expect(page.locator('figcaption')).toContainText('Unit 4A')
  await expect(page.getByText('This photo could not be loaded.')).toBeVisible()
  expect(requested.every(url => url.endsWith('/4A.jpg'))).toBe(true)
  await page.getByLabel('Choose a unit').selectOption('4B')
  await expect(page.locator('figcaption')).toContainText('Unit 4B')
  await expect(page.locator('figcaption')).not.toContainText('Unit 4A')
})


test('homepage scroll motion keeps content visible and respects reduced motion', async ({ page }) => {
  await page.goto('/')
  const sections = page.locator('.home-reveal')
  await expect(sections).toHaveCount(2)
  const section = sections.last()
  await expect(section).toHaveCSS('opacity', '1')
  await section.scrollIntoViewIfNeeded()
  await expect(section).toHaveCSS('opacity', '1')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(section).toHaveCSS('animation-name', 'none')
})


test('the white-led landing layout fits mobile, tablet, and desktop screens', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.site-header .brand')).toHaveCSS('color', 'rgb(15, 31, 26)')
    await expect(page.locator('.hero-street')).toHaveCSS('opacity', '0.2')
    await expect(page.locator('.street-wall-shaded').first()).toHaveCSS('fill', 'rgb(118, 163, 149)')
    if (width === 375) await expect(page.getByRole('button', { name: 'Open navigation' })).toHaveCSS('color', 'rgb(6, 95, 70)')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})
