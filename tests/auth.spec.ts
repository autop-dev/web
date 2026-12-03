import { expect, test } from '@playwright/test'

import { API, CONSOLE, CSRF, mockApi } from './support/mockApi'
import { signOut } from './support/shell'

// Sign-in, session bootstrap and sign-out (decision D24).
test.describe('session', () => {
  test('signed-out visitors land on sign-in with a return path', async ({ page }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/projects/p-alpha')
    await expect(page).toHaveURL(/\/signin\?return_to=%2Fprojects%2Fp-alpha$/)
    const link = page.getByRole('link', { name: 'Sign in with GitHub' })
    await expect(link).toHaveAttribute(
      'href',
      `${API}/auth/github/start?return_to=%2Fprojects%2Fp-alpha`,
    )
    await expect(page.getByTestId('api-status')).toHaveText('API 0.5.0 ok')
  })

  for (const [code, text] of [
    ['denied', 'GitHub sign-in was cancelled'],
    ['state', 'expired or was opened in another browser'],
    ['github', 'GitHub did not complete the sign-in'],
    ['unavailable', 'Autop is temporarily unavailable'],
    ['bogus', 'Sign-in failed'],
  ]) {
    test(`explains sign-in error "${code}"`, async ({ page }) => {
      await mockApi(page, { signedIn: false })
      await page.goto(`/signin?error=${code}`)
      await expect(page.getByTestId('signin-error')).toContainText(text)
    })
  }

  test('tells a waitlisted visitor they are waiting, not failing', async ({ page }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/signin?waitlist=1')
    await expect(page.getByTestId('signin-waitlist')).toContainText("You’re on the waitlist")
    await expect(page.getByTestId('signin-error')).toHaveCount(0)
  })

  test('names the GitHub account that was waitlisted', async ({ page }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/signin?waitlist=1&login=side-account')
    await expect(page.getByTestId('signin-waitlist')).toContainText(
      'GitHub signed you in as side-account, which has no Autop account',
    )
    await expect(page.getByTestId('signin-other-account')).toContainText(
      'Meant to use a different GitHub account?',
    )
    await expect(page.getByTestId('signin-still-signed-in')).toHaveCount(0)
  })

  // A browser signed in to GitHub as another account is waitlisted while the
  // Autop session survives; the page must stay and say so, not bounce home.
  test('a waitlisted sign-in over a live session stays visible', async ({ page }) => {
    await mockApi(page)
    await page.goto('/signin?waitlist=1&login=side-account')
    await expect(page).toHaveURL(/\/signin\?waitlist=1/)
    await expect(page.getByTestId('signin-other-account')).toContainText('such as maria')
    const still = page.getByTestId('signin-still-signed-in')
    await expect(still).toContainText('still signed in to Autop as maria')
    await still.getByRole('link', { name: 'Back to the console' }).click()
    await expect(page).toHaveURL(/\/$/)
  })

  test('a failed sign-in over a live session stays visible', async ({ page }) => {
    await mockApi(page)
    await page.goto('/signin?error=github')
    await expect(page.getByTestId('signin-error')).toContainText('GitHub did not complete')
    await expect(page.getByTestId('signin-still-signed-in')).toBeVisible()
  })

  test('the sign-in page never offers an off-site return path', async ({ page }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/signin?return_to=//evil.example/x')
    await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute(
      'href',
      `${API}/auth/github/start?return_to=%2F`,
    )
  })

  test('degrades when the API is unreachable', async ({ page }) => {
    await page.route(`${API}/**`, (route) => route.abort())
    await page.goto('/signin')
    await expect(page.getByTestId('api-status')).toContainText('API unreachable')
    await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible()
  })

  test('a signed-in visitor is sent back from /signin to where they were going', async ({ page }) => {
    await mockApi(page)
    await page.goto('/signin?return_to=/runners')
    await expect(page).toHaveURL(/\/runners$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Runners' })).toBeVisible()
  })

  test('requests carry the session cookie and mutations the CSRF token', async ({ page, context }) => {
    // A cookie on the API host must ride along on the cross-origin fetches
    // (credentials: 'include'); the console itself never reads it.
    await context.addCookies([{ name: 'atc_session', value: 'cookie-value', domain: '127.0.0.1', path: '/' }])
    const mock = await mockApi(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
    const me = mock.requests.find((r) => r.url.pathname === '/api/v1/me')
    expect(me?.headers.cookie).toContain('atc_session=cookie-value')

    await signOut(page)
    await expect(page).toHaveURL(/\/signin\?signed_out=1$/)
    await expect(page.getByText('You are signed out.')).toBeVisible()
    const logout = mock.mutations().find((r) => r.url.pathname === '/api/v1/session/logout')
    expect(logout?.headers['x-csrf-token']).toBe(CSRF)
    expect(logout?.headers.cookie).toContain('atc_session=cookie-value')
    expect(logout?.headers.origin).toBe(CONSOLE)
  })

  test('the CSRF token is never written to browser storage', async ({ page }) => {
    await mockApi(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
    const stored = () => page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))
    expect(JSON.stringify(await stored())).not.toContain(CSRF)
    expect(await stored()).toEqual({ local: {}, session: {} })
    // A sidebar toggle stores only its own true/false (spec 024 US6).
    await page.getByRole('button', { name: 'Collapse menu' }).click()
    expect(JSON.stringify(await stored())).not.toContain(CSRF)
    expect(await stored()).toEqual({ local: { 'autop.sidebar.collapsed.v1': 'true' }, session: {} })
  })

  test('a 401 mid-session sends the user to sign-in', async ({ page }) => {
    const mock = await mockApi(page)
    // The heading renders before Overview's own loads finish; sign out only
    // once they are answered, or one of them takes the 401 instead of the click.
    const loaded = Promise.all(
      ['/orgs', '/projects', '/runners', '/escalations'].map((path) =>
        page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(path) && r.ok()),
      ),
    )
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
    await loaded
    // The compact list loads runners and projects independently. Let the
    // second 401 arrive after the first has already sent us to sign-in.
    const workspacePath = `/api/v1/workspaces/${mock.workspaces[0].id}`
    for (const resource of ['runners', 'projects']) {
      mock.failures[`GET ${workspacePath}/${resource}`] = { status: 401, detail: 'Session expired' }
    }
    const releaseProjects = mock.hold(`GET ${workspacePath}/projects`)
    const projectsRequested = page.waitForRequest((request) =>
      request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/projects'))
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Runners' }).click()
    await projectsRequested
    await expect(page).toHaveURL(/\/signin\?return_to=%2Frunners$/)
    const projectsAnswered = page.waitForResponse((response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/projects'))
    releaseProjects()
    const response = await projectsAnswered
    expect(response.status()).toBe(401)
    await response.finished()
    await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute(
      'href', `${API}/auth/github/start?return_to=%2Frunners`,
    )
    await expect(page).toHaveURL(/\/signin\?return_to=%2Frunners$/)
  })

  test('ux052_us32_s1 keeps guides public and preserves only a safe sign-in return', async ({ page }) => {
    await mockApi(page, { signedIn: false })

    await page.goto('/guide/organisations')
    await expect(page).toHaveURL(/\/guide\/organisations$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Why Autop needs a GitHub organisation',
    )
    await page.getByRole('link', { name: 'Collaboration guide' }).click()
    await expect(page).toHaveURL(/\/guide\/collaborate$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Working with the coder and reviewer',
    )

    await page.goto('/projects/p-alpha/work?view=queue')
    await expect(page).toHaveURL(
      /\/signin\?return_to=%2Fprojects%2Fp-alpha%2Fwork%3Fview%3Dqueue$/,
    )
    await expect(page.getByTestId('signin-return-summary')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute(
      'href',
      `${API}/auth/github/start?return_to=%2Fprojects%2Fp-alpha%2Fwork%3Fview%3Dqueue`,
    )

    for (const unsafe of [
      'https://evil.example/private',
      '//evil.example/private',
      '/\\evil.example/private',
      '/a/..//evil.example',
    ]) {
      await page.goto(`/signin?${new URLSearchParams({ return_to: unsafe })}`)
      await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute(
        'href',
        `${API}/auth/github/start?return_to=%2F`,
      )
      await expect(page.getByTestId('signin-return-summary')).toHaveCount(0)
    }
  })

  test('ux052_us32_s2 keeps session outcomes and copy failure visible without credentials', async ({ page }) => {
    await mockApi(page)

    await page.goto('/signin?error=github')
    await expect(page.getByTestId('signin-error')).toContainText('Sign-in did not finish')
    await expect(page.getByTestId('signin-error')).toContainText('GitHub did not complete')
    await expect(page.getByTestId('signin-still-signed-in')).toContainText(
      'still signed in to Autop as maria',
    )

    await page.goto('/signin?waitlist=1&login=side-account')
    await expect(page.getByTestId('signin-waitlist')).toContainText(
      'side-account, which has no Autop account',
    )
    await expect(page.getByTestId('signin-still-signed-in')).toBeVisible()

    await page.goto('/guide/collaborate')
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('clipboard unavailable')) },
      })
    })
    await page.getByRole('button', { name: 'Copy template' }).click()
    await expect(page.getByRole('button', { name: 'Copy failed' })).toBeVisible()
    await expect(page.getByText('Autop never asks you to paste GitHub credentials')).toBeVisible()
    await expect(page.locator('input, textarea')).toHaveCount(0)
    expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } })))
      .toEqual({ local: {}, session: {} })
  })

  test('ux052_us32_s3 keeps fallback and long guide content usable in accessibility modes', async ({ browser }) => {
    const modes = [
      { name: 'desktop reduced motion', viewport: { width: 1280, height: 900 }, scale: 1, media: { reducedMotion: 'reduce' as const } },
      { name: 'phone forced colors', viewport: { width: 390, height: 844 }, scale: 1, media: { forcedColors: 'active' as const } },
      { name: '200% zoom', viewport: { width: 640, height: 450 }, scale: 2, media: {} },
    ]

    for (const mode of modes) {
      const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: mode.scale })
      const page = await context.newPage()
      const origins = new Set<string>()
      page.on('request', (request) => origins.add(new URL(request.url()).origin))
      await page.emulateMedia(mode.media)
      await mockApi(page)

      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
      await page.evaluate(() => {
        history.pushState(null, '', '/unknown/recovery-path')
        dispatchEvent(new PopStateEvent('popstate'))
      })
      const fallbackHeading = page.getByRole('heading', { level: 1, name: 'Page not found' })
      await expect(fallbackHeading, mode.name).toBeFocused()
      await expect(page.locator('main h1'), mode.name).toHaveCount(1)
      await expect(page.getByRole('link', { name: 'Go to the overview' }), mode.name)
        .toHaveAttribute('href', '/')
      await page.keyboard.press('Tab')
      await expect(page.getByRole('link', { name: 'Go to the overview' }), mode.name).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page, mode.name).toHaveURL(/\/$/)
      await expect(page.getByRole('heading', { level: 1, name: 'Overview' }), mode.name).toBeFocused()

      await page.goto('/guide/organisations')
      await expect(page.locator('main h1'), mode.name).toHaveCount(1)
      await page.locator('pre.code').first().evaluate((element) => {
        element.textContent = `gh api repos/${'very-long-owner/'.repeat(12)}repository/transfer?${'permission=selected&'.repeat(12)}`
      })
      await page.locator('.guide a[target="_blank"]').first().evaluate((element) => {
        element.textContent = `https://github.com/${'very-long-organisation-name/'.repeat(12)}settings/installations`
      })
      const command = page.locator('pre.code').first()
      await command.focus()
      await expect(command, mode.name).toBeFocused()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        mode.name,
      ).toBeLessThanOrEqual(0)
      expect(await command.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), mode.name)
        .toBe(true)

      if ('reducedMotion' in mode.media) {
        expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), mode.name)
          .toBe(true)
      }
      if ('forcedColors' in mode.media) {
        expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches), mode.name)
          .toBe(true)
      }
      expect([...origins].every((origin) => origin === CONSOLE || origin === API), mode.name).toBe(true)
      await context.close()
    }
  })
})
