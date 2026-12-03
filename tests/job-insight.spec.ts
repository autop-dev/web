// Job detail Status panel and attempt times (spec 004, user story 2). Every
// time on the job page is a date and time followed by its age, read from a
// pinned locale and time zone; unfinished durations follow the plane's clock
// (`timing.as_of`), never the browser's, which these tests set wrong on purpose.

import { expect, type Locator, type Page, test } from '@playwright/test'

import { addTimedJobs, at, mockApi, type MockApi, timing } from './support/mockApi'

test.use({ locale: 'en-GB', timezoneId: 'UTC' })

const status = (page: Page) => page.getByRole('region', { name: 'Status' })

/** The value the Status panel's `dt` named `term` labels. */
const fact = (page: Page, term: string) =>
  status(page).locator('dt', { hasText: new RegExp(`^${term}$`) }).locator('xpath=following-sibling::dd[1]')

const attemptRows = (page: Page) => page.getByRole('region', { name: 'Attempts' }).locator('tbody tr')

const cells = (row: Locator) => row.locator('th, td').allInnerTexts()

const logTimes = (page: Page) => page.getByTestId('job-log').locator('time')

/** Text of `main` with every `time` element removed: what would be an age alone. */
const textOutsideTimes = (page: Page) =>
  page.locator('main').evaluate((main) => {
    const copy = main.cloneNode(true) as HTMLElement
    copy.querySelectorAll('time').forEach((t) => t.remove())
    return copy.textContent ?? ''
  })

const DATE_AND_AGE = /^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} \((\d+[smhd] (ago|from now)|just now)\)$/

/** The browser's clock, running `ahead` of the plane's `time`, stopped there. */
async function pinClock(page: Page, time: string, aheadMs = 0) {
  const browser = Date.parse(time) + aheadMs
  await page.clock.install({ time: browser - 1000 })
  await page.clock.pauseAt(browser)
}

test('status panel shows dates with ages, wait and run time', async ({ page }) => {
  const mock = await mockApi(page)
  addTimedJobs(mock)
  await pinClock(page, at('14:01:35'))
  await page.goto('/jobs/j-done')

  await expect(status(page).getByRole('heading', { name: 'Status' })).toBeVisible()
  await expect(fact(page, 'State')).toHaveText('succeeded')
  await expect(fact(page, 'Priority')).toHaveText('P1')
  await expect(fact(page, 'Runner')).toHaveText('mac-mini')
  await expect(fact(page, 'Attempts')).toHaveText('1')
  await expect(fact(page, 'Created')).toHaveText('2 Oct 2026, 12:00 (2h ago)')
  await expect(fact(page, 'Started')).toHaveText('2 Oct 2026, 12:00 (2h ago)')
  await expect(fact(page, 'Finished')).toHaveText('2 Oct 2026, 12:01 (2h ago)')
  await expect(fact(page, 'Updated')).toHaveText('2 Oct 2026, 12:01 (2h ago)')
  await expect(fact(page, 'Queue wait')).toHaveText('Waited 30s')
  await expect(fact(page, 'Run time')).toHaveText('Ran 1m 5s')

  expect(await cells(attemptRows(page).first())).toEqual(
    expect.arrayContaining(['mac-mini', '2 Oct 2026, 12:00 (2h ago)', '2 Oct 2026, 12:01 (2h ago)', '1m 5s']),
  )

  // Each log line is stamped with its date, time and age, machine-readable.
  await expect(logTimes(page)).toHaveText(['2 Oct 2026, 12:00 (2h ago)', '2 Oct 2026, 12:01 (2h ago)'])
  expect(await logTimes(page).evaluateAll((els) => els.map((el) => el.getAttribute('datetime')))).toEqual([
    at('12:00:31'),
    at('12:01:34'),
  ])

  // No time on the page is an age alone: every time is a date, time and age,
  // and no age is left outside a time element (the header lost its own, the
  // log its time of day).
  const times = await page.locator('main time').allInnerTexts()
  expect(times.length).toBeGreaterThanOrEqual(8)
  for (const time of times) expect(time).toMatch(DATE_AND_AGE)
  expect(await textOutsideTimes(page)).not.toMatch(/\bago\b|just now|from now/)
  await expect(page.locator('.page-header')).not.toContainText('created')
})

test('unfinished durations follow the plane clock and the job refreshes while active', async ({ page }) => {
  const mock = await mockApi(page)
  addTimedJobs(mock)
  mock.holdStream = true
  // The browser's own clock is 7 minutes ahead of the plane's 12:05:20.
  await pinClock(page, at('12:05:20'), 7 * 60_000)

  await page.goto('/jobs/j-wait')
  await expect(fact(page, 'Started')).toHaveText('Not started')
  await expect(fact(page, 'Run time')).toHaveText('Not started')
  await expect(fact(page, 'Runner')).toHaveText('Not claimed')
  await expect(fact(page, 'Queue wait')).toHaveText('Waiting 2m so far')
  await page.clock.runFor(5000)
  await expect(fact(page, 'Queue wait')).toHaveText('Waiting 2m 5s so far')

  await page.goto('/jobs/j-run')
  await expect(fact(page, 'Run time')).toHaveText('Running 20s so far')
  await expect(fact(page, 'Finished')).toHaveText('Not finished')
  expect(await cells(attemptRows(page).first())).toEqual(expect.arrayContaining(['Not finished', '20s so far']))
  await page.clock.runFor(5000)
  await expect(fact(page, 'Run time')).toHaveText('Running 25s so far')
  expect(await cells(attemptRows(page).first())).toEqual(expect.arrayContaining(['25s so far']))
  // Ages follow the plane too: 25 s after the 12:05:00 claim, not 7 minutes.
  await expect(fact(page, 'Started')).toHaveText('2 Oct 2026, 12:05 (25s ago)')
  // So do the log's: its lines were stamped 24 s and 10 s before now.
  await expect(logTimes(page)).toHaveText(['2 Oct 2026, 12:05 (24s ago)', '2 Oct 2026, 12:05 (10s ago)'])
  expect(mock.jobFetches('j-run')).toBe(1)

  // While the job is not terminal it is re-requested every 10 seconds, no more.
  await page.clock.runFor(4000)
  expect(mock.jobFetches('j-run')).toBe(1)
  await page.clock.runFor(1000)
  await expect.poll(() => mock.jobFetches('j-run')).toBe(2)
  await page.clock.runFor(9000)
  expect(mock.jobFetches('j-run')).toBe(2)

  // The next response is terminal: polling stops there.
  const job = mock.jobs.find((j) => j.id === 'j-run')!
  job.state = 'succeeded'
  mock.details['j-run'] = {
    attempts: [mock.timedAttempt(1, 'succeeded', 'mac-mini', at('12:05:00'), at('12:05:41'), 41, { ok: true })],
    timing: timing(at('12:05:42'), {
      queued_seconds: 10,
      first_started_at: at('12:05:00'),
      ended_at: at('12:05:41'),
      execution_seconds: 41,
    }),
  }
  await page.clock.runFor(1000)
  await expect.poll(() => mock.jobFetches('j-run')).toBe(3)
  await expect(fact(page, 'Run time')).toHaveText('Ran 41s')
  await page.clock.runFor(35_000)
  await expect(fact(page, 'Run time')).toHaveText('Ran 41s')
  expect(mock.jobFetches('j-run')).toBe(3)
})

test('attempt times and older responses stay truthful', async ({ page }) => {
  const mock = await mockApi(page)
  addTimedJobs(mock)
  await pinClock(page, at('14:00:00'))
  await page.goto('/jobs/j-retry')

  const rows = attemptRows(page)
  await expect(rows).toHaveCount(2)
  expect(await cells(rows.nth(0))).toEqual(
    expect.arrayContaining(['1', 'lost', 'laptop', '2 Oct 2026, 12:00 (2h ago)', '2 Oct 2026, 12:01 (2h ago)', '40s']),
  )
  expect(await cells(rows.nth(1))).toEqual(
    expect.arrayContaining(['2', 'succeeded', 'mac-mini', '2 Oct 2026, 12:06 (2h ago)', '2 Oct 2026, 12:06 (2h ago)', '25s']),
  )
  await expect(fact(page, 'Attempts')).toHaveText('2')
  await expect(fact(page, 'Runner')).toHaveText('mac-mini')
  await expect(fact(page, 'Queue wait')).toHaveText('Waited 30s')
  await expect(fact(page, 'Run time')).toHaveText('Ran 1m 5s')

  // An older plane sends neither `timing` nor attempt times: unavailable,
  // never zero, never "never" and never a duration made up in the browser.
  await page.goto('/jobs/j-review')
  for (const term of ['Runner', 'Started', 'Finished', 'Queue wait', 'Run time']) {
    await expect(fact(page, term)).toHaveText('unavailable')
  }
  await expect(fact(page, 'State')).toHaveText('succeeded')
  await expect(fact(page, 'Attempts')).toHaveText('1')
  await expect(fact(page, 'Created')).toHaveText(DATE_AND_AGE)
  await expect(fact(page, 'Updated')).toHaveText(DATE_AND_AGE)
  const old = await cells(attemptRows(page).first())
  expect(old.filter((text) => text === 'unavailable')).toHaveLength(4)
  for (const region of [status(page), page.getByRole('region', { name: 'Attempts' })]) {
    await expect(region).not.toContainText(/\b0s\b|never/)
  }

  // Everything else keeps working against it: outcome, log, actions, re-run, cancel.
  const outcome = page.getByRole('region', { name: 'Outcome' })
  await expect(outcome).toContainText('Approved at 3f2c1ab')
  await expect(page.getByText('This job logged nothing.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'GitHub actions by Autop' })).toContainText('label #57')
  await page.getByRole('button', { name: 'Re-run' }).click()
  await page.getByRole('button', { name: 'Start again' }).click()
  await expect(page).toHaveURL(/\/jobs\/j-rerun$/)
  await page.goto('/jobs/j-queued')
  await expect(fact(page, 'Started')).toHaveText('Not started')
  await expect(fact(page, 'Queue wait')).toHaveText('unavailable')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Cancel job' }).click()
  await expect(outcome).toContainText('cancellation requested')
  expect(mock.mutations().map((r) => r.url.pathname.split('/').slice(-2).join('/'))).toEqual([
    'j-review/rerun',
    'j-queued/cancel',
  ])
})

test('status panel is labelled and fits mobile', async ({ page }) => {
  const mock: MockApi = await mockApi(page)
  addTimedJobs(mock)
  await pinClock(page, at('14:00:00'))
  for (const size of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size)
    for (const id of ['j-retry', 'j-run']) {
      await page.goto(`/jobs/${id}`)
      await expect(fact(page, 'Run time')).toBeVisible()
      await expect(attemptRows(page).first()).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      if (id === 'j-run') {
        // The stamped log lines fit too, without a sideways scroll.
        const log = page.getByTestId('job-log')
        await expect(log.locator('time')).toHaveCount(2)
        expect(await log.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      }

      // Each value is the definition of the term before it, in one list.
      const pairs = await status(page)
        .locator('dl')
        .evaluateAll((lists) =>
          lists.flatMap((dl) =>
            [...dl.querySelectorAll('dd')].map((dd) => ({
              term: dd.previousElementSibling?.tagName === 'DT' ? dd.previousElementSibling.textContent : null,
              list: dd.closest('dl') === dl,
            })),
          ),
        )
      expect(pairs.map((p) => p.term)).toEqual([
        'State',
        'Priority',
        'Runner',
        'Attempts',
        'Created',
        'Started',
        'Finished',
        'Updated',
        'Queue wait',
        'Run time',
      ])
      expect(pairs.every((p) => p.list)).toBe(true)

      // Every attempt cell sits under a column header.
      const headers = await page.getByRole('region', { name: 'Attempts' }).locator('thead th[scope="col"]').count()
      for (const row of await attemptRows(page).all()) expect(await row.locator('th, td').count()).toBe(headers)

      // Every time is machine-readable.
      const stamps = await page.locator('main time').evaluateAll((els) => els.map((el) => el.getAttribute('datetime')))
      expect(stamps.length).toBeGreaterThanOrEqual(4)
      for (const stamp of stamps) expect(Number.isNaN(Date.parse(stamp ?? ''))).toBe(false)
    }
  }
})
