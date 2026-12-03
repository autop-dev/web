// Spec 039 US2: every link that leaves the console in a new tab carries the
// standard square-with-arrow marker and says where it goes; in-console links
// carry neither. Everything is stubbed at the network layer.

import { expect, type Locator, type Page, test } from '@playwright/test'

import {
  addEscalationTargets,
  addMixedJobs,
  LONG_TARGET_REPO,
  MARKDOWN_EXPLANATION,
  type MockApi,
  mockApi,
  PR_TARGET_TEXT,
  WS,
} from './support/mockApi'

const SIZES = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]
const GLYPH = 'svg.ext-link__glyph[aria-hidden="true"][focusable="false"]'
const GLYPH_PATHS = [
  'M15 3h6v6',
  'M10 14 21 3',
  'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
]

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

function seed(mock: MockApi): string {
  addEscalationTargets(mock)
  addMixedJobs(mock)
  const id = 'j-markdown'
  mock.jobs.push({ ...mock.jobs.find((j) => j.id === 'j-human'), id, state: 'failed' })
  mock.details[id] = { attempts: [mock.attempt(1, { result: MARKDOWN_EXPLANATION }, 'failed')] }
  return id
}

type Outbound = {
  href: string
  rel: string | null
  glyphs: number
  glyphLast: boolean
  label: string
  aria: string | null
  paths: string[]
}

/** Every new-tab anchor's destination, glyph count, whether the glyph follows
 * all of its visible text, its visible label (the text without the
 * screen-reader suffix) and any aria-label that replaces that label. */
const outbound = (page: Page) =>
  page.locator('a[target="_blank"]').evaluateAll((links, glyph) =>
    links.map((a) => {
      const hidden = (n: Node) => n.parentElement?.closest('.visually-hidden') !== null
      const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT)
      const texts: Text[] = []
      while (walker.nextNode()) if (!hidden(walker.currentNode)) texts.push(walker.currentNode as Text)
      const svg = a.querySelector('svg')
      const last = texts.at(-1)
      return {
        href: a.getAttribute('href') ?? '',
        rel: a.getAttribute('rel'),
        glyphs: a.querySelectorAll(glyph).length,
        glyphLast: !!svg && !!last && (last.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        label: texts.map((t) => t.data).join(''),
        aria: a.getAttribute('aria-label'),
        paths: [...(svg?.querySelectorAll('path') ?? [])].map((path) => path.getAttribute('d') ?? ''),
      }
    }),
  GLYPH)

const suffix = (href: string) => {
  const host = new URL(href).host
  return host === 'github.com' || host.endsWith('.github.com') ? ' (opens GitHub)' : ' (opens in a new tab)'
}

/** S2.1–S2.3 on the current page: marked outbound links, unmarked in-console links. */
async function expectMarked(page: Page, where: string): Promise<Outbound[]> {
  const links = await outbound(page)
  expect(links.length, `${where}: outbound links`).toBeGreaterThan(0)
  for (const [n, link] of links.entries()) {
    expect(link.rel, `${where} ${link.href}`).toBe('noopener noreferrer')
    expect(link.glyphs, `${where} ${link.href}`).toBe(1)
    expect(link.paths, `${where} ${link.href}`).toEqual(GLYPH_PATHS)
    expect(link.glyphLast, `${where} ${link.href}`).toBe(true)
    // A terse visible label (an uncovered coverage cell's ✗) is named by its
    // aria-label, which must still say where the link goes.
    if (link.aria) expect(link.aria.endsWith(suffix(link.href)), `${where} ${link.href}`).toBe(true)
    const name = link.aria ?? `${link.label.replace(/\s+/g, ' ').trim()}${suffix(link.href)}`
    await expect(page.locator('a[target="_blank"]').nth(n), where).toHaveAccessibleName(name)
  }
  await expect(page.locator('a:not([target="_blank"]) svg.ext-link__glyph')).toHaveCount(0)
  await expect(page.locator('a[href^="/"][target], a[href^="#"][target]')).toHaveCount(0)
  return links
}

/** S2.6: each visible marker sits on the line of its link's last visible character. */
const strayGlyphs = (page: Page) =>
  page.locator('a[target="_blank"]').evaluateAll((links) =>
    links.flatMap((a) => {
      const svg = a.querySelector('svg')!
      const box = svg.getBoundingClientRect()
      if (box.width === 0) return []
      const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT)
      let last: Text | null = null
      while (walker.nextNode()) {
        const node = walker.currentNode as Text
        if (node.parentElement?.closest('.visually-hidden') === null && node.data.trim()) last = node
      }
      if (!last) return []
      const end = last.data.trimEnd().length
      const range = document.createRange()
      range.setStart(last, end - 1)
      range.setEnd(last, end)
      const char = [...range.getClientRects()].at(-1)!
      const centre = (box.top + box.bottom) / 2
      return centre > char.top && centre < char.bottom ? [] : [a.getAttribute('href')]
    }),
  )

test.describe('US2 outbound links are marked', () => {
  test('S2.1–S2.3 Overview, Jobs, Projects and a project board', async ({ page }) => {
    const mock = await mockApi(page)
    seed(mock)

    await page.goto('/')
    const escalations = page.getByRole('region', { name: 'Open escalations', exact: true })
    await expect(escalations.getByRole('link', { name: `${PR_TARGET_TEXT} (opens GitHub)` })).toBeVisible()
    await expectMarked(page, '/')
    const nav = page.getByRole('navigation', { name: 'Main' }).getByRole('link')
    expect(await nav.count()).toBeGreaterThan(0)
    for (const link of await nav.all()) {
      await expect(link).not.toHaveAttribute('target')
      await expect(link.locator('svg.ext-link__glyph')).toHaveCount(0)
    }
    const human = page.getByRole('link', { name: 'Jobs needing a human' }).first()
    await expect(human).toBeVisible()
    await expect(human).not.toHaveAttribute('target')

    await page.goto('/jobs')
    await expect(page.getByRole('link', { name: `${LONG_TARGET_REPO}#1024 (opens GitHub)` })).toBeVisible()
    await expectMarked(page, '/jobs')

    await page.goto('/projects')
    const project = page.locator('main a[href="/projects/p-alpha"]')
    await expect(project).toBeVisible()
    await expect(project).not.toHaveAttribute('target')
    await expect(project.locator('svg')).toHaveCount(0)
    await page.goto('/orgs')
    await expect(page.getByRole('list', { name: 'Linked organisations' })).toBeVisible()
    await expectMarked(page, '/orgs')

    // The project opens on its work: queue rows link to GitHub.
    await page.goto('/projects/p-alpha')
    await expect(page.getByRole('region', { name: /^Queue/ }).getByRole('link', { name: 'acme/api#42 (opens GitHub)' })).toBeVisible()
    await expectMarked(page, '/projects/p-alpha')

    // Its facts (board, repositories) lead Settings.
    await page.goto('/projects/p-alpha/settings')
    await expect(page.getByRole('region', { name: 'Summary' }).getByRole('link', { name: /acme board #1/ })).toBeVisible()
    await expectMarked(page, '/projects/p-alpha/settings')

    await page.goto('/projects/p-alpha/board')
    const card = page.getByRole('link', { name: 'GitHub board (opens GitHub)', exact: true })
    await expect(card).toBeVisible()
    const board = await expectMarked(page, '/projects/p-alpha/board')
    expect(board.map((l) => l.href)).toEqual(
      expect.arrayContaining(['https://github.com/orgs/acme/projects/1', 'https://github.com/acme/api/issues/42']),
    )
    // The board's GitHub link now sits in the subtitle beside the board title.
    await expect(page.getByRole('link', { name: 'GitHub board (opens GitHub)', exact: true })).toBeVisible()
    const back = page.getByRole('link', { name: '← Projects', exact: true })
    await expect(back).toBeVisible()
    await expect(back).not.toHaveAttribute('target')
    await expect(back.locator('svg')).toHaveCount(0)

    await page.goto('/projects/p-alpha/settings')
    const identity = page.getByRole('form', { name: 'Commit identity and automation' })
    await expect(identity.getByRole('link', { name: 'autop-coder[bot] (opens GitHub)', exact: true })).toBeVisible()
    const settings = await expectMarked(page, '/projects/p-alpha/settings')
    expect(settings.map((l) => l.href)).toContain('https://github.com/apps/autop-coder')
  })

  test('S2.2 and S2.5 job outcome Markdown links and images', async ({ page }) => {
    const mock = await mockApi(page)
    const id = seed(mock)
    await page.goto(`/jobs/${id}`)
    const block = page.getByRole('region', { name: 'Outcome' }).getByTestId('outcome-text')
    await expect(block.locator('a')).toHaveCount(4)
    const links = await expectMarked(page, `/jobs/${id}`)
    expect(links.map((l) => l.href)).toEqual(
      expect.arrayContaining([
        'https://github.com/acme/api/pull/57',
        'https://ci.example.com/run/9',
        'https://example.com/d.png',
        'https://example.com/e.png',
      ]),
    )
    await expect(block.getByRole('link', { name: 'the pull request (opens GitHub)', exact: true })).toBeVisible()
    await expect(block.getByRole('link', { name: 'diagram (opens in a new tab)', exact: true })).toBeVisible()
    // javascript: and http: sources stay text, never anchors.
    for (const label of ['plain http', 'script link', 'pixel']) {
      await expect(block).toContainText(label)
      await expect(block.locator('a').filter({ hasText: label })).toHaveCount(0)
    }
    await expect(block.locator('a[href^="javascript:"], a[href^="http:"]')).toHaveCount(0)
  })

  test('S2.5 a linked image is one marked link', async ({ page }) => {
    const mock = await mockApi(page)
    const id = seed(mock)
    mock.details[id] = {
      attempts: [mock.attempt(1, { result: '[![diagram](https://a.example/image.png)](https://b.example)' }, 'failed')],
    }
    await page.goto(`/jobs/${id}`)
    const block = page.getByRole('region', { name: 'Outcome' }).getByTestId('outcome-text')
    await expect(block.locator('a')).toHaveCount(1)
    const link = block.getByRole('link', { name: 'diagram (opens in a new tab)', exact: true })
    await expect(link).toHaveAttribute('href', 'https://b.example/')
    await expect(link.locator('svg.ext-link__glyph')).toHaveCount(1)
    await expect(link.locator('.visually-hidden')).toHaveCount(1)
    await expect(block.locator('img, a[href="https://a.example/image.png"]')).toHaveCount(0)
    await expectMarked(page, `/jobs/${id}`)
  })

  test('S2.4 organisation guide and sign-in note', async ({ page }) => {
    await mockApi(page)
    await page.goto('/orgs')
    await page.getByRole('complementary', { name: 'Personal accounts' }).locator('summary').click()
    await page
      .getByRole('complementary', { name: 'Personal accounts' })
      .getByRole('link', { name: 'Why organisations, and how to move your repositories' })
      .click()
    await expect(page).toHaveURL(/\/guide\/organisations$/)
    await expect(page.getByRole('link', { name: 'Autop Coder (opens GitHub)', exact: true })).toBeVisible()
    const links = await expectMarked(page, '/guide/organisations')
    const hrefs = links.map((l) => l.href)
    for (const href of [
      'https://github.com/account/organizations/new',
      'https://github.com/apps/autop-coder/installations/new',
      'https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-personal-account-on-github/managing-your-personal-account/converting-a-user-into-an-organization',
      'https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-personal-account-on-github/managing-personal-account-settings/changing-your-github-username',
      'https://docs.github.com/en/repositories/creating-and-managing-repositories/transferring-a-repository',
    ]) {
      expect(hrefs).toContain(href)
    }
    await expect(page.getByRole('link', { name: 'Keep your current GitHub name' })).not.toHaveAttribute('target')

    await page.goto('/signin?waitlist=1&login=side-account')
    const note = page.getByTestId('signin-other-account')
    const signOut = note.getByRole('link', { name: 'github.com (opens GitHub)', exact: true })
    await expect(signOut).toHaveAttribute('href', 'https://github.com/logout')
    await expectMarked(page, '/signin')
  })

  for (const size of SIZES) {
    test(`S2.6 no overflow and the marker keeps to its last word at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size)
      const mock = await mockApi(page)
      seed(mock)

      await page.goto('/')
      const escalations = page.getByRole('region', { name: 'Open escalations', exact: true })
      await expect(escalations.getByRole('link', { name: `${LONG_TARGET_REPO}#4242 (opens GitHub)` })).toBeVisible()
      await expectMarked(page, '/')
      expect(await overflow(page), '/').toBe(0)
      expect(await strayGlyphs(page), '/').toEqual([])

      await page.goto('/jobs')
      await expect(page.getByRole('link', { name: `${LONG_TARGET_REPO}#1024 (opens GitHub)` })).toBeVisible()
      expect(await overflow(page), '/jobs').toBe(0)
      expect(await strayGlyphs(page), '/jobs').toEqual([])

      await page.goto('/orgs')
      await expect(page.getByRole('complementary', { name: 'Personal accounts' })).toBeVisible()
      await expect(page.getByRole('table', { name: 'Repository coverage by App' })).toHaveCount(0)
      expect(mock.requests.filter((request) => request.url.pathname.endsWith('/repos'))).toEqual([])
      await expectMarked(page, '/orgs')
      expect(await overflow(page), '/orgs').toBe(0)
      expect(await strayGlyphs(page), '/orgs').toEqual([])

      // Repository links now belong to the selected organisation detail.
      const releaseRepos = mock.hold(`GET /api/v1/workspaces/${WS}/orgs/800/repos`)
      await page.goto('/orgs/800')
      await expect(page.getByRole('table', { name: 'Repository coverage by App' })).toHaveCount(0)
      releaseRepos()
      const coverage = page.getByRole('region', { name: 'acme', exact: true })
        .getByRole('table', { name: 'Repository coverage by App' })
      await expect(coverage.getByRole('row')).toHaveCount(mock.repos[800].length + 1)
      for (const summary of await page.locator('main summary').all()) await summary.click()
      await expectMarked(page, '/orgs/800')
      expect(await overflow(page), '/orgs/800').toBe(0)
      expect(await strayGlyphs(page), '/orgs/800').toEqual([])
    })
  }

  test('the marker takes the link colour on hover and focus', async ({ page }) => {
    const mock = await mockApi(page)
    seed(mock)
    await page.goto('/')
    const link: Locator = page
      .getByRole('region', { name: 'Open escalations', exact: true })
      .getByRole('link', { name: `${PR_TARGET_TEXT} (opens GitHub)` })
    const colours = () =>
      link.evaluate((a) => [getComputedStyle(a).color, getComputedStyle(a.querySelector('svg')!).stroke])
    await link.hover()
    const [hover, hoverStroke] = await colours()
    expect(hoverStroke).toBe(hover)
    await link.focus()
    const [focus, focusStroke] = await colours()
    expect(focusStroke).toBe(focus)
  })
})
