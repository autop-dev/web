import { expect, test } from '@playwright/test'

import { mockApi } from './support/mockApi'

for (const surface of [
  { path: '/projects/p-alpha/advanced', field: 'Configuration (JSON)', value: '{"local_browser_tab_draft": true}' },
  { path: '/projects/p-alpha/jobs', field: 'Issue number', value: '142', open: 'Implement issue' },
  { path: '/chat?project=p-alpha', field: 'Message', value: 'Keep this unsent task' },
]) {
  test(`browser tab return preserves mounted content and draft: ${surface.path}`, async ({ page }) => {
    await page.clock.install()
    const mock = await mockApi(page)
    await page.goto(surface.path)
    if (surface.open) await page.getByRole('button', { name: surface.open }).click()
    const field = page.getByLabel(surface.field, { exact: true })
    await field.fill(surface.value)
    await field.evaluate((element) => element.setAttribute('data-mount-proof', 'original'))
    await page.locator('main').evaluate((element) => element.scrollTo(0, 150))
    const scroll = await page.locator('main').evaluate((element) => element.scrollTop)
    const before = mock.requests.length
    const release = mock.hold('GET /api/v1/me')
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('blur'))
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
    await expect.poll(() => mock.requests.slice(before).filter(({ url }) => url.pathname === '/api/v1/me').length).toBe(1)
    await expect(field).toHaveAttribute('data-mount-proof', 'original')
    await expect(field).toHaveValue(surface.value)
    await expect(page.getByText('Checking workspace access…')).toHaveCount(0)
    release()
    await page.waitForLoadState('networkidle')
    await expect(field).toHaveAttribute('data-mount-proof', 'original')
    await expect(field).toHaveValue(surface.value)
    expect(await page.locator('main').evaluate((element) => element.scrollTop)).toBe(scroll)
    expect(mock.requests.slice(before).map(({ url }) => url.pathname)).toEqual(['/api/v1/me'])
  })
}
