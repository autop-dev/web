// Spec 031 US1: the Jobs list shows queued and running work above finished
// work, running newest first, then queued in pickup order (oldest first),
// each group under a labelled row when both groups have entries.
import { expect, type Page, test } from '@playwright/test'

import { addInFlightMix, inGroups, mockApi, type MockApi, WS } from './support/mockApi'

const JOBS = `/api/v1/workspaces/${WS}/jobs`
const reads = (mock: MockApi, path: string) => mock.requests.filter((r) => r.method === 'GET' && r.url.pathname === path)

/** Each entry row as `/jobs/<id>`. */
function rows(page: Page) {
  return page
    .locator('main .table--jobs tbody tr:not(.job-group)')
    .evaluateAll((trs) => trs.map((row) => row.querySelector<HTMLAnchorElement>('th a')?.pathname ?? null))
}

function groups(page: Page) {
  return page.locator('main .table--jobs tr.job-group th').allTextContents()
}

test.describe('in-flight jobs first', () => {
  test('running_then_queued_fifo_then_finished_default_order', async ({ page }) => {
    const mock = await mockApi(page)
    const { running, queued, done } = addInFlightMix(mock)
    await page.goto('/jobs')
    await expect(page.getByLabel('Project')).toHaveValue('')
    await expect(page.getByLabel('State')).toHaveValue('')
    await expect(page.getByLabel('Kind')).toHaveValue('')
    await expect(page.locator('main tbody tr:not(.job-group)')).toHaveCount(running.length + queued.length + done.length)
    const order = await rows(page)
    expect(order).toEqual([...running, ...queued, ...done])
    expect(order.length).toBeLessThanOrEqual(100)
    expect(await groups(page)).toEqual([`Queued or running (${running.length + queued.length})`, 'Finished'])

    // Queued in pickup order, oldest first.
    expect(order.slice(running.length, running.length + queued.length)).toEqual([
      '/jobs/j-queued-old',
      '/jobs/j-queued',
      '/jobs/j-queued-new',
    ])
    // A cancellation request leaves a leased job running; an unknown state is finished.
    expect(running).toContain('/jobs/j-cancelling')
    expect(done).toContain('/jobs/j-archived')

    // Each group sits in its own tbody under its group row.
    const bodies = page.locator('main .table--jobs tbody')
    await expect(bodies).toHaveCount(2)
    await expect(bodies.nth(0).locator('tr:not(.job-group)')).toHaveCount(running.length + queued.length)
    await expect(bodies.nth(1).locator('tr:not(.job-group)')).toHaveCount(done.length)
    await expect(bodies.nth(0).locator('tr').first()).toHaveClass('job-group')
    await expect(bodies.nth(1).locator('tr').first()).toHaveClass('job-group')

    // Equal times: queued jobs by id ascending.
    const tie = String(mock.jobs.find((j) => j.id === 'j-queued')!.created_at)
    const base = mock.jobs.find((j) => j.id === 'j-queued')!
    mock.jobs.push({ ...base, id: 'j-queued-b', created_at: tie }, { ...base, id: 'j-queued-a', created_at: tie })
    await page.reload()
    await expect(page.locator('main tbody tr:not(.job-group)')).toHaveCount(order.length + 2)
    const tied = await rows(page)
    const q = tied.indexOf('/jobs/j-queued-old')
    expect(tied.slice(q, q + 4)).toEqual(['/jobs/j-queued-old', '/jobs/j-queued', '/jobs/j-queued-a', '/jobs/j-queued-b'])
  })

  test('active_partition_after_cap_no_extra_read', async ({ page }) => {
    const mock = await mockApi(page)
    const base = mock.jobs[0]
    const at = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
    const states = ['succeeded', 'leased', 'queued', 'failed']
    mock.jobs = Array.from({ length: 101 }, (_, n) => ({
      ...base,
      id: `j-cap-${String(n).padStart(3, '0')}`,
      state: n === 100 ? 'queued' : states[n % states.length],
      created_at: at(n + 1),
    }))
    await page.goto('/jobs')
    await expect(page.locator('main tbody tr:not(.job-group)')).toHaveCount(100)
    // The group rows do not count toward the 100.
    await expect(page.locator('main tr.job-group')).toHaveCount(2)
    const order = await rows(page)
    // The queued job older than the newest 100 entries is not shown.
    expect(order).not.toContain('/jobs/j-cap-100')
    const inFlight = Number((await groups(page))[0].match(/\((\d+)\)/)![1])
    // Newest 100 jobs: 25 leased + 25 queued.
    expect(inFlight).toBe(50)
    expect(reads(mock, JOBS)).toHaveLength(1)
  })

  test('state_change_moves_entry_on_refresh_and_stale_truth', async ({ page }) => {
    const mock = await mockApi(page)
    const mix = addInFlightMix(mock)
    // The newest leased job, and a queued job just older than it but newer
    // than every other entry: the queued tail, and once leased the running head.
    const job = (id: string) => mock.jobs.find((j) => j.id === id)!
    const newest = Date.parse(String(job('j-queued-new').created_at))
    const base = job('j-queued-new')
    mock.jobs.unshift(
      { ...base, id: 'j-s3-leased', state: 'leased', created_at: new Date(newest + 45_000).toISOString() },
      { ...base, id: 'j-s3-queued', state: 'queued', created_at: new Date(newest + 30_000).toISOString() },
    )
    const running = ['/jobs/j-s3-leased', ...mix.running]
    const queued = [...mix.queued, '/jobs/j-s3-queued']
    const { done } = mix
    await page.goto('/jobs')
    await expect.poll(() => rows(page)).toEqual([...running, ...queued, ...done])
    expect(await groups(page)).toEqual([`Queued or running (${running.length + queued.length})`, 'Finished'])
    expect((await rows(page)).indexOf('/jobs/j-s3-queued')).toBe(running.length + queued.length - 1)

    // The plane reports the change; the next 5-second refresh regroups.
    job('j-s3-leased').state = 'succeeded'
    job('j-s3-queued').state = 'leased'
    const mark = mock.requests.length
    const nowRunning = ['/jobs/j-s3-queued', ...mix.running]
    const nowQueued = mix.queued
    // Finished by creation time: the newest job heads the finished group.
    const nowDone = ['/jobs/j-s3-leased', ...done]
    await expect.poll(() => rows(page), { timeout: 10_000 }).toEqual([...nowRunning, ...nowQueued, ...nowDone])
    // The newly leased job moves from the queued tail to the running head.
    const order = await rows(page)
    expect(order.indexOf('/jobs/j-s3-queued')).toBe(0)
    expect(await groups(page)).toEqual([`Queued or running (${running.length + queued.length - 1})`, 'Finished'])

    // A failed refresh keeps the grouped rows under the stale notice.
    mock.failures[`GET ${JOBS}`] = { status: 503, detail: 'plane restarting' }
    await expect(page.getByText('Jobs could not refresh; showing the last loaded entries.')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('button', { name: 'Retry jobs' })).toBeVisible()
    expect(await rows(page)).toEqual(order)
    await expect(page.locator('main tr.job-group')).toHaveCount(2)
    const other = mock.requests
      .slice(mark)
      .filter((r) => !(r.method === 'GET' && r.url.pathname === JOBS))
    expect(other.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([])
  })

  test('group_rows_only_with_both_groups_and_filters', async ({ page }) => {
    const mock = await mockApi(page)
    const { running, queued, done } = addInFlightMix(mock)

    // Every entry finished: one plain list.
    const saved = mock.jobs
    mock.jobs = saved.filter((j) => ['succeeded', 'failed', 'needs_human', 'skipped'].includes(String(j.state)))
    await page.goto('/jobs')
    await expect(page.locator('main tbody tr:not(.job-group)')).toHaveCount(mock.jobs.length)
    await expect(page.locator('main tr.job-group')).toHaveCount(0)

    // Every entry in flight: no group rows, still running then queued.
    mock.jobs = saved.filter((j) => ['queued', 'leased', 'reconciling'].includes(String(j.state)))
    await page.reload()
    await expect.poll(() => rows(page)).toEqual([...running, ...queued])
    await expect(page.locator('main tr.job-group')).toHaveCount(0)
    mock.jobs = saved

    // A specific State or Kind: the filtered entries in their existing order.
    const apiOrder = (pick: (j: Record<string, unknown>) => boolean) =>
      mock.jobs
        .filter(pick)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(a.id).localeCompare(String(b.id)))
        .map((j) => `/jobs/${j.id}`)
    for (const [query, pick] of [
      ['state=active', (j: Record<string, unknown>) => ['queued', 'leased', 'reconciling'].includes(String(j.state))],
      ['state=attention', (j: Record<string, unknown>) => ['needs_human', 'failed', 'exhausted'].includes(String(j.state))],
      ['state=succeeded', (j: Record<string, unknown>) => j.state === 'succeeded'],
      ['kind=implement', (j: Record<string, unknown>) => j.kind === 'implement'],
      ['kind=review_arbitration', (j: Record<string, unknown>) => j.kind === 'review_arbitration'],
    ] as const) {
      await page.goto(`/jobs?${query}`)
      const expected = apiOrder(pick)
      await expect(page.locator('main tbody tr:not(.job-group)'), query).toHaveCount(expected.length)
      expect(await rows(page), query).toEqual(expected)
      await expect(page.locator('main tr.job-group'), query).toHaveCount(0)
      // The description states the filtered order, not the grouped one.
      await expect(page.locator('main'), query).toContainText(
        'Work Autop scheduled for your runners that matches the filters, newest first.',
      )
      await expect(page.getByText('running first, then queued in pickup order'), query).toHaveCount(0)
    }

    // Spec 045 US4: the Kind filter lists rulings after pre-reviews, and
    // choosing it leaves only the seeded ruling.
    await page.goto('/jobs')
    const kind = page.getByLabel('Kind')
    await expect(kind.locator('option[value="review_arbitration"]')).toHaveText('review arbitration')
    const kinds = await kind.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))
    expect(kinds.indexOf('review_arbitration')).toBe(kinds.indexOf('pre_review') + 1)
    await kind.selectOption('review_arbitration')
    await expect.poll(() => rows(page)).toEqual(['/jobs/j-ruling'])
    await expect(page.locator('main tbody tr:not(.job-group)').first()).toContainText('review arbitration')

    // Project filter: both groups narrow; group rows only while both exist.
    await page.goto('/jobs')
    await expect(page.locator('main tbody tr:not(.job-group)')).toHaveCount(running.length + queued.length + done.length)
    await page.getByLabel('Project').selectOption('p-delta')
    await expect.poll(() => rows(page)).toEqual(['/jobs/j-other'])
    await expect(page.locator('main tr.job-group')).toHaveCount(0)
    await page.getByLabel('Project').selectOption('p-alpha')
    const alpha = [...running, ...queued].filter((r) => r !== '/jobs/j-other')
    await expect.poll(() => rows(page)).toEqual([...alpha, ...done])
    expect(await groups(page)).toEqual([`Queued or running (${alpha.length})`, 'Finished'])
    // Its only in-flight job finishes: one group left, no group rows.
    mock.jobs.find((j) => j.id === 'j-other')!.state = 'succeeded'
    mock.jobs.find((j) => j.id === 'j-skip')!.project_id = 'p-delta'
    await page.getByLabel('Project').selectOption('p-delta')
    await expect.poll(() => rows(page)).toEqual(['/jobs/j-other', '/jobs/j-skip'])
    await expect(page.locator('main tr.job-group')).toHaveCount(0)
  })

  test('group_rows_are_headers_not_entries', async ({ page }) => {
    const mock = await mockApi(page)
    addInFlightMix(mock)
    await page.goto('/jobs')
    const groupRows = page.locator('main tr.job-group')
    await expect(groupRows).toHaveCount(2)
    for (const row of await groupRows.all()) {
      await expect(row.locator('th')).toHaveCount(1)
      await expect(row.locator('td')).toHaveCount(0)
      await expect(row.locator('th')).toHaveAttribute('scope', 'rowgroup')
      await expect(row.locator('th')).toHaveAttribute('colspan', '7')
      await expect(row.locator('a, button, [tabindex], .badge')).toHaveCount(0)
      await expect(row).not.toHaveClass(/job-attention/)
      // Spans the table.
      const [cell, table] = await Promise.all([
        row.locator('th').boundingBox(),
        page.locator('main .table--jobs').boundingBox(),
      ])
      expect(Math.abs(cell!.width - table!.width)).toBeLessThan(2)
    }
    await expect(page.getByRole('rowheader', { name: /^Queued or running \(\d+\)$/ })).toHaveCount(1)
    await expect(page.getByRole('rowheader', { name: 'Finished', exact: true })).toHaveCount(1)

    // Tab from the first job link never stops on a group row.
    const entries = page.locator('main tbody tr:not(.job-group)')
    await entries.first().locator('th a').focus()
    for (let n = 0; n < 12; n++) {
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => !!document.activeElement?.closest('tr.job-group'))).toBe(false)
    }

    // Job rows keep their links, badges and marks.
    const human = entries.filter({ has: page.locator('a[href^="/jobs/j-human"]') })
    await expect(human).toHaveClass(/job-attention/)
    await expect(human.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/projects/p-alpha')
    await expect(human.getByRole('link', { name: /acme\/web#61/ })).toBeVisible()
    await expect(human.locator('.badge')).toHaveText('needs human')
    const cancelling = entries.filter({ has: page.locator('a[href^="/jobs/j-cancelling"]') })
    await expect(cancelling).toContainText('cancelling')
    await expect(entries.filter({ has: page.locator('a[href^="/jobs/j-live"]') }).locator('.badge')).toHaveText('leased')
  })

  test('project_recent_jobs_keep_api_order', async ({ page }) => {
    const mock = await mockApi(page)
    addInFlightMix(mock)
    // The plane's order for the project: a queued job sits among finished ones.
    const alpha = mock.jobs.filter((j) => j.project_id === 'p-alpha').slice(0, 10)
    const expected = alpha.map((j) => `/jobs/${j.id}`)
    expect(alpha.map((j) => j.id)).not.toEqual(inGroups(mock, alpha.map((j) => String(j.id))))
    await page.goto('/projects/p-alpha/jobs')
    const table = page.getByRole('table', { name: 'Jobs' })
    await expect(table.locator('tbody tr')).toHaveCount(expected.length)
    expect(await table.locator('tbody tr th a').evaluateAll((els) => els.map((a) => a.getAttribute('href')))).toEqual(
      expected,
    )
    await expect(table.locator('tr.job-group')).toHaveCount(0)

    await page.getByRole('link', { name: 'All jobs' }).click()
    await expect(page).toHaveURL(/\/jobs\?project=p-alpha$/)
    await expect(page.locator('main tr.job-group')).toHaveCount(2)
  })
})

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`grouped jobs ${viewport.width}px`, () => {
    test.use({ viewport })

    test(`grouped_list_mobile_desktop_no_overflow (${viewport.width}px)`, async ({ page }) => {
      const mock = await mockApi(page)
      addInFlightMix(mock)
      await page.goto('/jobs')
      await expect(page.getByText('running first, then queued in pickup order')).toBeVisible()
      await expect(page.locator('main')).toContainText(
        'Work Autop scheduled for your runners: running first, then queued in pickup order, then finished, newest first.',
      )
      const groupRows = page.locator('main tr.job-group th')
      await expect(groupRows).toHaveCount(2)
      for (const th of await groupRows.all()) {
        await th.scrollIntoViewIfNeeded()
        await expect(th).toBeVisible()
        const style = await th.evaluate((el) => {
          const cs = getComputedStyle(el)
          const range = document.createRange()
          range.selectNodeContents(el)
          const text = range.getBoundingClientRect()
          const wrap = el.closest('.table-wrap')!.getBoundingClientRect()
          return { size: parseFloat(cs.fontSize), color: cs.color, left: text.left - wrap.left, right: wrap.right - text.right }
        })
        expect(style.size).toBeGreaterThanOrEqual(12)
        // The label's text sits inside the table's visible wrapper.
        expect(style.left).toBeGreaterThanOrEqual(0)
        expect(style.right).toBeGreaterThanOrEqual(0)
      }
      await expect(groupRows.first()).toHaveText(/^Queued or running \(8\)$/)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      await expect(page.locator('tbody img')).toHaveCount(0)
    })
  })
}
