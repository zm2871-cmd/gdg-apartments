import { expect, test } from '@playwright/test'

// Render the real panel and API adapter through Vite; no live Gemini requests.
async function mountPanel(page: import('@playwright/test').Page, sample = false) {
  await page.goto('/')
  await page.evaluate(async sample => {
    // @ts-expect-error Vite serves browser modules directly.
    const { default: { createElement } } = await import('/node_modules/.vite/deps/react.js')
    // @ts-expect-error Vite serves browser modules directly.
    const { default: { createRoot } } = await import('/node_modules/.vite/deps/react-dom_client.js')
    // @ts-expect-error Vite serves source modules directly.
    const { AssistantPanel } = await import('/src/components/AssistantPanel.tsx')
    // @ts-expect-error Vite serves source modules directly.
    const { ApiAssistantAdapter, ApiClient } = await import('/src/services/api.ts')
    const container = document.createElement('div')
    document.body.replaceChildren(container)
    const root = createRoot(container)
    root.render(createElement(AssistantPanel, {
      building: { id: 'canonical-building', address: 'Test building', borough: 'Brooklyn', sample },
      service: new ApiAssistantAdapter(new ApiClient('/api')),
    }))
    ;(window as unknown as { unmountAssistant: () => void }).unmountAssistant = () => root.unmount()
  }, sample)
  await page.getByRole('button', { name: 'Report assistant', exact: true }).click()
}

test('renders Markdown and fallback labels, limits questions, and displays server errors', async ({ page }) => {
  const requests: unknown[] = []
  let count = 0
  await page.route('**/api/ai/advice', route => {
    requests.push(route.request().postDataJSON())
    count++
    return route.fulfill({ json: count === 3 ? { error: { message: 'Please retry later.' } } : {
      answer: '**Heat records**\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert(1)) [external](https://example.com) ![pixel](https://example.com/pixel.png)',
      fallback: count === 2, buildingId: 'canonical-building', checkedAt: '2026-11-19T12:00:00Z',
    }, status: count === 3 ? 429 : 200 })
  })
  await mountPanel(page)
  await expect(page.getByText(/Questions are independent/)).toBeVisible()
  const field = page.getByRole('textbox')
  await expect(field).toHaveAttribute('maxlength', '2000')
  for (const text of ['First question', 'Second question', 'Third question']) {
    await field.fill(text)
    await page.getByRole('button', { name: 'Send question' }).click()
    if (text !== 'Third question') await expect(field).toHaveValue('')
  }
  await expect(page.getByRole('alert')).toHaveText('Please retry later.')
  await page.getByRole('button', { name: 'Close report assistant' }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(page.getByRole('button', { name: 'Report assistant', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Report assistant', exact: true }).click()
  await expect(field).toHaveValue('Third question')
  await expect(page.getByText('AI unavailable. Showing a records summary.')).toBeVisible()
  await expect(page.locator('.assistant-messages strong').filter({ hasText: 'Heat records' })).toHaveCount(2)
  await expect(page.locator('.assistant-messages script')).toHaveCount(0)
  await expect(page.locator('.assistant-messages a, .assistant-messages img')).toHaveCount(0)
  expect(requests).toEqual(['First question', 'Second question', 'Third question'].map(question => ({ buildingId: 'canonical-building', question })))
})

test('disables sample reports even with an enabled service', async ({ page }) => {
  await mountPanel(page, true)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByText(/unavailable for Test building/)).toBeVisible()
})

test('aborts pending requests when the panel unmounts', async ({ page }) => {
  await mountPanel(page)
  await page.evaluate(() => {
    window.fetch = (_url, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => {
        document.body.dataset.assistantAborted = 'true'
        reject(options.signal?.reason)
      })
    })
  })
  await page.getByRole('textbox').fill('Question')
  await page.getByRole('button', { name: 'Send question' }).click()
  await expect(page.getByRole('status', { name: 'Generating your answer', exact: true })).toBeVisible()
  await expect(page.locator('.assistant-generating .skeleton-block')).toHaveCount(3)
  await page.evaluate(() => (window as unknown as { unmountAssistant: () => void }).unmountAssistant())
  await expect(page.locator('body')).toHaveAttribute('data-assistant-aborted', 'true')
})


test('fits mobile screens and closes with Escape without losing a draft', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await mountPanel(page)
  await page.getByRole('textbox').fill('Keep this draft')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const bounds = await dialog.boundingBox()
  // Animated transforms can produce tiny fractional-pixel measurement differences.
  expect(Math.round(bounds!.width)).toBeLessThanOrEqual(375)
  await expect(page.getByRole('button', { name: 'Send question' })).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await page.getByRole('button', { name: 'Report assistant', exact: true }).click()
  await expect(page.getByRole('textbox')).toHaveValue('Keep this draft')
})


test('reveals parsed Markdown with stable formatting and respects manual scroll position', async ({ page }) => {
  await page.clock.install()
  const answer = '# Findings\n\n**Heat records** provide evidence.\n\n' +
    Array.from({ length: 25 }, (_, i) => `- **Record ${i + 1}:** Review the dated building records before deciding.\n`).join('') + '\nFinal sentence.'
  await page.route('**/api/ai/advice', route => route.fulfill({ json: {
    answer, fallback: false, buildingId: 'canonical-building', checkedAt: '2026-11-19T12:00:00Z',
  } }))
  await mountPanel(page)
  await page.getByRole('textbox').fill('Summarize the records')
  await page.getByRole('button', { name: 'Send question' }).click()
  await expect(page.locator('.assistant-messages > li')).toHaveCount(2)
  await page.clock.runFor(500)
  const response = page.locator('.assistant-messages > li').last().locator('.assistant-message-content')
  await expect(response.locator('h1')).toHaveText('Findings')
  await expect(response.locator('strong').first()).toHaveText('Heat records')
  const during = await response.locator('h1').evaluate(el => {
    const style = getComputedStyle(el)
    return { fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight }
  })
  expect(await response.innerText()).not.toContain('Final sentence.')
  expect(await response.innerText()).not.toContain('**')
  const area = page.locator('.assistant-conversation')
  await area.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')) })
  await page.clock.runFor(300)
  expect(await area.evaluate(el => el.scrollTop)).toBe(0)
  await page.getByRole('button', { name: 'Jump to latest' }).click()
  await page.clock.runFor(1000)
  await expect(response).toContainText('Final sentence.')
  expect(await response.locator('h1').evaluate(el => {
    const style = getComputedStyle(el)
    return { fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight }
  })).toEqual(during)
  expect(await area.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(4)
  await expect(page.locator('.assistant-messages')).toHaveAttribute('aria-busy', 'false')
})

test('shows complete answers immediately when reduced motion is requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/ai/advice', route => route.fulfill({ json: {
    answer: '**Complete answer**\n\n- A complete item.', fallback: true,
    buildingId: 'canonical-building', checkedAt: '2026-11-19T12:00:00Z',
  } }))
  await mountPanel(page)
  await page.getByRole('textbox').fill('Question')
  await page.getByRole('button', { name: 'Send question' }).click()
  await expect(page.locator('.assistant-message-content').last()).toContainText('A complete item.')
  await expect(page.locator('.assistant-messages')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByText('AI unavailable. Showing a records summary.')).toBeVisible()
})
