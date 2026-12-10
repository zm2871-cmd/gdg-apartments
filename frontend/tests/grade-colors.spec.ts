import { expect, test, type Page } from '@playwright/test'

const colors = {
  A: ['rgb(20, 83, 45)', 'rgb(205, 238, 214)'],
  B: ['rgb(61, 90, 10)', 'rgb(228, 242, 189)'],
  C: ['rgb(107, 80, 0)', 'rgb(253, 238, 176)'],
  D: ['rgb(138, 58, 0)', 'rgb(253, 217, 184)'],
  F: ['rgb(142, 31, 26)', 'rgb(248, 207, 202)'],
}
async function checkBadges(page: Page) {
  const badges = page.locator('.grade-badge')
  expect(await badges.count()).toBeGreaterThan(0)
  for (const [letter, [foreground, background]] of Object.entries(colors)) {
    for (const badge of await page.locator(`.grade-${letter}`).all()) {
      await expect(badge).toHaveCSS('color', foreground)
      await expect(badge).toHaveCSS('background-color', background)
    }
  }
}
for (const width of [375, 1440]) test(`semantic grades stay consistent across pages at ${width}px`, async ({ page }) => {
  await page.setViewportSize({width, height: 950})
  await page.emulateMedia({reducedMotion: 'reduce'})
  await page.goto('/')
  // Main replaced the fictional homepage comparison with verified discovery scores.
  await expect(page.getByRole('table', {name: 'Featured discovery scores'})).toBeVisible()
  await expect(page.getByRole('table', {name: 'Sample comparison'})).toHaveCount(0)
  await page.goto('/building/example-street')
  await expect(page.getByRole('heading', {name: '123 Example Street'})).toBeVisible()
  await expect(page.locator('.grade-B').first()).toBeVisible()
  await checkBadges(page)
  await page.getByRole('button', {name: /Grade B Repairs/}).click()
  await expect(page.locator('.subcategory-list .grade-A')).toBeVisible()
  await checkBadges(page)
  await page.screenshot({path: `/tmp/nyc-insight-grades-report-${width}.png`, fullPage: true})
  await page.goto('/compare')
  await page.getByRole('button', {name: 'Compare two sample buildings'}).click()
  await expect(page.getByRole('heading', {name: '123 Example Street'})).toBeVisible()
  await expect(page.locator('.compare-building .grade-B').first()).toBeVisible()
  await checkBadges(page)
  await page.screenshot({path: `/tmp/nyc-insight-grades-compare-${width}.png`, fullPage: true})
})
