// The plane's deterministic housekeeping lives on the project, not in Jobs:
// the latest board sweep in the Summary (the project's Settings section) and
// each repository's latest worktree cleanup (`reap_worktrees`) beside it.
// Jobs lists agent work only.
import { expect, test } from '@playwright/test'

import {
  addJobContext,
  addMemberWorkspace,
  addSweepHistory,
  addWorktreeCleanup,
  CSRF,
  mockApi,
  setSweepCadence,
  SHARED_WS,
  type MockApi,
  REAP_NOTE,
  SWEEP_ERROR,
  WS,
} from './support/mockApi'
import { selectWorkspace } from './support/shell'

const SWEEPS = `/api/v1/workspaces/${WS}/sweeps`
const JOBS = `/api/v1/workspaces/${WS}/jobs`
const ROUTING = `/api/v1/workspaces/${WS}/projects/p-alpha/routing`
const reads = (mock: MockApi, path: string) => mock.requests.filter((r) => r.method === 'GET' && r.url.pathname === path)
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const MANUAL_NOTICE = 'Automatic sweeps are off (scheduler.poll_minutes is 0). Use Sweep now or set poll_minutes.'

test.describe('plane housekeeping on the project', () => {
  test('jobs_list_leaves_out_sweeps_and_worktree_cleanup', async ({ page }) => {
    const mock = await mockApi(page)
    addSweepHistory(mock)
    addWorktreeCleanup(mock)
    await page.goto('/jobs')
    const rows = page.locator('main tbody tr:not(.job-group)')
    await expect(rows).toHaveCount(4)
    await expect(page.getByText('Board sweep')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'reap worktrees' })).toHaveCount(0)
    await expect(page.getByLabel('Kind').locator('option[value="reap_worktrees"]')).toHaveCount(0)
    await expect(page.locator('main')).toContainText(
      'Work Autop scheduled for your runners: running first, then queued in pickup order, then finished, newest first.',
    )
    // The plane drops housekeeping before its limit; sweeps are never read.
    expect(reads(mock, JOBS).at(-1)!.url.searchParams.getAll('exclude_kind')).toEqual(['reap_worktrees'])
    expect(reads(mock, SWEEPS)).toHaveLength(0)

    // An older plane ignores the filter: the console still leaves reaps out.
    mock.ignoresExcludeKind = true
    await page.reload()
    await expect(rows).toHaveCount(4)
    await expect(page.getByRole('link', { name: 'reap worktrees' })).toHaveCount(0)

    // Nothing but housekeeping: the empty state says where it went.
    mock.jobs = mock.jobs.filter((j) => j.kind === 'reap_worktrees')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'No jobs match' })).toBeVisible()
    await expect(page.getByText('Board sweeps and worktree cleanup show on each project.')).toBeVisible()
  })

  test('project_summary_last_sweep_states', async ({ page }) => {
    const mock = await mockApi(page)
    addSweepHistory(mock)
    await page.goto('/projects/p-alpha/settings')
    const summary = page.getByRole('region', { name: 'Summary', exact: true })
    const last = summary.locator('dt', { hasText: 'Last sweep' }).locator('xpath=following-sibling::dd[1]')

    // p-alpha's newest sweep finished with an error: its time, the badge and
    // the error as text (never markup).
    const failed = mock.sweeps.find((s) => s.id === 's-err')!
    await expect(last.locator('time')).toHaveAttribute('datetime', String(failed.finished_at))
    await expect(last.locator('.badge')).toHaveText('finished with error')
    await expect(last.getByText(SWEEP_ERROR)).toBeVisible()
    await expect(last.locator('img')).toHaveCount(0)
    expect(await page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined()
    const read = reads(mock, SWEEPS).at(-1)!.url.searchParams
    expect([read.get('project_id'), read.get('limit')]).toEqual(['p-alpha', '1'])

    // A running sweep shows when it started; the 10-second refresh finds it.
    mock.sweeps.push({ id: 's-now', project_id: 'p-alpha', report: null, started_at: ago(0.1), finished_at: null })
    await expect(last.locator('.badge')).toHaveText('running', { timeout: 15_000 })
    await expect(last).toContainText('started')
    await expect(last.getByText(SWEEP_ERROR)).toHaveCount(0)

    // A clean finish is the time alone.
    const now = mock.sweeps.at(-1)!
    now.finished_at = ago(0)
    now.report = { picked: 1 }
    await page.reload()
    await expect(last.locator('time')).toHaveAttribute('datetime', String(now.finished_at))
    await expect(last.locator('.badge')).toHaveCount(0)

    // No sweep yet, and an unreadable history, are stated as such.
    mock.sweeps = []
    await page.reload()
    await expect(last).toHaveText('no sweep yet')
    mock.failures[`GET ${SWEEPS}`] = { status: 500, detail: 'sweep history down' }
    await page.reload()
    await expect(last).toHaveText('unavailable')
    await expect(page.getByRole('heading', { name: 'Summary', exact: true })).toBeVisible()
  })

  test('project_summary_automatic_sweeps_row_and_notice', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const summary = page.getByRole('region', { name: 'Summary', exact: true })
    const cadence = () => summary.locator('dt', { hasText: 'Automatic sweeps' }).locator('xpath=following-sibling::dd[1]')

    await expect(cadence()).toHaveText('every 15 minutes')
    await expect(cadence().getByRole('note')).toHaveCount(0)
    setSweepCadence(mock, 1)
    await page.reload()
    await expect(cadence()).toHaveText('every minute')
    await expect(cadence().getByRole('note')).toHaveCount(0)

    setSweepCadence(mock, 0)
    await page.reload()
    const notice = cadence().getByRole('note')
    await expect(notice).toHaveText(MANUAL_NOTICE)
    await expect(notice.locator('img')).toHaveCount(0)
    await expect(notice.getByRole('link', { name: 'Sweep now' })).toHaveAttribute('href', '/projects/p-alpha')
    await expect(notice.getByRole('link', { name: 'set poll_minutes' })).toHaveAttribute('href', '/projects/p-alpha/advanced')

    addMemberWorkspace(mock)
    await selectWorkspace(page, SHARED_WS)
    await expect(page).toHaveURL('/')
    await page.evaluate(() => {
      history.pushState(null, '', '/projects/p-alpha/about')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page).toHaveURL('/projects/p-alpha/settings')
    await expect(cadence()).toHaveText(MANUAL_NOTICE)
    await expect(cadence().getByRole('link', { name: 'Sweep now' })).toHaveAttribute('href', '/projects/p-alpha')
    await expect(cadence().getByRole('link', { name: 'set poll_minutes' })).toHaveCount(0)

    // Viewers cannot reach Settings, so the cadence row is intentionally not
    // duplicated on a viewer route.

    await selectWorkspace(page, WS)
    await expect(page).toHaveURL('/')
    setSweepCadence(mock, undefined)
    await page.goto('/projects/p-alpha/settings')
    await expect(summary.locator('dt', { hasText: 'Automatic sweeps' })).toHaveCount(0)
    await expect(summary.getByRole('note')).toHaveCount(0)
    await expect(summary).toContainText('Last sweep')

    await page.goto('/projects/p-alpha/pulls')
    await page.locator('.page-header').getByRole('button', { name: 'Sweep now' }).click()
    await expect(page.getByText('Sweep requested; it runs within about 15 seconds.', { exact: true })).toBeVisible()

    setSweepCadence(mock, 0)
    await page.reload()
    await page.locator('.page-header').getByRole('button', { name: 'Sweep now' }).click()
    await expect(page.getByText(
      'Sweep requested; it runs within about 15 seconds. Automatic sweeps are off for this project, so this runs one sweep.',
      { exact: true },
    )).toBeVisible()

    setSweepCadence(mock, 15)
    await page.reload()
    await page.locator('.page-header').getByRole('button', { name: 'Sweep now' }).click()
    await expect(page.getByText('Sweep requested; it runs within about 15 seconds.', { exact: true })).toBeVisible()
  })

  test('project_facts_reads_are_scoped_to_settings', async ({ page }) => {
    const mock = await mockApi(page)
    const routingReads = () => reads(mock, ROUTING).length
    const sweepReads = () => reads(mock, SWEEPS).length
    const cleanupReads = () => reads(mock, JOBS).filter((request) =>
      request.url.searchParams.get('kind') === 'reap_worktrees',
    ).length

    await page.clock.install()
    await page.goto('/projects/p-alpha/jobs')
    await page.clock.fastForward(11_000)
    expect([routingReads(), sweepReads(), cleanupReads()]).toEqual([0, 0, 0])

    await page.getByRole('link', { name: 'Pull requests', exact: true }).click()
    await page.clock.fastForward(11_000)
    expect([routingReads(), sweepReads(), cleanupReads()]).toEqual([0, 0, 0])

    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible()
    await expect.poll(() => [routingReads(), sweepReads(), cleanupReads()]).toEqual([1, 1, 1])
    await page.clock.fastForward(10_000)
    await expect.poll(sweepReads).toBeGreaterThan(1)
    expect(routingReads()).toBe(1)
  })

  test('sweep_now_stays_on_the_project', async ({ page }) => {
    const mock = await mockApi(page)
    addSweepHistory(mock)
    await page.goto('/projects/p-alpha/pulls')
    await page.locator('.page-header').getByRole('button', { name: 'Sweep now' }).click()
    await expect(page.getByText('Sweep requested; it runs within about 15 seconds.')).toBeVisible()
    await expect(page).toHaveURL('/projects/p-alpha/pulls')
    const sweeps = mock.mutations().filter((request) => request.url.pathname === `/api/v1/workspaces/${WS}/projects/p-alpha/sweep`)
    expect(sweeps).toHaveLength(1)
    expect(sweeps[0].headers['x-csrf-token']).toBe(CSRF)

    // A paused project keeps Sweep now, disabled; a refused request says so.
    mock.projects[0].status = 'paused'
    await page.goto('/projects/p-alpha/pulls')
    await expect(page.locator('.page-header').getByRole('button', { name: 'Sweep now' })).toBeDisabled()
    mock.projects[0].status = 'active'
    mock.failures[`POST /api/v1/workspaces/${WS}/projects/p-alpha/sweep`] = { status: 409, detail: 'a sweep is already running' }
    await page.goto('/projects/p-alpha/pulls')
    await page.locator('.page-header').getByRole('button', { name: 'Sweep now' }).click()
    await expect(page.locator('.project-tab-content > .form-error')).toContainText('a sweep is already running')
    await expect(page).toHaveURL('/projects/p-alpha/pulls')
  })

  test('repository_worktree_cleanup_and_recent_jobs', async ({ page }) => {
    const mock = await mockApi(page)
    addWorktreeCleanup(mock)
    await page.goto('/projects/p-alpha/settings')
    const summary = page.getByRole('region', { name: 'Summary', exact: true })
    const repo = (name: string) => summary.locator('li', { has: page.getByRole('link', { name: new RegExp(`^${name}`) }) })

    // acme/api: the newest reap only, linked to its job, with its counts.
    const api = repo('acme/api')
    await expect(api.locator('.repo-cleanup')).toHaveCount(1)
    await expect(api.getByRole('link', { name: 'Worktree cleanup' })).toHaveAttribute('href', '/jobs/j-reap-new')
    await expect(api.getByText(REAP_NOTE)).toBeVisible()
    await expect(api.locator('.repo-cleanup .badge')).toHaveCount(0)
    await expect(api.getByText('could not refresh origin')).toHaveCount(0)
    // acme/web has none yet.
    await expect(repo('acme/web').locator('.repo-cleanup')).toHaveText('Worktree cleanup: not run yet')
    const read = reads(mock, JOBS).find((r) => r.url.searchParams.get('kind') === 'reap_worktrees')!.url.searchParams
    expect(read.get('project_id')).toBe('p-alpha')

    // Recent jobs is agent work only.
    await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Jobs', exact: true }).click()
    const recent = page.getByRole('table', { name: 'Jobs' })
    await expect(recent.locator('tbody tr')).toHaveCount(4)
    await expect(recent.getByText('reap worktrees')).toHaveCount(0)
    const recentRead = reads(mock, JOBS).find((r) => r.url.searchParams.get('limit') === '10')!.url.searchParams
    expect(recentRead.getAll('exclude_kind')).toEqual(['reap_worktrees'])

    // A running cleanup shows its state; a failed one its state and reason.
    await page.goto('/projects/p-alpha/settings')
    const newest = mock.jobs.find((j) => j.id === 'j-reap-new')!
    newest.state = 'leased'
    await page.reload()
    await expect(api.locator('.repo-cleanup .badge')).toHaveText('leased')
    newest.state = 'failed'
    newest.note = 'could not refresh origin: timed out'
    await page.reload()
    await expect(api.locator('.repo-cleanup .badge')).toHaveText('failed')
    await expect(api.getByText('could not refresh origin: timed out')).toBeVisible()

    // An older plane ignores exclude_kind: Recent jobs still leaves reaps out.
    mock.ignoresExcludeKind = true
    await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Jobs', exact: true }).click()
    await expect(recent.locator('tbody tr')).not.toHaveCount(0)
    await expect(recent.getByText('reap worktrees')).toHaveCount(0)

    // An unreadable reap history is stated per repository.
    mock.failures[`GET ${JOBS}`] = { status: 500, detail: 'jobs down' }
    await page.goto('/projects/p-alpha/settings')
    await expect(api.locator('.repo-cleanup')).toHaveText('Worktree cleanup unavailable')
  })

  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`housekeeping_no_overflow_keyboard ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      const mock = await mockApi(page)
      setSweepCadence(mock, 0)
      addJobContext(mock)
      addSweepHistory(mock)
      addWorktreeCleanup(mock)
      await page.goto('/projects/p-alpha/settings')
      await expect(page.getByRole('note')).toHaveText(MANUAL_NOTICE)
      await expect(page.getByText(SWEEP_ERROR)).toBeVisible()
      await expect(page.getByText(REAP_NOTE)).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      const link = page.getByRole('link', { name: 'Worktree cleanup' })
      await link.focus()
      expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/jobs\/j-reap-new$/)
    })
  }
})
