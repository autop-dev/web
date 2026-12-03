import { expect, test } from '@playwright/test'

import { addOrgProjectFixtures, addSharedWorkspace, CSRF, mockApi, SHARED_WS, WS } from './support/mockApi'
import { selectWorkspace } from './support/shell'

test.describe('organisations', () => {
  test('org_compact_summary contains only organisation identity and status', async ({ page }) => {
    const mock = await mockApi(page)
    ;(mock.orgs[1] as { role: string }).role = 'member'
    await page.goto('/orgs')
    const list = page.getByRole('list', { name: 'Linked organisations' })
    await expect(list.getByRole('link')).toHaveCount(2)
    await expect(list.getByRole('link').first()).toContainText(/acme.*ready.*You are an owner/)
    await expect(list.getByRole('link').nth(1)).toContainText(/setup needed.*You are not an owner/)
    await expect(list.getByRole('table')).toHaveCount(0)
    await expect(list.getByRole('combobox')).toHaveCount(0)
    await expect(list.getByRole('button')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Verify ownership|Unlink/ })).toHaveCount(0)
  })

  test('org_row_detail_navigation supports keyboard history and touch', async ({ page, browser }) => {
    const mock = await mockApi(page)
    addOrgProjectFixtures(mock)
    await page.goto('/orgs')
    const acme = page.getByRole('link', { name: /acme ready You are an owner/ })
    await acme.click({ position: { x: 8, y: 8 } })
    await expect(page).toHaveURL(/\/orgs\/800$/)
    await expect(page.getByRole('region', { name: 'acme', exact: true })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/orgs$/)

    const labs = page.getByRole('link', { name: /acme-labs setup needed/ })
    await acme.focus()
    await expect(acme).toHaveCSS('outline-width', '3px')
    await page.keyboard.press('Tab')
    await expect(labs).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/orgs\/801$/)
    await page.goBack()
    await expect(page).toHaveURL(/\/orgs$/)

    await page.goto('/orgs/800')
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'acme' })).toBeVisible()
    await page.evaluate(() => {
      history.pushState(null, '', '/orgs/801')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page.getByRole('heading', { level: 1, name: 'acme-labs' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'acme', exact: true })).toHaveCount(0)
    await page.locator('.back-link').click()
    await expect(page).toHaveURL(/\/orgs$/)
    expect(mock.mutations()).toEqual([])

    const touch = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
    })
    const touchPage = await touch.newPage()
    const touchMock = await mockApi(touchPage)
    await touchPage.goto('/orgs')
    await touchPage.getByRole('link', { name: /acme-labs setup needed/ }).tap()
    await expect(touchPage).toHaveURL(/\/orgs\/801$/)
    await expect(touchPage.getByRole('heading', { level: 1, name: 'acme-labs' })).toBeVisible()
    expect(touchMock.mutations()).toEqual([])
    await touch.close()

    await expect(page.locator('a button, a select, button a, select a')).toHaveCount(0)
  })

  test('organisations and projects have separate pages and navigation', async ({ page }) => {
    const mock = await mockApi(page)
    addOrgProjectFixtures(mock)
    await page.goto('/orgs')
    const orgs = page.getByRole('list', { name: 'Linked organisations' })
    await expect(orgs.getByRole('link')).toHaveCount(2)
    await expect(orgs.getByText(/Alpha|Beta|No projects yet/)).toHaveCount(0)
    const nav = page.getByRole('navigation', { name: 'Main' })
    await expect(nav.getByRole('link', { name: 'Organisations' })).toHaveAttribute('aria-current', 'page')
    await nav.getByRole('link', { name: 'Projects', exact: true }).click()
    await expect(page).toHaveURL('/projects')
    await expect(nav.getByRole('link', { name: 'Projects', exact: true })).toHaveAttribute('aria-current', 'page')
    const projects = page.getByRole('list', { name: 'Projects', exact: true })
    await expect(projects.getByRole('link', { name: /Alpha active/ })).toBeVisible()
    const beta = projects.getByRole('link', { name: /Beta paused/ })
    await beta.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/projects/p-beta')
    await expect(page.locator('.back-link')).toHaveAttribute('href', '/projects')
    await nav.getByRole('link', { name: 'Organisations' }).click()
    await orgs.getByRole('link').first().click()
    await expect(page).toHaveURL('/orgs/800')
    await expect(page.locator('.back-link')).toHaveAttribute('href', '/orgs')
    expect(mock.mutations()).toEqual([])
  })

  test('orgs_actions_are_organisation_only', async ({ page }) => {
    const mock = await mockApi(page)
    addSharedWorkspace(mock)
    await page.goto('/orgs')

    const actions = page.locator('.page-header__actions')
    await expect(actions.getByRole('link')).toHaveText(['Link another organisation'])
    await expect(page.getByRole('link', { name: 'New project' })).toHaveCount(0)

    await selectWorkspace(page, SHARED_WS)
    await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Organisations' }).click()
    await expect(page.getByRole('link', { name: 'New project' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Link another organisation' })).toHaveCount(0)
    expect(mock.mutations()).toEqual([])
  })

  test('organisation collection works independently of the projects API', async ({ page }) => {
    const mock = await mockApi(page)
    const projectsPath = `/api/v1/workspaces/${WS}/projects`
    mock.failures[`GET ${projectsPath}`] = { status: 503, detail: 'project source unavailable' }
    await page.goto('/orgs')
    const rows = page.locator('.org-list__link')
    await expect(rows).toHaveCount(2)
    await rows.first().click()
    await expect(page.getByRole('heading', { level: 1, name: 'acme' })).toBeVisible()
    await page.goBack()
    await expect(rows).toHaveCount(2)
    await expect(page.getByText(/Loading Projects|project source unavailable/)).toHaveCount(0)
    expect(mock.requests.filter((request) => request.url.pathname === projectsPath)).toEqual([])
    expect(mock.mutations()).toEqual([])
  })

  test('organisation names and status fit desktop and mobile cards', async ({ page }) => {
    const mock = await mockApi(page)
    ;(mock.orgs[0] as { login: string }).login =
      'acme-with-an-extraordinarily-long-unbroken-organisation-name'
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.goto('/orgs')
      const card = page.locator('.org-list__item').first()
      const link = card.getByRole('link')
      await expect(link).toContainText('acme-with-an-extraordinarily-long-unbroken-organisation-name')
      const cardBox = (await card.boundingBox())!
      const linkBox = (await link.boundingBox())!
      expect(linkBox.x).toBeGreaterThanOrEqual(cardBox.x)
      expect(linkBox.x + linkBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width)
      expect(await link.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    }
  })

  test('orgs_empty_onboarding_unchanged', async ({ page }) => {
    await mockApi(page, { empty: true })
    await page.goto('/orgs')

    await expect(page.getByRole('region', { name: 'Missing an organisation' })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Personal accounts' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Choose an organisation and install Autop ATC' })).toBeVisible()
    await expect(page.locator('.org-list__projects')).toHaveCount(0)
    await expect(page.getByText(/Loading Projects/)).toHaveCount(0)
  })

  test('org_unavailable_detail', async ({ page }) => {
    const mock = await mockApi(page)
    for (const id of ['0', '-1', '1.5', '800junk', '9007199254740992', '999', '900']) {
      await page.goto(`/orgs/${id}`)
      await expect(page.getByRole('heading', { level: 1, name: 'Organisation unavailable' })).toBeVisible()
      await expect(page.locator('.back-link')).toHaveAttribute('href', '/orgs')
      await expect(page.getByText('This item may have been removed, or it is not available in this workspace.')).toBeVisible()
      await expect(page.getByRole('button', { name: /Verify ownership|Unlink/ })).toHaveCount(0)
      await expect(page.getByRole('region', { name: /acme/ })).toHaveCount(0)
    }
    expect(mock.requests.filter((r) => r.url.pathname.match(/\/orgs\/(?:0|1\.5|800junk|9007199254740992)$/))).toEqual([])
    expect(mock.mutations()).toEqual([])
  })

  test('org_detail_preserves_information', async ({ page }) => {
    const mock = await mockApi(page)
    const labs = mock.orgs[1] as { role: string; installations: Record<string, unknown> }
    labs.role = 'member'
    labs.installations.coder = {
      installation_id: 5,
      status: 'suspended',
      status_reason: 'suspended by an organisation owner',
      repository_selection: 'selected',
    }
    ;(mock.repos[801][0] as { archived: boolean }).archived = true
    await page.goto('/orgs/801')

    const detail = page.getByRole('region', { name: 'acme-labs' })
    await expect(detail).toContainText('GitHub no longer lists you as an owner')
    await expect(detail.locator('time')).toHaveCount(1)
    await detail.locator('summary').click()
    await expect(detail).toContainText('suspended by an organisation owner')
    await expect(detail.getByRole('link', { name: /^Configure Autop Coder/ })).toHaveAttribute(
      'href', 'https://github.com/organizations/acme-labs/settings/installations/5',
    )
    await expect(detail.getByRole('link', { name: /^Install Autop Reviewer/ })).toHaveAttribute(
      'href', 'https://github.com/apps/autop-reviewer/installations/new/permissions?target_id=801',
    )
    await expect(detail.getByRole('row', { name: /acme-labs\/sandbox/ })).toContainText('(archived)')
    await expect(detail.getByRole('button', { name: 'Verify ownership' })).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Unlink' })).toBeVisible()

    mock.repos[800] = []
    await page.goto('/orgs/800')
    await expect(page.getByText('No repositories are shared with Autop on this organisation yet.')).toBeVisible()
  })

  test('org_detail_mutation_outcomes', async ({ page }) => {
    const mock = await mockApi(page)
    const detailPath = `/api/v1/workspaces/${WS}/orgs/801`
    const reposPath = `${detailPath}/repos`
    const org = mock.orgs[1] as {
      role: string
      verified_at: string
      installations: Record<string, unknown>
    }
    org.role = 'member'
    await page.goto('/orgs/801')
    const labs = page.getByRole('region', { name: 'acme-labs' })
    const verified = labs.locator('time')
    const previousVerification = org.verified_at
    const sandbox = labs.getByRole('row', { name: /acme-labs\/sandbox/ })
    await expect(labs).toContainText('You are not an owner')
    await expect(labs.getByText('setup needed', { exact: true })).toBeVisible()
    await expect(verified).toHaveAttribute('datetime', previousVerification)
    await expect(sandbox.getByLabel('not covered')).toHaveCount(1)

    const repository = mock.repos[801][0]
    mock.verifyUpdates[801] = {
      org: {
        role: 'admin',
        installations: {
          ...org.installations,
          reviewer: {
            installation_id: 6,
            status: 'active',
            status_reason: null,
            repository_selection: 'all',
          },
        },
      },
      repos: [{
        ...repository,
        coverage: { atc: true, coder: true, reviewer: true },
        covered: true,
      }],
    }
    const detailReads = () => mock.requests.filter((r) => r.method === 'GET' && r.url.pathname === detailPath).length
    const repoReads = () => mock.requests.filter((r) => r.method === 'GET' && r.url.pathname === reposPath).length
    const before = [detailReads(), repoReads()]
    await labs.getByRole('button', { name: 'Verify ownership' }).click()
    await expect.poll(detailReads).toBeGreaterThan(before[0])
    await expect.poll(repoReads).toBeGreaterThan(before[1])
    await expect(labs).toContainText('You are an owner')
    await expect(labs).not.toContainText('GitHub no longer lists you as an owner')
    await expect(labs.getByText('ready', { exact: true })).toBeVisible()
    await expect(verified).not.toHaveAttribute('datetime', previousVerification)
    await expect(verified).toHaveText('just now')
    await expect(sandbox.getByLabel('covered', { exact: true })).toHaveCount(3)
    await expect(sandbox).toContainText('covered')
    const verify = mock.mutations().find((r) => r.url.pathname.endsWith('/orgs/801/verify'))
    expect(verify?.headers['x-csrf-token']).toBe(CSRF)

    await labs.getByRole('button', { name: 'Unlink' }).click()
    await labs.getByRole('button', { name: 'Unlink acme-labs' }).click()
    await expect(page).toHaveURL(/\/orgs$/)
    const unlink = mock.mutations().find((r) => r.method === 'DELETE' && r.url.pathname.endsWith('/orgs/801'))
    expect(unlink?.headers['x-csrf-token']).toBe(CSRF)

    await page.goto('/orgs/800')
    const acme = page.getByRole('region', { name: 'acme', exact: true })
    await acme.getByRole('button', { name: 'Unlink' }).click()
    await acme.getByRole('button', { name: 'Unlink acme' }).click()
    await expect(page).toHaveURL(/\/orgs\/800$/)
    await expect(acme.getByRole('alert')).toContainText('the organisation has projects')
  })

  test('org_list_and_detail_recovery', async ({ page }) => {
    const mock = await mockApi(page)
    const listPath = `/api/v1/workspaces/${WS}/orgs`
    const detailPath = `${listPath}/800`
    const reposPath = `${detailPath}/repos`
    const releaseList = mock.hold(`GET ${listPath}`)
    await page.goto('/orgs')
    await expect(page.getByText('Loading Organisations…')).toBeVisible()
    releaseList()
    await expect(page.getByRole('list', { name: 'Linked organisations' })).toBeVisible()

    mock.failures[`GET ${listPath}`] = { status: 500, detail: 'could not list organisations' }
    await page.reload()
    await expect(page.getByRole('alert').filter({ hasText: 'could not list organisations' })).toBeVisible()
    delete mock.failures[`GET ${listPath}`]
    await page.getByRole('alert').filter({ hasText: 'could not list organisations' }).getByRole('button', { name: 'Retry Organisations' }).click()
    await expect(page.getByRole('list', { name: 'Linked organisations' })).toBeVisible()

    const releaseDetail = mock.hold(`GET ${detailPath}`)
    const releaseRepos = mock.hold(`GET ${reposPath}`)
    await page.goto('/orgs/800')
    await expect(page.getByText('Loading Organisation…')).toBeVisible()
    releaseDetail()
    await expect(page.getByRole('region', { name: 'acme', exact: true })).toBeVisible()
    await expect(page.getByText('Loading Repository coverage…')).toBeVisible()
    releaseRepos()
    await expect(page.getByRole('table')).toBeVisible()

    mock.failures[`GET ${detailPath}`] = { status: 500, detail: 'could not load organisation' }
    await page.reload()
    const detailError = page.getByRole('alert').filter({ hasText: 'could not load organisation' })
    await expect(detailError).toBeVisible()
    delete mock.failures[`GET ${detailPath}`]
    await detailError.getByRole('button', { name: 'Retry Organisation' }).click()
    await expect(page.getByRole('region', { name: 'acme', exact: true })).toBeVisible()

    mock.failures[`GET ${reposPath}`] = { status: 500, detail: 'could not load repositories' }
    await page.reload()
    const repoError = page.getByRole('alert').filter({ hasText: 'could not load repositories' })
    await expect(repoError).toBeVisible()
    delete mock.failures[`GET ${reposPath}`]
    await repoError.getByRole('button', { name: 'Retry Repository coverage' }).click()
    await expect(page.getByRole('table')).toBeVisible()

    mock.orgs = []
    mock.orgCandidates = []
    await page.goto('/orgs?refreshed=1')
    await expect(page.getByRole('region', { name: 'Missing an organisation' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Link another organisation' })).toBeVisible()
  })

  test('org_compact_responsive', async ({ page }) => {
    const mock = await mockApi(page)
    ;(mock.orgs[1] as { login: string; role: string }).login =
      'acme-labs-with-an-extraordinarily-long-unbroken-organisation-name'
    ;(mock.orgs[1] as { login: string; role: string }).role = 'member'
    for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size)
      await page.goto('/orgs')
      const rows = page.locator('.org-list__link')
      await expect(rows).toHaveCount(2)
      const boxes = await rows.evaluateAll((links) => links.map((link) => {
        const box = link.getBoundingClientRect()
        return { x: box.x, width: box.width, height: box.height }
      }))
      expect(new Set(boxes.map((box) => Math.round(box.x))).size).toBe(1)
      expect(boxes.every((box) => box.width > 0 && box.height >= 52)).toBe(true)
      await expect(rows.nth(1)).toContainText('setup needed')
      await expect(rows.nth(1)).toContainText('You are not an owner')
      await rows.nth(1).focus()
      await expect(rows.nth(1)).toBeFocused()
      expect(await rows.nth(1).evaluate((link) => getComputedStyle(link).outlineStyle)).toBe('solid')
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    }
  })

  test('choose an owned org, install Apps, then add it to Autop', async ({ page }) => {
    const mock = await mockApi(page, { empty: true })
    mock.orgCandidates = [
      { id: 900, login: 'alpha', role: 'admin', linked: false },
      { id: 901, login: 'beta', role: 'admin', linked: false },
    ]
    await page.goto('/orgs')
    const choice = page.getByRole('region', { name: 'Connect an organisation' })
    await expect(page.getByRole('region', { name: 'Missing an organisation' })).toBeVisible()
    await expect(choice.getByRole('button', { name: 'alpha' })).toBeVisible()
    await expect(choice.getByRole('button', { name: 'beta' })).toBeVisible()
    await choice.getByRole('button', { name: 'beta' }).click()
    const add = choice.getByRole('button', { name: 'Add beta to Autop' })
    await expect(add).toBeDisabled()
    for (const slug of ['autop-atc', 'autop-coder', 'autop-reviewer']) {
      await expect(choice.locator(`a[href="https://github.com/apps/${slug}/installations/new/permissions?target_id=901"]`)).toBeVisible()
    }
    mock.candidateInstallations[901] = {
      atc: { installation_id: 11, status: 'active', status_reason: null, repository_selection: 'all' },
      coder: { installation_id: 12, status: 'active', status_reason: null, repository_selection: 'all' },
      reviewer: { installation_id: 13, status: 'active', status_reason: null, repository_selection: 'all' },
    }
    await choice.getByRole('button', { name: 'Check app status' }).click()
    await expect(add).toBeEnabled()
    await add.click()
    await expect(page.getByRole('link', { name: /beta.*ready/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /alpha/i })).toHaveCount(0)
    expect(mock.mutations().find((r) => r.url.pathname.endsWith('/orgs/901/link'))?.headers['x-csrf-token']).toBe(CSRF)
  })

  test('guidance starts collapsed, personal accounts comes first, and keyboard toggles work', async ({ page }) => {
    await mockApi(page)
    await page.goto('/orgs')
    const note = page.getByRole('complementary', { name: 'Personal accounts' })
    const disclosure = note.locator('details')
    await expect(note).toBeVisible()
    await expect(disclosure).not.toHaveAttribute('open')
    expect(await page.locator('.page-header').evaluate(
      (header, noteElement) => Boolean(header.compareDocumentPosition(noteElement as Node) & Node.DOCUMENT_POSITION_FOLLOWING),
      await note.elementHandle(),
    )).toBe(true)
    await expect(note.getByRole('link')).toHaveCount(0)
    await note.locator('summary').focus()
    await page.keyboard.press('Enter')
    await expect(note.getByRole('link')).toBeVisible()
    await page.keyboard.press('Space')
    await expect(disclosure).not.toHaveAttribute('open')

    await page.goto('/orgs/800')
    const acme = page.getByRole('region', { name: 'acme', exact: true })
    await expect(acme.locator('details')).not.toHaveAttribute('open')
    await expect(acme.getByRole('table')).toBeVisible()
    await acme.locator('summary').focus()
    await page.keyboard.press('Enter')
    await expect(acme.getByRole('list', { name: 'Connect acme' })).toBeVisible()
    await page.keyboard.press('Space')
    await expect(acme.locator('details')).not.toHaveAttribute('open')
  })

  test('three ordered steps show state, selection and links', async ({ page }) => {
    await mockApi(page)
    await page.goto('/orgs/800')
    const acme = page.getByRole('region', { name: 'acme', exact: true })
    await expect(acme.getByText('ready', { exact: true })).toBeVisible()
    await acme.locator('summary').click()
    await expect(acme.getByRole('list', { name: 'Connect acme' }).getByRole('listitem')).toHaveText([
      /Autop ATC\s*active\s*all repositories/,
      /Autop Coder\s*active\s*selected repositories/,
      /Autop Reviewer\s*active\s*all repositories/,
    ])
    await page.goto('/orgs/801')
    const labs = page.getByRole('region', { name: 'acme-labs' })
    await expect(labs.getByText('setup needed')).toBeVisible()
    await labs.locator('summary').click()
    const steps = labs.getByRole('list', { name: 'Connect acme-labs' }).getByRole('listitem')
    await expect(steps).toHaveText([
      /^Autop ATC\s*active\s*all repositories\s*Configure Autop ATC/,
      /^Autop Coder\s*active\s*selected repositories\s*Configure Autop Coder/,
      /^Autop Reviewer\s*not installed\s*—\s*Install Autop Reviewer/,
    ])
    await expect(steps.nth(0).getByRole('link')).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme-labs/settings/installations/4',
    )
    await expect(steps.nth(1).getByRole('link')).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme-labs/settings/installations/5',
    )
    await expect(steps.nth(2).getByRole('link', { name: /^Install Autop Reviewer/ })).toHaveAttribute(
      'href',
      'https://github.com/apps/autop-reviewer/installations/new/permissions?target_id=801',
    )
    // The detail keeps the repository-selection guidance.
    await expect(labs.getByRole('complementary', { name: 'Repository selection' })).toContainText(
      'Both are supported.',
    )
  })

  test('a suspended or rejected installation needs attention and shows its reason', async ({ page }) => {
    const mock = await mockApi(page)
    const labs = mock.orgs[1] as { installations: Record<string, unknown> }
    labs.installations.coder = {
      installation_id: 5,
      status: 'suspended',
      status_reason: 'suspended by an organisation owner',
      repository_selection: 'selected',
    }
    labs.installations.reviewer = {
      installation_id: 6,
      status: 'rejected',
      status_reason: 'installed on a personal account',
      repository_selection: 'all',
    }
    await page.goto('/orgs/801')
    await page.getByRole('region', { name: 'acme-labs' }).locator('summary').click()
    const steps = page.getByRole('list', { name: 'Connect acme-labs' }).getByRole('listitem')
    const step = steps.nth(1)
    await expect(step).toContainText('suspended')
    await expect(step).toContainText('selected repositories · suspended by an organisation owner')
    await expect(step.getByRole('link', { name: /^Configure Autop Coder/ })).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme-labs/settings/installations/5',
    )
    const rejected = steps.nth(2)
    await expect(rejected).toContainText('rejected')
    await expect(rejected).toContainText('all repositories · installed on a personal account')
    await expect(rejected.getByRole('link', { name: /^Configure Autop Reviewer/ })).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme-labs/settings/installations/6',
    )
  })

  test("an uncovered cell links to the lacking installation's settings page", async ({ page }) => {
    await mockApi(page)
    await page.goto('/orgs/800')
    const acme = page.getByRole('region', { name: 'acme', exact: true })
    const docs = acme.getByRole('row', { name: /acme\/docs/ })
    await expect(docs.getByRole('link', { name: 'add acme/docs to Autop Coder (opens GitHub)' })).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme/settings/installations/2',
    )
    await expect(docs.getByLabel('covered', { exact: true })).toHaveCount(2)
    await expect(docs).toContainText('add it to Autop Coder')
    // A covered row is unchanged: ticks and the covered badge, no settings link.
    const api = acme.getByRole('row', { name: /acme\/api/ })
    await expect(api).toContainText('covered')
    await expect(api.getByRole('link', { name: /^add / })).toHaveCount(0)
    // No Reviewer installation on acme-labs: a plain cross, nothing to configure.
    await page.goto('/orgs/801')
    const sandbox = page.getByRole('region', { name: 'acme-labs' }).getByRole('row', { name: /sandbox/ })
    await expect(sandbox.getByLabel('not covered')).toHaveCount(1)
    await expect(sandbox.getByRole('link', { name: /^add / })).toHaveCount(0)
    await expect(sandbox).toContainText('add it to Autop Reviewer')
  })

  test('verify ownership posts with the CSRF token', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/orgs/800')
    await page
      .getByRole('region', { name: 'acme', exact: true })
      .getByRole('button', { name: 'Verify ownership' })
      .click()
    await expect
      .poll(() => mock.mutations().map((r) => `${r.method} ${r.url.pathname}`))
      .toContain(`POST /api/v1/workspaces/${WS}/orgs/800/verify`)
    expect(mock.mutations()[0].headers['x-csrf-token']).toBe(CSRF)
  })

  test('unlinking an org with projects shows the server reason', async ({ page }) => {
    await mockApi(page)
    await page.goto('/orgs/800')
    const acme = page.getByRole('region', { name: 'acme', exact: true })
    await acme.getByRole('button', { name: 'Unlink' }).click()
    await acme.getByRole('button', { name: 'Unlink acme' }).click()
    await expect(acme.getByRole('alert')).toContainText('the organisation has projects')
  })

  test('the GitHub App Setup URL (/setup) lands on organisations', async ({ page }) => {
    await mockApi(page)
    await page.goto('/setup?installation_id=165134862&setup_action=install')
    await expect(page).toHaveURL(/\/orgs$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Organisations' })).toBeVisible()
  })

  test('empty account offers the missing-organisation installation path', async ({ page }) => {
    await mockApi(page, { empty: true })
    await page.goto('/orgs?refreshed=1')
    const missing = page.getByRole('region', { name: 'Missing an organisation' })
    await expect(missing).toContainText('GitHub only shows Autop organisations where its ATC App is installed')
    await expect(missing.getByRole('link', { name: 'Choose an organisation and install Autop ATC' })).toHaveAttribute(
      'href', 'https://github.com/apps/autop-atc/installations/new',
    )
    await expect(missing.getByRole('link', { name: 'refresh organisations' })).toHaveAttribute(
      'href', /\/auth\/github\/start\?return_to=%2Forgs%3Frefreshed%3D1$/,
    )
    await expect(page.getByRole('status').filter({ hasText: 'GitHub refresh completed' })).toContainText(
      'No organisations are available to Autop ATC',
    )
  })

  test('ux052_us25_s1 owner and viewer templates retain status and owner-only controls', async ({ page }) => {
    const mock = await mockApi(page)
    addSharedWorkspace(mock)

    await page.goto('/orgs')
    await expect(page.getByRole('heading', { level: 1, name: 'Organisations' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Link another organisation' })).toBeVisible()
    await expect(page.getByRole('link', { name: /acme ready You are an owner/ })).toBeVisible()
    await page.getByRole('link', { name: /acme ready You are an owner/ }).click()
    const owner = page.getByRole('region', { name: 'acme', exact: true })
    await expect(owner).toContainText('You are an owner')
    await expect(owner.getByRole('button', { name: 'Verify ownership' })).toBeVisible()
    await expect(owner.getByRole('button', { name: 'Unlink' })).toBeVisible()
    await owner.locator('summary').click()
    await expect(owner.getByRole('list', { name: 'Connect acme' }).getByRole('listitem')).toHaveCount(3)
    await expect(owner.getByRole('table').getByRole('columnheader')).toHaveText([
      'Repository', 'ATC', 'Coder', 'Reviewer', 'Ready',
    ])

    await page.goto('/')
    await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
    await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Organisations' }).click()
    await expect(page.getByText('Workspace owner verified as an organisation owner').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Link another organisation' })).toHaveCount(0)
    await page.getByRole('link', { name: /acme ready Workspace owner verified/ }).click()
    const viewer = page.getByRole('region', { name: 'acme', exact: true })
    await expect(viewer).toContainText('The workspace owner is verified as an organisation owner')
    await expect(viewer.getByRole('list', { name: 'Connect acme' }).getByRole('listitem')).toHaveCount(3)
    await expect(viewer.getByRole('button', { name: /Verify ownership|Unlink/ })).toHaveCount(0)
    await expect(viewer.getByRole('link', { name: /Install Autop|Configure Autop/ })).toHaveCount(0)
  })

  test('ux052_us25_s2 retries only the failed source and unavailable ids share collection recovery', async ({ page }) => {
    const mock = await mockApi(page)
    const candidatesPath = `/api/v1/workspaces/${WS}/org-candidates`
    const orgsPath = `/api/v1/workspaces/${WS}/orgs`
    mock.orgCandidates = [{ id: 900, login: 'alpha', role: 'admin', linked: false }]
    mock.failures[`GET ${candidatesPath}`] = { status: 500, detail: 'candidate refresh failed' }
    await page.goto('/orgs')
    await expect(page.getByRole('list', { name: 'Linked organisations' })).toBeVisible()
    const candidateError = page.getByRole('alert').filter({ hasText: 'candidate refresh failed' })
    await expect(candidateError).toBeVisible()
    const before = {
      candidates: mock.requests.filter((request) => request.url.pathname === candidatesPath).length,
      orgs: mock.requests.filter((request) => request.url.pathname === orgsPath).length,
    }
    delete mock.failures[`GET ${candidatesPath}`]
    await candidateError.getByRole('button', { name: 'Retry Available organisations' }).click()
    await expect(page.getByRole('region', { name: 'Missing an organisation' })).toBeVisible()
    expect(mock.requests.filter((request) => request.url.pathname === candidatesPath)).toHaveLength(before.candidates + 1)
    expect(mock.requests.filter((request) => request.url.pathname === orgsPath)).toHaveLength(before.orgs)

    const available = page.getByRole('region', { name: 'Connect an organisation' })
    await available.getByRole('button', { name: 'alpha' }).click()
    await expect(page.getByLabel('Set up alpha')).toBeVisible()
    mock.candidateInstallations[900] = {
      atc: { installation_id: 11, status: 'active', status_reason: null, repository_selection: 'all' },
      coder: { installation_id: 12, status: 'active', status_reason: null, repository_selection: 'all' },
      reviewer: { installation_id: 13, status: 'active', status_reason: null, repository_selection: 'all' },
    }
    await available.getByRole('button', { name: 'Check app status' }).click()
    const add = available.getByRole('button', { name: 'Add alpha to Autop' })
    await expect(add).toBeEnabled()
    mock.failures[`GET ${orgsPath}`] = { status: 500, detail: 'organisation refresh failed' }
    await add.click()
    const orgError = page.getByRole('status').filter({ hasText: 'organisation refresh failed' })
    await expect(orgError).toContainText('Organisations may be out of date.')
    await expect(page.getByRole('list', { name: 'Linked organisations' })).toBeVisible()
    await expect(page.getByRole('link', { name: /acme ready You are an owner/ })).toBeVisible()
    const inverseBefore = {
      candidates: mock.requests.filter((request) => request.url.pathname === candidatesPath).length,
      orgs: mock.requests.filter((request) => request.url.pathname === orgsPath).length,
    }
    delete mock.failures[`GET ${orgsPath}`]
    await orgError.getByRole('button', { name: 'Retry Organisations' }).click()
    await expect(page.getByRole('list', { name: 'Linked organisations' })).toBeVisible()
    expect(mock.requests.filter((request) => request.url.pathname === orgsPath)).toHaveLength(inverseBefore.orgs + 1)
    expect(mock.requests.filter((request) => request.url.pathname === candidatesPath)).toHaveLength(inverseBefore.candidates)

    const reposPath = `/api/v1/workspaces/${WS}/orgs/800/repos`
    mock.failures[`GET ${reposPath}`] = { status: 500, detail: 'coverage refresh failed' }
    await page.goto('/orgs/800')
    const detail = page.getByRole('region', { name: 'acme', exact: true })
    await expect(detail).toContainText('You are an owner')
    const coverageError = detail.getByRole('alert').filter({ hasText: 'coverage refresh failed' })
    await expect(coverageError).toBeVisible()
    delete mock.failures[`GET ${reposPath}`]
    await coverageError.getByRole('button', { name: 'Retry Repository coverage' }).click()
    await expect(detail.getByRole('table')).toBeVisible()

    for (const path of ['/orgs/999', '/orgs/not-an-id']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: 'Organisation unavailable' })).toBeVisible()
      await expect(page.getByText('This item may have been removed, or it is not available in this workspace.')).toBeVisible()
      await page.locator('.back-link').click()
      await expect(page).toHaveURL(/\/orgs$/)
    }
  })

  test('ux052_us25_s3 long coverage, setup checklist and pending unlink remain safe', async ({ page, browser }) => {
    const mock = await mockApi(page)
    const longName = `acme-labs/${'repository-with-a-long-name-'.repeat(5)}end`
    ;(mock.repos[801][0] as { full_name: string }).full_name = longName
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' })
    await page.goto('/orgs/801')

    const detail = page.getByRole('region', { name: 'acme-labs' })
    const repositoryLink = detail.getByRole('link', { name: `${longName} (opens GitHub)` })
    await expect(repositoryLink).toHaveAttribute('href', `https://github.com/${longName}`)
    await detail.locator('summary').focus()
    await page.keyboard.press('Enter')
    await expect(detail.getByRole('list', { name: 'Connect acme-labs' }).getByRole('listitem')).toHaveCount(3)
    await expect(detail.getByRole('complementary', { name: 'Repository selection' })).toBeVisible()
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: /Plan work|work plan/i })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)

    const zoom = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      viewport: { width: 640, height: 450 },
      deviceScaleFactor: 2,
    })
    const zoomPage = await zoom.newPage()
    const zoomMock = await mockApi(zoomPage)
    ;(zoomMock.repos[801][0] as { full_name: string }).full_name = longName
    await zoomPage.goto('/orgs/801')
    await expect(zoomPage.getByRole('link', { name: `${longName} (opens GitHub)` })).toBeVisible()
    expect(await zoomPage.evaluate(() => devicePixelRatio)).toBe(2)
    expect(await zoomPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    await zoom.close()

    const unlinkPath = `/api/v1/workspaces/${WS}/orgs/801`
    const release = mock.hold(`DELETE ${unlinkPath}`)
    await detail.getByRole('button', { name: 'Unlink' }).focus()
    await page.keyboard.press('Enter')
    await detail.getByRole('button', { name: 'Unlink acme-labs' }).click()
    await expect(detail.getByRole('button', { name: 'Unlinking acme-labs…' })).toBeDisabled()
    expect(mock.mutations().filter((request) => request.url.pathname === unlinkPath)).toHaveLength(1)
    release()
    await expect(page).toHaveURL(/\/orgs$/)
  })
})

// Why organisations, and how to move repositories off a personal account.
test.describe('organisation guide', () => {
  test('the personal-account note links to the guide inside the console', async ({ page }) => {
    await mockApi(page)
    await page.goto('/orgs')
    await page.getByRole('complementary', { name: 'Personal accounts' }).locator('summary').click()
    await page
      .getByRole('complementary', { name: 'Personal accounts' })
      .getByRole('link', { name: 'Why organisations, and how to move your repositories' })
      .click()
    await expect(page).toHaveURL(/\/guide\/organisations$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Why Autop needs a GitHub organisation',
    )
    // Inside the shell: the main navigation is present.
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Why not a personal account' })).toBeVisible()
    await expect(page.getByText('Autop never asks for a personal access token.')).toBeVisible()
  })

  test('is readable signed out, without bouncing to sign-in', async ({ page }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/guide/organisations')
    await expect(page).toHaveURL(/\/guide\/organisations$/)
    await expect(page.getByRole('heading', { name: 'Move your repositories into an organisation' })).toBeVisible()
    await expect(page.getByText('gh api repos/YOUR-LOGIN/REPO/transfer -f new_owner=YOUR-ORG')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Autop Coder' })).toHaveAttribute(
      'href',
      'https://github.com/apps/autop-coder/installations/new',
    )
    await expect(page.getByText('Autop ATC first, then Coder, then Reviewer')).toBeVisible()
    const guidance = page.getByRole('complementary', { name: 'Repository selection' })
    await expect(guidance).toContainText('including ones created later such as the control repository')
    await expect(guidance).toContainText('Only select repositories covers only the ones you choose')
    await expect(guidance).toContainText('Both are supported.')
    const precedes = await guidance.evaluate(
      (aside, link) => Boolean(aside.compareDocumentPosition(link as Node) & Node.DOCUMENT_POSITION_FOLLOWING),
      await page.getByRole('link', { name: 'Autop ATC (opens GitHub)', exact: true }).elementHandle(),
    )
    expect(precedes).toBe(true)
    await expect(page.getByRole('link', { name: 'Sign in to Autop' })).toBeVisible()
  })

  test('explains keeping the personal account name for the organisation', async ({ page }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/guide/organisations')
    await page.getByRole('link', { name: 'Keep your current GitHub name' }).click()
    await expect(page).toHaveURL(/\/guide\/organisations#same-name$/)
    const section = page.getByRole('region', { name: 'Keep your current GitHub name' })
    await expect(section).toBeInViewport()
    await expect(section.getByRole('listitem')).toHaveText([
      /Rename your personal account/,
      /Create the organisation with your original name/,
      /Transfer your repositories/,
      /old name is free for anyone to claim/,
      /profile and gists live under the new username/,
      /stay attributed to you/,
      /Autop account follows your GitHub account/,
    ])
  })

  test('sign-in and the waitlist notice point to the guide', async ({ page }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/signin?waitlist=1&login=side-account')
    await expect(
      page.getByTestId('signin-waitlist').getByRole('link', { name: /how to move them/ }),
    ).toHaveAttribute('href', '/guide/organisations')
    await page.getByRole('link', { name: 'See how to move them' }).click()
    await expect(page).toHaveURL(/\/guide\/organisations$/)
  })
})

// Steering the coder and reviewer from GitHub (cheat sheet).
test.describe('collaboration guide', () => {
  test('is linked from the escalations panel and opens in the shell', async ({ page }) => {
    await mockApi(page)
    await page.goto('/')
    await page.getByRole('link', { name: 'How to steer the coder and reviewer' }).click()
    await expect(page).toHaveURL(/\/guide\/collaborate$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Working with the coder and reviewer',
    )
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  })

  test('is readable signed out and lists every steering move', async ({ page }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/guide/collaborate')
    await expect(page).toHaveURL(/\/guide\/collaborate$/)
    const cheats = page.getByRole('region', { name: 'Cheat sheet' })
    await expect(cheats.getByRole('heading', { level: 3 })).toHaveText([
      'Ask for a change on a pull request',
      'Give the coder a direct instruction',
      'Settle a reviewer finding and unblock a PR',
      'Retry after you fixed the cause yourself',
    ])
    const ruling = page.getByRole('region', {
      name: 'When the reviewer blocks on something only you can decide',
    })
    await expect(ruling.locator('pre')).toContainText('@autop-reviewer Ruling on the finding')
    await expect(ruling).toContainText('Your ruling is weighed, not obeyed.')
    await expect(ruling).toContainText('Ready for review')
    await expect(page.getByRole('link', { name: 'Sign in to Autop' })).toBeVisible()
  })
})
