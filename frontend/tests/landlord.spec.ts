import { expect, test } from '@playwright/test'

test('report lists record-based landlord questions that can be copied and printed', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/building/example-street')
  const panel = page.getByRole('region', { name: 'Questions to ask the landlord' })
  await expect(panel.getByRole('listitem').first()).toContainText('open pest record from Sep 18, 2026')
  await expect(panel.getByText('Based on 1 open record from NYC Health')).toBeVisible()
  await expect(panel.getByRole('listitem')).toHaveCount(6)

  await panel.getByRole('button', { name: 'Copy' }).click()
  await expect(panel.getByRole('status')).toHaveText('Questions copied.')
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied.split('\n')[0]).toBe('Questions to ask the landlord: 123 Example Street')
  expect(copied).toContain('1. There is an open pest record')

  // Printing marks the page so only the questions print, then cleans up.
  await page.evaluate(() => { window.print = () => { (window as unknown as { printed: boolean }).printed = document.documentElement.classList.contains('printing-questions') } })
  await panel.getByRole('button', { name: 'Print' }).click()
  expect(await page.evaluate(() => (window as unknown as { printed: boolean }).printed)).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.locator('html')).not.toHaveClass(/printing-questions/)
})
