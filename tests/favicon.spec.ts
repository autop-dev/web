import { expect, type Page, test } from '@playwright/test'

import { mockApi } from './support/mockApi'

// The browser-tab icon: the ATC tower from autop-dev/control
// (assets/github-apps/tight/autop-atc.svg), gold on a charcoal field.
const GOLD = '#ebc077'
const CHARCOAL = '#121415'

async function iconLink(page: Page) {
  const link = page.locator('head link[rel="icon"]')
  await expect(link).toHaveCount(1)
  await expect(link).toHaveAttribute('type', 'image/svg+xml')
  // Root-absolute, so a deep route resolves it to the same file.
  await expect(link).toHaveAttribute('href', '/favicon.svg')
  return link.evaluate((el) => (el as HTMLLinkElement).href)
}

test.describe('favicon', () => {
  test('favicon uses the supplied ATC tower palette', async ({ page, request }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/signin')
    const href = await iconLink(page)

    // `request` has no cache, so this is what a first visit receives.
    const response = await request.get(href)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('image/svg+xml')
    const svg = await response.text()

    const root = await page.evaluate((text) => {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
      const el = doc.documentElement
      return {
        name: el.localName,
        namespace: el.namespaceURI,
        viewBox: el.getAttribute('viewBox'),
        parseError: doc.getElementsByTagName('parsererror').length,
      }
    }, svg)
    expect(root.parseError).toBe(0)
    expect(root.name).toBe('svg')
    expect(root.namespace).toBe('http://www.w3.org/2000/svg')
    const [, , width, height] = (root.viewBox ?? '').split(/[\s,]+/).map(Number)
    expect(width).toBeGreaterThan(0)
    expect(width).toBe(height)

    // Only the supplied gold and charcoal: no starter purple, no blue stand-in.
    const colours = new Set((svg.match(/#[0-9a-f]{3,8}\b/gi) ?? []).map((c) => c.toLowerCase()))
    expect([...colours].sort()).toEqual([CHARCOAL, GOLD])

    // Self-contained: nothing scripted, nothing fetched from elsewhere.
    expect(svg).not.toMatch(/<script|<foreignObject|\son[a-z]+\s*=/i)
    expect(svg.replaceAll('http://www.w3.org/', '')).not.toMatch(/https?:|url\(\s*['"]?(?!#)/i)
  })

  test('direct console routes retain the favicon on reload', async ({ page }) => {
    const routes = [
      { path: '/signin', heading: 'Autop', signedIn: false },
      { path: '/orgs', heading: 'Organisations', signedIn: true },
      { path: '/projects/p-alpha', heading: 'Alpha', signedIn: true },
    ]
    for (const route of routes) {
      await page.unrouteAll()
      await mockApi(page, { signedIn: route.signedIn })
      for (const load of ['open', 'reload']) {
        if (load === 'open') await page.goto(route.path)
        else await page.reload()
        await expect(page.getByRole('heading', { level: 1, name: route.heading })).toBeVisible()
        expect(new URL(page.url()).pathname).toBe(route.path)

        const href = await iconLink(page)
        expect(href).toBe(new URL('/favicon.svg', page.url()).href)
        // The browser can decode it as an image under the page's CSP.
        const decoded = await page.evaluate(async (src) => {
          const img = new Image()
          img.src = src
          await img.decode()
          return img.naturalWidth > 0 && img.naturalHeight > 0
        }, href)
        expect(decoded, `${route.path} (${load})`).toBe(true)
      }
    }
  })

  // The recognizability check is a human one: run with SCREENSHOTS=1 and
  // compare screenshots/favicon-<n>x<n>.png with the source artwork for the
  // antenna, the tower silhouette and the contrasting cabin. What is asserted
  // here is the floor under that review: at tab size the built icon still
  // paints a gold mark on a mostly charcoal field.
  for (const size of [16, 32]) {
    test(`favicon remains recognizable at 16px and 32px (${size}x${size})`, async ({ page }) => {
      await mockApi(page, { signedIn: false })
      await page.goto('/signin')
      const href = await iconLink(page)

      const share = await page.evaluate(
        async ({ src, size, gold, charcoal }) => {
          const img = new Image(size, size)
          img.src = src
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = size
          const ctx = canvas.getContext('2d')!
          ctx.drawImage(img, 0, 0, size, size)
          const { data } = ctx.getImageData(0, 0, size, size)
          const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
          const near = (i: number, [r, g, b]: number[]) =>
            data[i + 3] > 200 &&
            Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < 48
          let goldPixels = 0
          let charcoalPixels = 0
          for (let i = 0; i < data.length; i += 4) {
            if (near(i, rgb(gold))) goldPixels++
            else if (near(i, rgb(charcoal))) charcoalPixels++
          }
          // Left in the page for the capture below.
          img.id = 'favicon-capture'
          document.body.replaceChildren(img)
          return { gold: goldPixels / (size * size), charcoal: charcoalPixels / (size * size) }
        },
        { src: href, size, gold: GOLD, charcoal: CHARCOAL },
      )
      // Captured before the assertions so a failing icon is still on record.
      if (process.env.SCREENSHOTS) {
        await page.locator('#favicon-capture').screenshot({
          path: `screenshots/favicon-${size}x${size}.png`,
        })
      }
      expect(share.gold, 'gold tower pixels').toBeGreaterThan(0.08)
      expect(share.charcoal, 'charcoal field pixels').toBeGreaterThan(0.4)
    })
  }
})
