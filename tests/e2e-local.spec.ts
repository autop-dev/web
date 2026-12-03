// End-to-end smoke against a REAL local plane (no stubs), opt-in:
//
//   1. a disposable database + `python -m atc.db.migrate`
//   2. `PYTHONPATH=. .venv/bin/python scripts/dev_session.py` in ../atc → JSON
//   3. uvicorn on 127.0.0.1:8000 with ATC_WEB_ORIGIN=http://127.0.0.1:4173
//      and ATC_GITHUB_API_URL pointing nowhere (no GitHub is ever reached)
//   4. E2E_LOCAL='<dev_session JSON>' AUTOP_BIN=../runner/.venv/bin/autop \
//        npx playwright test tests/e2e-local.spec.ts
//
// It signs in with the seeded session cookie, walks the console, creates a
// runner in the UI, enrolls the real `autop` CLI with the one-time token,
// runs a noop job and watches its log stream to the end.

import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

const raw = process.env.E2E_LOCAL
test.skip(!raw, 'set E2E_LOCAL to the dev_session.py JSON to run against a local plane')

const API = 'http://127.0.0.1:8000'

test('console against a local plane: orgs, project, runner enrollment, live job', async ({ page, context }) => {
  test.setTimeout(300_000)
  const seed = JSON.parse(raw!) as { cookie: { name: string; value: string }; workspace_id: string; project_id: string }
  await context.addCookies([{ ...seed.cookie, domain: '127.0.0.1', path: '/' }])
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])

  await page.goto('/')
  // The signed-in login names the footer account menu (web#242).
  const account = page.getByRole('button', { name: 'Account: dev-tenant' })
  await expect(account).toBeVisible()

  // The list links each organisation; its repositories are on its own page.
  await page.goto('/orgs')
  const orgLink = page.getByRole('list', { name: 'Linked organisations' }).getByRole('link', { name: /^acme-local\b/ })
  await expect(orgLink).toContainText('ready')
  await orgLink.click()
  const org = page.getByRole('region', { name: 'acme-local' })
  await expect(org.getByRole('row', { name: /acme-local\/docs/ })).toContainText(/add it to Autop (ATC|Coder|Reviewer)/)

  await page.goto(`/projects/${seed.project_id}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha (local)' })).toBeVisible()

  // Config validation errors come from the real schema-v2 validator (D43).
  await page.goto(`/projects/${seed.project_id}/settings`)
  await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Advanced', exact: true }).click()
  await page.getByLabel('Configuration (JSON)').fill('{"scheduler": {"engine": "llm"}}')
  await page.getByRole('button', { name: 'Save configuration' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'refused' })).toBeVisible()

  const name = `e2e-${Date.now().toString(36)}`
  await page.goto('/runners/new')
  await page.getByLabel('Name').fill(name)
  await page.getByRole('button', { name: 'Create runner' }).click()
  const panel = page.getByTestId('enrollment')
  await panel.getByRole('button', { name: 'Copy token' }).click()
  const token = await page.evaluate(() => navigator.clipboard.readText())
  expect(token).toMatch(/^autop_enroll_/)
  await panel.getByRole('button', { name: /Done/ }).click()

  // A noop job, created through the API with the session's CSRF token.
  const job = await page.evaluate(
    async ({ api, ws, project }) => {
      const me = await (await fetch(`${api}/api/v1/me`, { credentials: 'include' })).json()
      const r = await fetch(`${api}/api/v1/workspaces/${ws}/projects/${project}/jobs`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrf_token },
        body: JSON.stringify({ kind: 'noop', duration_seconds: 3 }),
      })
      return r.json()
    },
    { api: API, ws: seed.workspace_id, project: seed.project_id },
  )
  expect(job.state).toBe('queued')

  const bin = process.env.AUTOP_BIN
  if (bin) {
    const dir = mkdtempSync(join(tmpdir(), 'autop-e2e-'))
    let run: ReturnType<typeof spawn> | undefined
    try {
      const config = join(dir, 'runner.json')
      const cred = join(dir, 'credential.json')
      // No provider runtime: a noop runs no agent, and a declared runtime
      // without a login would make this a dead-login runner that takes no
      // job at all (spec 029 US1 scenario 6).
      writeFileSync(config, JSON.stringify({ schema_version: 1, name, labels: [], max_concurrent_jobs: 1, repos: {}, runtimes: [] }))
      execFileSync(bin, ['runner', '--config', config, 'enroll', '--url', API, '--token-stdin', '--credential-file', cred], {
        input: `${token}\n`,
        env: { PATH: process.env.PATH ?? '', HOME: dir },
      })
      // Not `--once`: the plane first offers prepare_repo jobs for the
      // project's repos (they fail here, with no GitHub), then the noop.
      run = spawn(bin, ['runner', '--config', config, 'run', '--credential-file', cred], {
        // A noop job runs no agent; the FR-026 declaration is still required.
        env: { PATH: process.env.PATH ?? '', HOME: dir, AUTOP_URL: API, AUTOP_EXECUTION: 'direct-host' },
        stdio: 'ignore',
      })
      // The plane queues one P0 prepare_repo per project repo ahead of the P3
      // noop, and each failed one costs up to a claim wait (30 s): at
      // protocol >= CONTROL the runner claims one slot at a time, so the
      // interactive lane's empty long-poll holds the next ordinary claim.
      await page.goto(`/jobs/${job.id}`)
      await expect(page.getByText('Job finished')).toBeVisible({ timeout: 180_000 })
      await expect(page.getByTestId('job-log')).toContainText('noop started')
      await expect(page.getByRole('region', { name: 'Outcome' })).toContainText('succeeded')
      run.kill()

      await page.goto('/runners')
      const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name }) })
      await expect(card).toContainText(/online|offline/)
      await card.getByRole('link', { name }).click()
      await expect(page.getByRole('region', { name: 'Runner details' })).toContainText('Protocol')

      // Re-run from the console, then cancel the queued copy.
      await page.goto(`/jobs/${job.id}`)
      await page.getByRole('button', { name: 'Re-run' }).click()
      await page.getByRole('button', { name: 'Start again' }).click()
      await expect(page).not.toHaveURL(new RegExp(job.id))
      await page.getByRole('button', { name: 'Cancel' }).click()
      await page.getByRole('button', { name: 'Cancel job' }).click()
      await expect(page.getByRole('region', { name: 'Outcome' })).toContainText('cancelled')
    } finally {
      run?.kill()
      rmSync(dir, { recursive: true, force: true })
    }
  }

  // A real PATCH through the plane's Origin + CSRF guard. Resuming re-proves
  // ownership on GitHub (D23), which a local plane cannot reach: the console
  // must show that failure, and the project stays paused.
  // Pausing lives in the project's settings, behind a confirmation dialog.
  await page.goto(`/projects/${seed.project_id}/settings`)
  const dispatch = page.getByRole('region', { name: 'Dispatch' })
  await dispatch.getByRole('button', { name: 'Pause project' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pause project' }).click()
  await expect(dispatch.getByRole('status').filter({ hasText: 'Project paused' })).toBeVisible()
  await dispatch.getByRole('button', { name: 'Resume project' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /GitHub is not answering|Autop is temporarily unavailable/ }).first()).toBeVisible()
  await expect(dispatch).toContainText('paused from the console')

  await account.click()
  await page.getByRole('group', { name: 'Account' }).getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/signin\?signed_out=1$/)
  // The session is revoked on the plane.
  const status = await page.evaluate(async (api) => (await fetch(`${api}/api/v1/me`, { credentials: 'include' })).status, API)
  expect(status).toBe(401)
})
