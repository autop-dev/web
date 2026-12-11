// A stateful stand-in for the ATC /api/v1 surface the console uses, installed
// with `page.route` so tests never need a running plane. It behaves like the
// real guard: a mutation without the CSRF token is a 403 that changes
// nothing, a foreign or unknown id is a 404 {"detail": "not found"}, and
// CORS headers admit only the console origin with credentials.

import type { Page, Request, Route } from '@playwright/test'

import { CONSOLE_ORIGIN } from './consolePort.ts'

// The hosting smoke (playwright.hosting.config.ts) serves the production
// build, whose API is https://api.autop.dev, from the Firebase emulator.
export const API = process.env.E2E_API ?? 'http://127.0.0.1:8000'
export const CONSOLE = process.env.E2E_CONSOLE ?? CONSOLE_ORIGIN
export const CSRF = 'csrf-test-token-3f9a'
export const ENROLL_TOKEN = 'autop_enroll_TESTONLY_x7Qm2pVn9sLk4wRt8yUb'
export const WS = '11111111-1111-4111-8111-111111111111'
export const SHARED_WS = '22222222-2222-4222-8222-222222222222'
export const AUTHORING_CHOICES = [
  { id: '', provider: 'claude', model: 'fable', reasoning: 'think-hard', default: true },
  { id: 'claude-opus-high', provider: 'claude', model: 'opus', reasoning: 'think-hard', default: false },
  { id: 'codex-astra-high', provider: 'codex', model: 'gpt-6-astra', reasoning: 'high', default: false },
]

type Json = Record<string, unknown>
type AppKey = 'atc' | 'coder' | 'reviewer'

const inst = (id: number, repository_selection: 'all' | 'selected' = 'all') => ({
  installation_id: id,
  status: 'active',
  status_reason: null,
  repository_selection,
})

function installUrls(orgId: number) {
  return {
    atc: `https://github.com/apps/autop-atc/installations/new/permissions?target_id=${orgId}`,
    coder: `https://github.com/apps/autop-coder/installations/new/permissions?target_id=${orgId}`,
    reviewer: `https://github.com/apps/autop-reviewer/installations/new/permissions?target_id=${orgId}`,
  }
}

function repo(id: number, full_name: string, coverage: Record<AppKey, boolean>) {
  return {
    id,
    full_name,
    private: true,
    archived: false,
    coverage,
    covered: coverage.atc && coverage.coder && coverage.reviewer,
  }
}

const ALL = { atc: true, coder: true, reviewer: true }
const now = Date.now()
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()

export type Recorded = { method: string; url: URL; headers: Record<string, string>; body: unknown }

// The explanation shown in the job-detail screenshots and the wrapping test:
// Markdown paragraphs, a list, code and links, an unbroken word, markup-looking
// text and terminal escapes.
export const LONG_WORD = `artifact-${'0123456789abcdef'.repeat(12)}`
export const LONG_EXPLANATION = [
  '## CI fix stopped',
  '\u001b[31mCI fix stopped:\u001b[0m the third attempt left **the same two suites** red, so the plane asked for a human.',
  `unit: 14 failed in \`tests/billing/test_invoices.py\`; the fixture imports ${LONG_WORD} which no longer exists.`,
  ['```sh', 'pytest tests/billing -x', LONG_WORD, '```'].join('\n'),
  'See [the run](https://ci.example.com/run/9) for the failing assertions; [bad](javascript:alert(1)) links stay text.',
  'Raw runner text is data: <img src=x onerror="window.__pwned=1"> <b>not bold</b> <script>window.__pwned=1</script>',
  'Next step:\n  1. restore the fixture\n  2. re-run this job from the console',
].join('\n\n')

// Every Markdown construct the Outcome text renders, with the link and image
// forms it must and must not turn into anchors.
export const MARKDOWN_EXPLANATION = [
  '## Review summary',
  '**Verdict:** APPROVE with _minor_ notes on `src/api/client.ts`.',
  ['```sh', 'npm test', '```'].join('\n'),
  '- `src/api/client.ts`\n- `src/lib/format.ts`',
  '1. rebase on main\n2. push again',
  '> the reviewer asked for one more test',
  'Links: [the pull request](https://github.com/acme/api/pull/57), <https://ci.example.com/run/9>, ' +
    '[plain http](http://example.com/x), [script link](javascript:alert(1)) and https://example.com/bare',
  'Images: ![diagram](https://example.com/d.png) ![](https://example.com/e.png) ![pixel](javascript:alert(1))',
  'first line\nsecond line',
].join('\n\n')

export const MARKDOWN_NOTE = 'note with **bold** and `code` markers'

export const LONG_NOTE = 'ci-fix-attempt-cap: 3 attempts without progress'

/** A failed job whose latest attempt carries LONG_EXPLANATION next to a
 * distinct plane note, with usage counters between its useful log rows. */
export function addLongOutcomeJob(mock: MockApi): string {
  const id = 'j-long'
  mock.jobs.push({ ...mock.jobs.find((j) => j.id === 'j-human'), id, state: 'failed', note: LONG_NOTE })
  mock.details[id] = {
    // Timed as a current plane reports it, so the capture shows the Status panel.
    timing: timing(ago(0), {
      queued_seconds: 42,
      first_started_at: ago(34.3),
      ended_at: ago(30),
      execution_seconds: 198,
    }),
    attempts: [
      mock.timedAttempt(1, 'failed', 'laptop', ago(34.3), ago(33.3), 60, {
        ok: false,
        reason: 'stale: the first attempt timed out',
      }),
      mock.timedAttempt(2, 'failed', 'macmini-1', ago(32.3), ago(30), 138, {
        ok: false,
        headline: 'CI fix failed',
        reason: LONG_EXPLANATION,
        pr: 'https://github.com/acme/web/pull/61',
        run: { headline: 'claude exited 1', result: 'I could not make the billing suite pass.\nThe fixture is missing.' },
      }),
    ],
  }
  mock.events[id] = [
    mock.ev(2, 0, 'claimed', { runner: 'macmini-1' }),
    mock.ev(2, 1, 'detail', {
      model: 'gpt-6-astra',
      session_id: '01a1c42d-07dd-7241-abd9-26fa032b6117',
      num_turns: 0,
      input_tokens: 0,
      output_tokens: 0,
      cache_read_tokens: 0,
      duration_ms: 0,
    }),
    mock.ev(2, 2, 'detail', { ...USAGE_COUNTERS }),
    mock.ev(2, 3, 'log', { line: 'claude: running the billing suite' }),
    mock.ev(2, 4, 'detail', { ...USAGE_COUNTERS, num_turns: 98 }),
    mock.ev(2, 5, 'progress', { message: 'unit: 14 failed; giving up after attempt 3' }),
    mock.ev(2, 6, 'detail', { ...USAGE_COUNTERS, duration_ms: 812345, cost_usd: 4.3175 }),
  ]
  return id
}

export const AUDIT_COUNTS = { S1: 0, S2: 2, S3: 5, S4: 1 }
export const AUDIT_REPORT = [
  '# Project audit: Alpha',
  '## Summary',
  '**8 findings** across `acme/api` and `acme/web`; see [the guide](https://autop.dev/docs/audit) ' +
    'and [a script link](javascript:alert(1)).',
  '## S2',
  '- `acme/api` src/auth/session.py: the session cookie lacks `Secure`\n- `acme/web` src/api/client.ts: no timeout',
  '<img src=x onerror="window.__pwned=1"> stays text',
].join('\n\n')

/** A project audit for the settings panel and the job page (spec 035 US7):
 * `finished` (counts, a report, three findings filed or on file and one
 * failed filing), `live` (leased, nothing reported yet) or `none` (no audit
 * at all). Returns the audit job's id, or null for `none`. */
export function addAudit(mock: MockApi, state: 'finished' | 'live' | 'none'): string | null {
  if (state === 'none') return null
  const id = state === 'live' ? 'j-audit-live' : 'j-audit'
  const base = mock.jobs.find((j) => j.id === 'j-review')!
  const finished = state === 'finished'
  mock.jobs.unshift({
    ...base,
    id,
    kind: 'project_audit',
    target: 'acme/alpha-autopilot',
    priority: 'P2',
    state: finished ? 'succeeded' : 'leased',
    repo_id: 8003,
    mutating: false,
    note: finished ? 'S1 0 · S2 2 · S3 5 · S4 1' : null,
    created_at: ago(finished ? 95 : 6),
    updated_at: ago(finished ? 80 : 1),
  })
  const action = (n: number, kind: string, number: number | null, actionState: string, last_error: string | null = null) => ({
    id: n,
    kind,
    number,
    state: actionState,
    attempts: actionState === 'done' ? 1 : 3,
    last_error,
    created_at: ago(80),
    updated_at: ago(79),
  })
  mock.details[id] = finished
    ? {
        timing: timing(ago(0), {
          queued_seconds: 30,
          first_started_at: ago(94),
          ended_at: ago(80),
          execution_seconds: 812,
        }),
        attempts: [
          mock.timedAttempt(1, 'succeeded', 'macmini-1', ago(94), ago(80), 812, {
            run: { ok: true, headline: 'Audit finished: 8 findings', turns: 41, duration_seconds: 812, cap: 60 },
            summary: 'Eight findings, two at S2.',
            report: AUDIT_REPORT,
            counts: AUDIT_COUNTS,
            dropped: 0,
          }),
        ],
        actions: [
          action(1, 'audit_file', 101, 'done'),
          action(2, 'audit_file', 102, 'done'),
          action(3, 'audit_file', 87, 'done'),
          action(4, 'audit_file', null, 'failed', 'GitHub refused the issue'),
          action(5, 'audit_summary', 12, 'done'),
        ],
      }
    : {
        timing: timing(ago(0), { queued_seconds: 12, first_started_at: ago(5), execution_seconds: 240, running: true }),
        attempts: [mock.timedAttempt(1, 'running', 'macmini-1', ago(5), null, 240, null)],
        actions: [],
      }
  return id
}

/** A hand-made board for `p-alpha`: Status lacks two options, Priority is absent. */
export function addBoardGaps(mock: MockApi): void {
  mock.boardFields['p-alpha'] = {
    Status: { present: true, missing: ['Ready for Review', 'Blocked'] },
    Priority: { present: false, missing: ['P0', 'P1', 'P2', 'P3'] },
  }
}

/** A second project whose configuration names a custom commit identity next
 * to another key the identity panel must keep. */
export function addCustomIdentityProject(mock: MockApi): string {
  const id = 'p-beta'
  mock.projects.push({
    ...mock.projects[0],
    id,
    name: 'Beta',
    slug: 'beta',
    config: {
      automerge: { enabled: false },
      git_identity: { name: 'Release Bot', email: 'release-bot@acme.example' },
    },
    config_version: 7,
  })
  return id
}

// The plane's git_identity check (atc projectconfig/identity.py): an object
// with a non-empty name and an email holding exactly one '@'.
function identityProblem(config: unknown): string | null {
  if (!config || typeof config !== 'object' || !('git_identity' in config)) return null
  const value = (config as Json).git_identity
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'config:git_identity must be an object'
  const { name, email } = value as Json
  if (typeof name !== 'string' || name.trim() === '') return 'config:git_identity.name must be a non-empty string'
  if (typeof email !== 'string' || email.trim() === '') return 'config:git_identity.email must be a non-empty string'
  if (email.split('@').length !== 2) return "config:git_identity.email must contain exactly one '@'"
  return null
}

/** A board card and a queue item whose title and target are one long word. */
export function addLongProjectWork(mock: MockApi): void {
  const cards = mock.board.cards as Json[]
  cards.push(mock.card(6, 'Todo', 'P0', 'acme/api', 77, `Rework ${LONG_WORD} before the release`))
  mock.board.total = cards.length
  const items = mock.queue.items as Json[]
  items.push({
    position: items.length + 1,
    source: 'board',
    kind: 'implement',
    target: `acme/${LONG_WORD}#77`,
    priority: 'P0',
    epic: null,
    job_id: null,
    waiting_on: `the ${LONG_WORD} runner to come back online`,
  })
}

/** A pull request whose title, repository and reasons are long and unbroken. */
export function addLongPulls(mock: MockApi): void {
  mock.pulls.pulls.splice(
    1,
    0,
    mock.pull(LONG_TARGET_REPO, 4242, 'wait', [
      `checks-pending:Autop / ci-fix, ${LONG_WORD}`,
      'human-not-approved-current-head:marialopezplatformengineering20261006ab',
      'review-changes-requested:alice',
      'base-behind:main',
      'epic-sibling-open:acme/api#60',
      `label-missing:${LONG_WORD}`,
    ], 2, { title: `Rework ${LONG_WORD} before the release` }),
  )
}

// Long labels at their real limits, unbroken: a 39-character GitHub login, a
// 100-character repository name, and project and runner names at the
// console's 100- and 63-character limits.
export const LONG_LOGIN = 'marialopezplatformengineering20261006ab'
export const LONG_REPO = `acme/${'observabilitypipeline'.repeat(4)}agent01234567890`

/** Signs in as LONG_LOGIN and renames acme/api to LONG_REPO wherever the
 * stub shows it, with long project and runner names beside them. */
export function addLongLabels(mock: MockApi): void {
  const me = mock.me.bind(mock)
  mock.me = () => {
    const value = me()
    return { ...value, tenant: { ...value.tenant, login: LONG_LOGIN } }
  }
  const api = mock.repos[800].find((r) => r.full_name === 'acme/api')!
  api.full_name = LONG_REPO
  mock.projects[0].name = `Alpha ${LONG_REPO.slice(5)}`.slice(0, 100)
  for (const job of mock.jobs) job.target = String(job.target).replace('acme/api', LONG_REPO)
  for (const runner of mock.runners) {
    runner.name = `${String(runner.name)}-${'buildfarm'.repeat(6)}`.slice(0, 63)
    const capabilities = runner.capabilities as { repos: string[] }
    capabilities.repos = capabilities.repos.map((r) => (r === 'acme/api' ? LONG_REPO : r))
  }
  for (const card of mock.board.cards as Json[]) {
    if (card.repo !== 'acme/api') continue
    card.repo = LONG_REPO
    card.url = String(card.url).replace('acme/api', LONG_REPO)
  }
  for (const item of mock.queue.items as Json[]) {
    for (const key of ['target', 'epic']) {
      if (typeof item[key] === 'string') item[key] = item[key].replace('acme/api', LONG_REPO)
    }
  }
}

// Spec 028 US12: macmini-1's latest samples. The host's wins for CPU (45 %),
// RAM (12.3 / 16 GB) and the host disk (184 GB free); the container's own
// engine disk wins (0.3 GB free, low). The runner's other figures differ so a
// wrong precedence shows.
const sample = (minutes: number, load1: number, available: number, disk: Json, extra: Json = {}) => ({
  at: ago(minutes),
  cpu: { load1, cores: 8 },
  mem: { total: 16e9, available },
  disk,
  ...extra,
})
const miniLoad = () => ({
  host: sample(0.4, 3.6, 3.7e9, { home: { total: 494.4e9, free: 184e9 }, engine: { total: 62.7e9, free: 0.4e9 } }, {
    hygiene: { at: ago(120), removed: 2, freed: 4.1e9, kept: ['0.4.0 (pinned)', '0.3.2 (previous)'] },
  }),
  runner: sample(0.3, 1, 8e9, { engine: { total: 62.7e9, free: 0.3e9 }, state: { total: 494.4e9, free: 50e9 } }),
})

/** `GET …/runners/{id}/load`: `count` samples 30 s apart from the runner's
 * latest source, oldest first, ending at its latest CPU and RAM; none without
 * one. */
export function loadSeries(runner: Json, count = 120): Json {
  const load = runner.load as { host: Json | null; runner: Json | null } | undefined
  const source = load?.host ? 'host' : 'runner'
  const latest = (load?.host ?? load?.runner) as { cpu: { load1: number; cores: number }; mem: Json; disk: Json } | null
  if (!latest) return { samples: [] }
  const samples = Array.from({ length: count }, (_, i) => {
    const wave = i === count - 1 ? 0 : Math.sin(i / 9)
    return {
      source,
      at: ago((count - 1 - i) / 2),
      cpu: { load1: Math.max(0, latest.cpu.load1 + wave * 2), cores: latest.cpu.cores },
      mem: latest.mem,
      disk: latest.disk,
    }
  })
  return { samples }
}

// An unbroken runner name, for the wrapping checks.
export const LONG_RUNNER = `buildfarm-${'eastgpu'.repeat(12)}`

/** Adds a pending, a draining (long name, repositories and runtimes, low
 * engine disk), a revoked, a protocol-15 runner (no login state), a loaded
 * healthy one (the runner's own sample only), a waiting update, a running
 * restart, a failed update, a forced restart and a helper-less container
 * runner after the online and offline ones. */
export function addRunnerStates(mock: MockApi): void {
  const base = mock.runners[0]
  const unloaded = { load: { runner: null, host: null }, active_jobs: 0 }
  mock.runners.push(
    {
      ...base,
      id: 'r-new',
      name: 'studio-2',
      status: 'pending',
      drain_requested: false,
      capabilities: { repos: [], runtimes: [], max_concurrent_jobs: null },
      os: null,
      arch: null,
      protocol: null,
      build_tag: null,
      version: null,
      latest_version: null,
      update_available: false,
      enrollment_pending: true,
      registered_at: null,
      last_seen_at: null,
      ...unloaded,
    },
    {
      ...base,
      id: 'r-drain',
      name: LONG_RUNNER,
      status: 'draining',
      drain_requested: true,
      max_concurrent_jobs: 4,
      policy: { repo_ids: null, runtimes: null },
      capabilities: {
        repos: [`acme/${LONG_WORD}`, 'acme/api', 'acme/web'],
        runtimes: ['claude', 'codex', 'gemini', 'opencode', 'aider', `custom-${LONG_WORD}`],
        max_concurrent_jobs: 4,
      },
    },
    { ...base, id: 'r-gone', name: 'retired-box', status: 'revoked', last_seen_at: ago(60 * 24 * 30) },
    {
      ...base,
      id: 'r-legacy',
      name: 'legacy-box',
      policy: { repo_ids: null, runtimes: null },
      capabilities: { repos: ['acme/api'], runtimes: ['claude'], max_concurrent_jobs: 1, runtime_auth: {} },
      execution: null,
      protocol: 15,
      ...unloaded,
    },
    {
      ...base,
      id: 'r-studio',
      name: 'studio-loaded',
      capabilities: { repos: ['acme/api'], runtimes: ['claude'], max_concurrent_jobs: 4, runtime_auth: {} },
      policy: { repo_ids: null, runtimes: null },
      max_concurrent_jobs: 4,
      load: {
        host: null,
        runner: sample(0.2, 2.4, 8e9, { engine: { total: 494.4e9, free: 310e9 }, state: { total: 494.4e9, free: 310e9 } }),
      },
      active_jobs: 3,
    },
    // Spec 028 US11: one card per control state, and a container runner
    // without the update helper.
    controlled('r-wait', 'mini-waiting', 'upgrading', control('upgrade', 'safe', 'waiting', 4)),
    controlled('r-boot', 'mini-restarting', 'restarting', control('restart', 'safe', 'running', 2)),
    controlled('r-fail', 'mini-failed', 'online', control('upgrade', 'safe', 'failed', 30, { reason: CONTROL_FAILURE })),
    controlled('r-force', 'mini-forced', 'restarting', control('restart', 'force', 'requested', 1)),
    controlled('r-nohelp', 'mini-no-helper', 'online', null, { helper: false }),
  )
  function controlled(id: string, name: string, status: string, record: Json | null, extra: Json = {}): Json {
    return { ...base, ...unloaded, id, name, status, control: record, ...extra }
  }
}

/** Configured-project edge cases for the compact runner overview. */
export function addRunnerOverviewFixtures(mock: MockApi): void {
  const alpha = mock.projects[0]
  mock.projects = [
    alpha,
    { ...alpha, id: 'p-shared', name: 'Shared name', slug: 'shared', repo_ids: [8001, 8010], control_repo_id: 8011 },
    { ...alpha, id: 'p-control', name: 'Control only', slug: 'control', repo_ids: [8020], control_repo_id: 8002 },
    { ...alpha, id: 'p-paused', name: 'Paused project', slug: 'paused', status: 'paused', paused_reason: 'operator pause', repo_ids: [8030], control_repo_id: 8031 },
    { ...alpha, id: 'p-same-name', name: 'Shared name', slug: 'same-name', repo_ids: [8040], control_repo_id: 8041 },
    { ...alpha },
  ]
  const base = mock.runners[0]
  mock.runners = [
    { ...base, policy: { repo_ids: [8001, 8002], runtimes: null } },
    { ...mock.runners[1], policy: { repo_ids: [], runtimes: null } },
    { ...base, id: 'r-pending', name: 'pending-no-reports', status: 'pending', policy: { repo_ids: [8002], runtimes: null }, capabilities: { repos: [], runtimes: [], max_concurrent_jobs: null } },
    { ...base, id: 'r-unmatched', name: 'unmatched', policy: { repo_ids: [999999], runtimes: null } },
    { ...base, id: 'r-absent', name: 'absent-policy', policy: { runtimes: null } },
    { ...base, id: 'r-revoked', name: 'revoked-overview', status: 'revoked', drain_requested: false },
  ]
}

/** Runner detail projects: one fully ready, one partially ready, and one
 * unmatched. Repository responses remain behind the workspace-scoped routes. */
export function addRunnerConfiguredProjectFixtures(mock: MockApi): void {
  const alpha = mock.projects[0]
  if (!mock.repos[800].some((candidate) => candidate.id === 8005)) {
    mock.repos[800].push(repo(8005, 'acme/beta-autopilot', ALL))
  }
  mock.projects = [
    alpha,
    { ...alpha, id: 'p-beta', name: 'Beta', slug: 'beta', repo_ids: [8001, 8002], control_repo_id: 8005 },
    { ...alpha, id: 'p-unmatched', name: 'Unmatched', slug: 'unmatched', repo_ids: [8004], control_repo_id: 8005 },
  ]
  ;(mock.runners[0].capabilities as Json).repos = ['acme/api', 'acme/web', 'acme/alpha-autopilot']
  ;(mock.runners[1].capabilities as Json).repos = []
}

// A failed update's plane reason: long and unbroken, with markup that must
// stay text.
export const CONTROL_FAILURE = `health check failed after upgrade; rolled back to 0.4.0 <b>image</b> sha256:${'f00d'.repeat(16)}`

/** A control record `minutes` old (spec 028 contract A). */
export function control(action: string, mode: string, state: string, minutes: number, extra: Json = {}): Json {
  return {
    action,
    mode,
    state,
    target: action === 'upgrade' ? '0.5.0' : null,
    from_version: '0.4.0',
    to_version: state === 'succeeded' && action === 'upgrade' ? '0.5.0' : null,
    reason: null,
    requested_at: ago(minutes + 1),
    updated_at: ago(minutes),
    ...extra,
  }
}

// A runtime's login refusal, as the runner reports it (spec 029).
export const AUTH_FAILURE = 'unexpected status 401 Unauthorized: Missing bearer or basic authentication in header'

/** An open login escalation for the online runner's failed codex login. */
export function addLoginEscalation(mock: MockApi): void {
  mock.escalations.unshift({
    target: 'runner:r-mini/runtime:codex',
    policy_id: 'runner-provider-auth',
    status: 'open',
    reason: `codex login failed: ${AUTH_FAILURE}`,
    project_id: null,
    created_at: ago(3),
    runner_name: 'macmini-1',
    runtime: 'codex',
  })
}

/** A fixed UTC time on 2026-10-02, the day of the timing fixtures. */
export const at = (time: string) => `2026-10-02T${time}+00:00`

/** A job's `timing` as a plane with attempt timing reports it (contract §1.1). */
export function timing(as_of: string, extra: Json = {}): Json {
  return {
    as_of,
    queued_seconds: 0,
    first_started_at: null,
    ended_at: null,
    execution_seconds: null,
    running: false,
    heartbeat_at: null,
    lease_expires_at: null,
    ...extra,
  }
}

/** Jobs whose detail carries `timing` and attempt times, at fixed times:
 * `j-done` succeeded (viewed at 14:01:35), `j-retry` lost then succeeded
 * (14:00:00), `j-wait` never claimed and `j-run` running (both 12:05:20). */
export function addTimedJobs(mock: MockApi): void {
  const base = mock.jobs.find((j) => j.id === 'j-review')!
  const job = (id: string, state: string, created: string, updated: string) =>
    mock.jobs.push({ ...base, id, state, note: null, created_at: at(created), updated_at: at(updated) })
  const outcome = { ok: true, headline: 'Review posted: APPROVE' }
  // A populated log, each line stamped at a fixed time.
  const log = (id: string, attempt: number, lines: [string, string, string?][]) => {
    mock.events[id] = lines.map(([time, line, kind = 'log'], sequence) => ({
      ...mock.ev(attempt, sequence, kind, { line }),
      occurred_at: at(time),
    }))
  }

  job('j-done', 'succeeded', '12:00:00', '12:01:36')
  mock.details['j-done'] = {
    attempts: [mock.timedAttempt(1, 'succeeded', 'mac-mini', at('12:00:30'), at('12:01:35'), 65, outcome)],
    timing: timing(at('14:01:35'), {
      queued_seconds: 30,
      first_started_at: at('12:00:30'),
      ended_at: at('12:01:35'),
      execution_seconds: 65,
    }),
  }
  log('j-done', 1, [
    ['12:00:31', 'reviewing acme/api#57'],
    ['12:01:34', 'review posted'],
  ])

  job('j-retry', 'succeeded', '12:00:00', '12:06:36')
  mock.details['j-retry'] = {
    attempts: [
      mock.timedAttempt(1, 'lost', 'laptop', at('12:00:30'), at('12:01:10'), 40, null),
      mock.timedAttempt(2, 'succeeded', 'mac-mini', at('12:06:10'), at('12:06:35'), 25, outcome),
    ],
    timing: timing(at('14:00:00'), {
      queued_seconds: 30,
      first_started_at: at('12:00:30'),
      ended_at: at('12:06:35'),
      execution_seconds: 65,
    }),
  }

  job('j-wait', 'queued', '12:03:20', '12:03:20')
  mock.details['j-wait'] = { attempts: [], timing: timing(at('12:05:20'), { queued_seconds: 120 }) }

  job('j-run', 'leased', '12:04:50', '12:05:00')
  mock.details['j-run'] = {
    attempts: [mock.timedAttempt(1, 'running', 'mac-mini', at('12:05:00'), null, 20, null)],
    timing: timing(at('12:05:20'), {
      queued_seconds: 10,
      first_started_at: at('12:05:00'),
      execution_seconds: 20,
      running: true,
      heartbeat_at: at('12:05:10'),
      lease_expires_at: at('12:06:00'),
    }),
  }
  log('j-run', 1, [
    ['12:05:01', 'claude: running the billing suite'],
    ['12:05:15', 'unit: 3 of 14 passed', 'progress'],
  ])
}

/** The usage-counter payload as reported on the issue. */
export const USAGE_COUNTERS = {
  num_turns: 97,
  input_tokens: 194,
  output_tokens: 4508,
  usage_reported: true,
  cache_read_tokens: 9792184,
  cache_creation_tokens: 565830,
}

/** Overview attention sources in every state: a paused project, offline,
 * revoked and draining runners, open and resolved escalations, and more
 * failed and active jobs than the eight the Overview asks for. */
export function addAttentionMix(mock: MockApi): void {
  mock.projects.push({
    ...mock.projects[0],
    id: 'p-beta',
    name: 'Beta',
    slug: 'beta',
    status: 'paused',
    paused_reason: 'paused by maria for a release freeze',
  })
  mock.runners.push(
    { ...mock.runners[1], id: 'r-gone', name: 'retired-box', status: 'revoked' },
    { ...mock.runners[0], id: 'r-drain', name: 'studio-drain', status: 'draining', drain_requested: true },
  )
  mock.escalations.push(
    { ...mock.escalations[0], target: 'acme/api#70', policy_id: 'review-loop-cap', project_id: null, created_at: ago(5) },
    { ...mock.escalations[0], target: 'acme/api#12', status: 'resolved', created_at: ago(600) },
  )
  const base = mock.jobs.find((j) => j.id === 'j-human')!
  for (const [n, state] of ['failed', 'leased', 'failed', 'exhausted', 'leased', 'failed'].entries()) {
    mock.jobs.push({ ...base, id: `j-mix-${n}`, target: `acme/api#${80 + n}`, state, updated_at: ago(40 + n) })
  }
}

/** Spec 024 US5: more problems than the Overview shows. Twelve open
 * escalations (the stub's one first), seven offline runners beside pending,
 * draining and revoked ones, and seven paused projects with long reasons. */
export const OVERVIEW_ESCALATIONS = 12
export function addOverviewProblems(mock: MockApi): void {
  const base = mock.escalations[0]
  for (let n = 1; n < OVERVIEW_ESCALATIONS; n++) {
    mock.escalations.push({ ...base, target: `issue:acme/api#${100 + n}`, status: 'open', policy_id: `policy-${n}`, created_at: ago(30 + n) })
  }
  const runner = mock.runners[1]
  for (let n = 1; n < 7; n++) mock.runners.push({ ...runner, id: `r-off-${n}`, name: `offline-${n}`, status: 'offline' })
  mock.runners.push(
    { ...runner, id: 'r-pend', name: 'pending-box', status: 'pending', enrollment_pending: true },
    { ...runner, id: 'r-drain', name: 'draining-box', status: 'draining', drain_requested: true },
    { ...runner, id: 'r-gone', name: 'revoked-box', status: 'revoked' },
  )
  for (let n = 0; n < 7; n++) {
    mock.projects.push({
      ...mock.projects[0],
      id: `p-paused-${n}`,
      name: `Paused ${n}`,
      slug: `paused-${n}`,
      status: 'paused',
      paused_reason: `paused for ${LONG_WORD} until the release freeze ends`,
    })
  }
}

// A repository name at GitHub's 100-character limit, with no break in it.
export const LONG_TARGET_REPO = `acme/${'releaseorchestration'.repeat(5)}`
export const UNSAFE_TARGET = 'javascript:alert(1)//acme/web#7'

// Escalation targets for spec 010 in the plane's `issue:`/`pr:` scope
// spelling (spec 039): a pull request (acme/api#57 is the reviewed PR), a
// long repository at GitHub's limit, a bare reference as older planes sent,
// targets that are not owner/repo#number references, and a resolved one
// that must stay hidden.
export const PR_TARGET = 'pr:acme/api#57'
export const PR_TARGET_TEXT = 'acme/api#57'
export const LONG_ESCALATION_TARGET = `pr:${LONG_TARGET_REPO}#4242`
export const BARE_TARGET = 'acme/api#13'
export const MALFORMED_TARGETS = [
  UNSAFE_TARGET,
  'acme/web pull 61',
  `pr:${UNSAFE_TARGET}`,
  'issue:acme/web pull 61',
  'pr:acme/api#57/extra',
  'project:11111111-1111-4111-8111-111111111111/org:acme',
]

/** A target's visible reference: the bare owner/repo#N without its scope. */
export const targetText = (target: string): string => target.replace(/^(?:issue|pr):(?=[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#\d+$)/, '')

/** Open escalations with the targets above, newest first, ending with the
 * stub's acme/web#61 in `issue:` spelling, plus a resolved one on a valid
 * target. */
export function addEscalationTargets(mock: MockApi): void {
  const base = {
    target: 'issue:acme/web#61',
    policy_id: 'ci-fix-attempt-cap',
    status: 'open',
    reason: 'three CI fixes without progress',
    project_id: 'p-alpha',
    created_at: ago(30),
  }
  mock.escalations = [
    { ...base, target: PR_TARGET, policy_id: 'review-loop-cap', reason: 'review loop exhausted', created_at: ago(2) },
    { ...base, target: LONG_ESCALATION_TARGET, policy_id: 'merge-conflict', project_id: null, created_at: ago(4) },
    ...MALFORMED_TARGETS.map((target, n) => ({
      ...base,
      target,
      policy_id: `retro-cap-${n}`,
      project_id: n % 2 ? null : 'p-alpha',
      created_at: ago(6 + n),
    })),
    { ...base, target: BARE_TARGET, policy_id: 'manual', project_id: null, created_at: ago(20) },
    base,
    { ...base, target: 'acme/api#12', status: 'resolved', created_at: ago(600) },
  ]
}

/** Every job state the table distinguishes, newest first as the API returns
 * them, so attention states sit between ordinary ones: a long-named
 * repository target, a target that is not a GitHub reference, and one job in
 * a second, long-named project. Returns the job ids in API order. */
export function addMixedJobs(mock: MockApi): string[] {
  const base = mock.jobs.find((j) => j.id === 'j-queued')!
  const job = (id: string, kind: string, target: string, state: string, minutes: number, extra: Json = {}) => ({
    ...base,
    id,
    kind,
    target,
    state,
    created_at: ago(minutes + 5),
    updated_at: ago(minutes),
    ...extra,
  })
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: `Beta${'releaseorchestration'.repeat(4)}`, slug: 'beta' })
  mock.jobs = [
    ...mock.jobs,
    job('j-exhausted', 'address_issue_comment', `${LONG_TARGET_REPO}#1024`, 'exhausted', 4),
    job('j-failed', 'implement', 'acme/web#88', 'failed', 20, { priority: 'P0' }),
    job('j-beta', 'pre_review', 'acme/web#90', 'cancelled', 45, { project_id: 'p-beta' }),
    job('j-unsafe', 'retro', UNSAFE_TARGET, 'skipped', 50, { priority: 'P3' }),
  ].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
  return mock.jobs.map((j) => String(j.id))
}

/** Spec 032 US5: a project accepted before every App covers its control
 * repository, `acme/beta-autopilot`, which only Autop ATC reaches. */
export function addWaitingProject(mock: MockApi): void {
  mock.repos[800].push(repo(8005, 'acme/beta-autopilot', { atc: true, coder: false, reviewer: false }))
  mock.projects.push({
    ...mock.projects[0],
    id: 'p-waiting',
    name: 'Beta',
    slug: 'beta',
    status: 'paused',
    paused_reason: 'control_repo_uncovered',
    control_repo_id: 8005,
  })
}

// Spec 024 US3: job rows across two projects with every runner attribution
// the plane reports, non-issue and unsafe targets, an unknown project and an
// older plane's row without attribution, all at the API's newest-first order.
export const CONTEXT_PROJECT = `Gamma ${'platformservices'.repeat(6)}`.slice(0, 100)
export const CONTEXT_RUNNER = `studio-${'buildfarm'.repeat(7)}`.slice(0, 63)
export const CONTEXT_TARGETS = {
  repoOnly: 'acme/docs',
  retro: 'retro:project',
  noop: 'noop:marker',
  malformed: 'acme/web#12a',
  offsite: 'https://evil.example/acme/api#4',
  dots: '../..',
  unsafe: UNSAFE_TARGET,
}

/** Attribution on the stub's jobs plus context rows; returns ids in API order. */
export function addJobContext(mock: MockApi): string[] {
  mock.projects.push({ ...mock.projects[0], id: 'p-gamma', name: CONTEXT_PROJECT, slug: 'gamma' })
  const attribute = (id: string, runner: Json) => Object.assign(mock.jobs.find((j) => j.id === id)!, { runner })
  attribute('j-live', { id: 'r-mini', name: 'macmini-1', source: 'current' })
  attribute('j-review', { id: 'r-old', name: 'laptop', source: 'latest' })
  attribute('j-human', { id: 'r-deleted', name: null, source: 'latest' })
  attribute('j-queued', { id: null, name: null, source: 'none' })
  const base = mock.jobs.find((j) => j.id === 'j-queued')!
  const job = (id: string, kind: string, target: string, state: string, minutes: number, extra: Json = {}) => ({
    ...base,
    id,
    kind,
    target,
    state,
    runner: { id: null, name: null, source: 'none' },
    created_at: ago(minutes + 5),
    updated_at: ago(minutes),
    ...extra,
  })
  const current = { id: 'r-long', name: CONTEXT_RUNNER, source: 'current' }
  mock.jobs = [
    ...mock.jobs,
    job('j-gamma', 'pr_review', 'acme/web#91', 'leased', 3, { project_id: 'p-gamma', runner: current }),
    job('j-repo', 'epic_finalize', CONTEXT_TARGETS.repoOnly, 'failed', 6, { project_id: 'p-gamma' }),
    job('j-retro', 'retro', CONTEXT_TARGETS.retro, 'succeeded', 8, {
      runner: { id: 'r-mini', name: 'macmini-1', source: 'latest' },
    }),
    job('j-noop', 'noop', CONTEXT_TARGETS.noop, 'skipped', 9),
    job('j-orphan', 'implement', 'acme/api#77', 'cancelled', 14, { project_id: 'p-missing' }),
    job('j-malformed', 'ci_fix', CONTEXT_TARGETS.malformed, 'exhausted', 16),
    job('j-offsite', 'implement', CONTEXT_TARGETS.offsite, 'cancelled', 18),
    job('j-unsafe', 'retro', CONTEXT_TARGETS.unsafe, 'skipped', 22),
    job('j-dotted', 'noop', CONTEXT_TARGETS.dots, 'skipped', 24),
  ].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
  // An older plane's row: no attribution field at all.
  delete mock.jobs.find((j) => j.id === 'j-noop')!.runner
  return mock.jobs.map((j) => String(j.id))
}

// Board sweep history (spec 024 US4): a running sweep, a failed one with a
// long, markup-looking error, and a finished one, across two projects.
export const SWEEP_ERROR = `GitHub board read failed: <img src=x onerror="window.__pwned=1"> ${LONG_WORD}`

/** Sweeps from p-alpha and a long-named p-gamma; returns ids in API order. */
export function addSweepHistory(mock: MockApi): string[] {
  if (!mock.projects.some((p) => p.id === 'p-gamma')) {
    mock.projects.push({ ...mock.projects[0], id: 'p-gamma', name: CONTEXT_PROJECT, slug: 'gamma' })
  }
  mock.sweeps = [
    { id: 's-run', project_id: 'p-gamma', report: null, started_at: ago(0.5), finished_at: null },
    { id: 's-err', project_id: 'p-alpha', report: { error: SWEEP_ERROR }, started_at: ago(4), finished_at: ago(3.9) },
    { id: 's-ok', project_id: 'p-alpha', report: { picked: 1 }, started_at: ago(20), finished_at: ago(19.9) },
  ]
  return mock.sweeps.map((s) => String(s.id))
}

// Worktree cleanup (`reap_worktrees`, the plane's housekeeping) of p-alpha:
// acme/api's newest reap succeeded over an older failed one; acme/web has
// none. A long count note checks wrapping.
export const REAP_NOTE = 'removed 1, preserved 1, kept 1, pruned 2 of 3 worktrees'

/** Prepends p-alpha's reap jobs; returns their ids, newest first. */
export function addWorktreeCleanup(mock: MockApi): string[] {
  const base = mock.jobs.find((j) => j.id === 'j-queued')!
  const reap = (id: string, state: string, minutes: number, note: string | null) => ({
    ...base,
    id,
    kind: 'reap_worktrees',
    target: 'acme/api',
    priority: 'P2',
    state,
    repo_id: 8001,
    runtime: null,
    mutating: false,
    note,
    runner: { id: 'r-mini', name: 'macmini-1', source: 'latest' },
    created_at: ago(minutes + 1),
    updated_at: ago(minutes),
  })
  const reaps = [reap('j-reap-new', 'succeeded', 0.5, REAP_NOTE), reap('j-reap-old', 'failed', 400, 'could not refresh origin')]
  mock.jobs = [...reaps, ...mock.jobs]
  return reaps.map((j) => String(j.id))
}

// Spec 031: in-flight work in every running and queued shape interleaved by
// creation time with finished work, across two projects.
export const INFLIGHT_PROJECT = `Delta ${'operationsplatform'.repeat(4)}`

/** On top of the default jobs; returns the expected `/jobs` row keys
 * (`/jobs/<id>`) per part. */
export function addInFlightMix(mock: MockApi): { running: string[]; queued: string[]; done: string[] } {
  if (!mock.projects.some((p) => p.id === 'p-delta')) {
    mock.projects.push({ ...mock.projects[0], id: 'p-delta', name: INFLIGHT_PROJECT, slug: 'delta' })
  }
  const base = mock.jobs.find((j) => j.id === 'j-queued')!
  const job = (id: string, kind: string, state: string, created: number, extra: Json = {}) => ({
    ...base,
    id,
    kind,
    target: `acme/web#${100 + Math.round(created)}`,
    state,
    created_at: ago(created),
    updated_at: ago(Math.max(created - 2, 0)),
    ...extra,
  })
  // Default jobs were created 6 (j-live), 7 (j-queued), 17 (j-review) and
  // 35 (j-human) minutes ago.
  mock.jobs = [
    ...mock.jobs,
    job('j-old-leased', 'implement', 'leased', 40),
    job('j-reconciling', 'pr_review', 'reconciling', 10),
    job('j-cancelling', 'ci_fix', 'leased', 25, { cancel_requested: true }),
    job('j-queued-old', 'implement', 'queued', 55),
    job('j-queued-new', 'implement', 'queued', 1),
    job('j-archived', 'retro', 'archived', 15),
    job('j-ok', 'pr_review', 'succeeded', 3),
    job('j-fail', 'implement', 'failed', 12),
    job('j-exhaust', 'address_review', 'exhausted', 20),
    job('j-cancel', 'pre_review', 'cancelled', 28),
    // Spec 045 US4: a ruling on a coder's decline, filterable by its kind.
    job('j-ruling', 'review_arbitration', 'succeeded', 30, { note: 'ruled: 1 overruled, 0 upheld' }),
    job('j-skip', 'noop', 'skipped', 45),
    job('j-other', 'conflict_fix', 'leased', 8, { project_id: 'p-delta' }),
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
  const j = (id: string) => `/jobs/${id}`
  return {
    running: [j('j-live'), j('j-other'), j('j-reconciling'), j('j-cancelling'), j('j-old-leased')],
    queued: [j('j-queued-old'), j('j-queued'), j('j-queued-new')],
    done: [
      j('j-ok'),
      j('j-fail'),
      j('j-archived'),
      j('j-review'),
      j('j-exhaust'),
      j('j-cancel'),
      j('j-ruling'),
      j('j-human'),
      j('j-skip'),
    ],
  }
}

/** Job ids in the Jobs page's grouped order (spec 031): running as given,
 * queued oldest first, then the rest as given. */
export function inGroups(mock: MockApi, ids: string[]): string[] {
  const state = (id: string) => String(mock.jobs.find((j) => j.id === id)!.state)
  const created = (id: string) => String(mock.jobs.find((j) => j.id === id)!.created_at)
  const queued = ids.filter((id) => state(id) === 'queued')
  queued.sort((a, b) => created(a).localeCompare(created(b)) || a.localeCompare(b))
  return [
    ...ids.filter((id) => ['leased', 'reconciling'].includes(state(id))),
    ...queued,
    ...ids.filter((id) => !['queued', 'leased', 'reconciling'].includes(state(id))),
  ]
}

export type MockOptions = {
  signedIn?: boolean
  empty?: boolean
  failures?: Record<string, { status: number; detail: unknown }>
}

export class MockApi {
  signedIn: boolean
  platformAdmin = false
  requests: Recorded[] = []
  tenant: Json
  workspaces: Json[]
  waitlist: Json[]
  approvedMembers: Json[]
  failures: Record<string, { status: number; detail: unknown }>
  /** Requests deliberately failed at the network layer. */
  aborts = new Set<string>()
  /** Requests (`METHOD /path`) that wait until released; see `hold`. */
  holds: Record<string, Promise<void>> = {}
  orgs: Json[]
  verifyUpdates: Record<number, { org?: Json; repos?: Json[] }> = {}
  orgCandidates: Json[] = []
  candidateInstallations: Record<number, Json> = {}
  repos: Record<number, Json[]>
  projects: Json[]
  members: Record<string, Json[]>
  memberCandidates: Record<string, Json[]>
  // Every waitlist-approved account, whoever admitted it: what the plane
  // resolves an exact login against (spec 076). Never served as a list.
  approvedAccounts: Json[]
  servingRunners: Record<string, Json[]>
  runners: Json[]
  /** Override create-response identity; null omits it. */
  runnerEnrollmentId: unknown = undefined
  jobs: Json[]
  /** Workspace sweep history (GET /sweeps); none unless a test adds some. */
  sweeps: Json[] = []
  /** Answer GET /jobs as a plane released before `exclude_kind`. */
  ignoresExcludeKind = false
  escalations: Json[]
  events: Record<string, Json[]>
  /** Per-job overrides of the detail response (`attempts`, `actions`). */
  details: Record<string, Json> = {}
  /** On a resume, re-send this many events the client already has. */
  replay = 0
  streamCalls: { url: URL; lastEventId: string | undefined }[] = []
  /** Override an SSE end notice; access_revoked may also remove one workspace. */
  streamEndState: string | null = null
  streamRevokesWorkspace: string | null = null
  /** Keep streams open-ended (no `end`) and slow to retry, as a live job's. */
  holdStream = false
  board: Json
  queue: Json
  /** Overrides of the board-create response (`url`, `error`). */
  boardCreate: Json = {}
  /** Per-project board health fields; a project without an entry is ready. */
  boardFields: Record<string, Record<string, { present: boolean; missing: string[] }>> = {}
  /** Project ids whose board GitHub reports as closed. */
  boardClosed = new Set<string>()
  /** The project's pull-request snapshots (spec 037 US4), newest first. */
  pulls: { pulls: Json[]; truncated: boolean }
  /** Samples in each runner's one-hour load window (spec 028 US12). */
  loadPoints = 120
  /** When set, every runner's load window answers exactly these samples. */
  loadSamples: Json[] | null = null
  /** Spec 042 US7: per-project conversations, newest first, and the route
   * view the list carries; a project without an entry has none. */
  authoring: Record<string, { sessions: Json[]; route: Json }> = {}
  setupFacts: Record<string, Json> = {}
  /** Explicit workspace-history responses. The primary workspace otherwise
   * derives its response from `authoring`, like the service's project join. */
  workspaceHistories: Record<string, Json[] | undefined> = {}
  /** Spec 042 US8: each conversation's transcript and live-turn view, by
   * session id; a session without an entry has no message and no live turn. */
  transcripts: Record<string, Json[]> = {}
  liveTurns: Record<string, Json | null> = {}
  /** Spec 042 US9 and spec 044 US8: proposed issues/setup writes, filing
   * progress, and what each confirmation planned. */
  proposals: Record<string, Json> = {}
  plans: Record<string, Json> = {}
  filings: Record<string, Json> = {}
  filingPlans: Record<string, number[][]> = {}
  writingPlans: Record<string, string[][]> = {}
  /** Conversations whose hidden pending authoring action refuses deletion. */
  busyAuthoringDeletes = new Set<string>()
  /** External work is deliberately independent of conversation deletion. */
  githubArtifacts = new Set(['acme/api#90', 'acme/api#91', 'acme/web#40'])

  constructor(options: MockOptions = {}) {
    this.signedIn = options.signedIn ?? true
    this.failures = options.failures ?? {}
    const empty = options.empty ?? false
    this.tenant = { id: 't-1', login: 'maria', name: 'Maria Lopez', avatar_url: null }
    this.workspaces = [{ id: WS, name: 'maria', is_default: true, role: 'owner' }]
    this.waitlist = [
      {
        github_user_id: 101,
        login: 'octocat',
        name: 'The Octocat',
        avatar_url: null,
        attempts: 3,
        first_seen_at: ago(180),
        last_seen_at: ago(20),
        previously_approved: false,
      },
      {
        github_user_id: 202,
        login: 'hubot',
        name: null,
        avatar_url: null,
        attempts: 1,
        first_seen_at: ago(60),
        last_seen_at: ago(60),
        previously_approved: true,
      },
    ]
    this.approvedMembers = [
      {
        tenant_id: 't-1',
        github_user_id: 303,
        login: 'maria',
        name: 'Maria Lopez',
        avatar_url: null,
        access_level: 'admin',
        registered_at: ago(1000),
        approved_at: null,
        approved_by_login: null,
        protected: false,
      },
      {
        tenant_id: 'tenant-operator',
        github_user_id: 14872445,
        login: 'operator',
        name: 'Autop Operator',
        avatar_url: null,
        access_level: 'admin',
        registered_at: ago(2000),
        approved_at: ago(1900),
        approved_by_login: 'operator',
        protected: true,
      },
      {
        tenant_id: 'tenant-alice',
        github_user_id: 404,
        login: 'alice',
        name: 'Alice Example',
        avatar_url: null,
        access_level: 'member',
        registered_at: ago(900),
        approved_at: ago(800),
        approved_by_login: 'maria',
        protected: false,
      },
    ]
    this.orgs = empty
      ? []
      : [
          {
            id: 800,
            login: 'acme',
            role: 'admin',
            verified_at: ago(90),
            installations: { atc: inst(1), coder: inst(2, 'selected'), reviewer: inst(3) },
            install_urls: installUrls(800),
            can_create_control_repo: true,
          },
          {
            id: 801,
            login: 'acme-labs',
            role: 'admin',
            verified_at: ago(300),
            installations: { atc: inst(4), coder: inst(5, 'selected'), reviewer: null },
            install_urls: installUrls(801),
            can_create_control_repo: false,
          },
        ]
    this.repos = {
      800: [
        repo(8001, 'acme/api', ALL),
        repo(8002, 'acme/web', ALL),
        repo(8003, 'acme/alpha-autopilot', ALL),
        repo(8004, 'acme/docs', { atc: true, coder: false, reviewer: true }),
      ],
      801: [repo(8101, 'acme-labs/sandbox', { atc: true, coder: true, reviewer: false })],
    }
    this.projects = empty
      ? []
      : [
          {
            id: 'p-alpha',
            name: 'Alpha',
            slug: 'alpha',
            org: { id: 800, login: 'acme' },
            status: 'active',
            paused_reason: null,
            board: { number: 1, node_id: 'PVT_1' },
            control_repo_id: 8003,
            repo_ids: [8001, 8002],
            config: { agents: { flows: { pr_review: { runtime: 'claude' } } } },
            config_version: 3,
            scheduler: { poll_minutes: 15, max_agents: 1 },
            created_at: ago(60 * 24 * 3),
            updated_at: ago(40),
          },
        ]
    this.members = empty ? {} : {
      'p-alpha': [{
        tenant_id: 'tenant-octocat',
        github_user_id: 101,
        login: 'octocat',
        name: 'The Octocat',
        avatar_url: null,
        granted_at: ago(30),
      }],
    }
    this.memberCandidates = empty ? {} : {
      'p-alpha': [
        {
          tenant_id: 'tenant-octocat',
          github_user_id: 101,
          login: 'octocat',
          name: 'The Octocat',
          avatar_url: null,
          member: true,
        },
        {
          tenant_id: 'tenant-hubot',
          github_user_id: 202,
          login: 'hubot',
          name: null,
          avatar_url: null,
          member: false,
        },
      ],
    }
    this.approvedAccounts = empty ? [] : [
      { tenant_id: 'tenant-octocat', github_user_id: 101, login: 'octocat', name: 'The Octocat', avatar_url: null },
      { tenant_id: 'tenant-hubot', github_user_id: 202, login: 'hubot', name: null, avatar_url: null },
      // Approved by someone else: never a candidate of this owner.
      { tenant_id: 'tenant-monalisa', github_user_id: 303, login: 'monalisa', name: 'Mona Lisa', avatar_url: null },
    ]
    this.servingRunners = {}
    this.runners = empty
      ? []
      : [
          {
            id: 'r-mini',
            name: 'macmini-1',
            status: 'online',
            policy: { repo_ids: null, runtimes: ['claude', 'codex'] },
            max_concurrent_jobs: 2,
            capabilities: {
              repos: ['acme/api', 'acme/web'],
              runtimes: ['claude', 'codex'],
              max_concurrent_jobs: 2,
              tools: ['mobile-android', 'mobile-ios'],
              tool_checks: {
                host: 'ok',
                flutter: 'ok',
                java: 'ok',
                'android-sdk': 'ok',
                'android-licences': 'missing',
                'android-emulator-image': 'ok',
                xcode: 'ok',
                'xcode-first-launch': 'missing',
                'ios-runtime': 'ok',
                cocoapods: 'ok',
              },
              tool_versions: {
                macos: '15.1',
                arch: 'arm64',
                xcode: '16.1 (16B40)',
                ios_runtimes: '18.1,17.5',
                cocoapods: '1.16.2',
                flutter: '3.24.3',
                flutter_installed: '3.24.3, 3.22.3',
                dart: '3.5.3',
                java: '17.0.12',
                android_cmdline_tools: '17.0',
                android_platform_tools: '35.0.2',
                android_emulator: '35.2.10',
                android_platforms: '35, 34, 33',
                android_build_tools: '35.0.0, 34.0.0',
                android_system_images: 'android-35/google_apis/arm64-v8a, android-34/google_apis/arm64-v8a',
                android_home: '/Users/autop/Library/Android/sdk',
                java_home: '/opt/homebrew/opt/temurin@17/libexec/openjdk.jdk/Contents/Home',
                vendor_bundle: '2026.11',
              },
              runtime_auth: {
                claude: { state: 'ok', checked_at: ago(12), detail: '' },
                codex: { state: 'failed', checked_at: ago(3), detail: AUTH_FAILURE, failed_since: ago(45) },
              },
            },
            execution: 'container',
            version: '0.4.0',
            latest_version: '0.5.0',
            update_available: true,
            helper: true,
            control: null,
            os: 'darwin',
            arch: 'arm64',
            protocol: 20,
            build_tag: 'autop-runner/0.4.0',
            labels: [],
            drain_requested: false,
            enrollment_pending: false,
            registered_at: ago(60 * 24),
            last_seen_at: ago(0.2),
            load: miniLoad(),
            active_jobs: 2,
          },
          {
            id: 'r-old',
            name: 'laptop',
            status: 'offline',
            policy: { repo_ids: [8001], runtimes: null },
            max_concurrent_jobs: 1,
            capabilities: { repos: ['acme/api'], runtimes: ['claude'], max_concurrent_jobs: 1 },
            execution: 'direct-host',
            version: '0.3.2',
            latest_version: '0.5.0',
            update_available: true,
            helper: false,
            control: null,
            os: 'linux',
            arch: 'x86_64',
            protocol: 1,
            build_tag: 'autop-runner/0.3.2',
            labels: [],
            drain_requested: false,
            enrollment_pending: false,
            registered_at: ago(60 * 24 * 7),
            last_seen_at: ago(60 * 5),
            load: { runner: null, host: null },
            active_jobs: 0,
          },
        ]
    const job = (id: string, kind: string, target: string, state: string, minutes: number, extra: Json = {}) => ({
      id,
      project_id: 'p-alpha',
      kind,
      target,
      priority: 'P1',
      state,
      repo_id: 8001,
      runtime: 'claude',
      mutating: true,
      cancel_requested: false,
      note: null,
      created_at: ago(minutes + 5),
      updated_at: ago(minutes),
      ...extra,
    })
    this.jobs = empty
      ? []
      : [
          job('j-live', 'implement', 'acme/api#42', 'leased', 1),
          job('j-review', 'pr_review', 'acme/api#57', 'succeeded', 12, { note: 'Approved at 3f2c1ab' }),
          job('j-human', 'ci_fix', 'acme/web#61', 'needs_human', 30, {
            note: 'ci-fix-attempt-cap: 3 attempts without progress',
          }),
          job('j-queued', 'implement', 'acme/web#63', 'queued', 2),
        ]
    this.escalations = empty
      ? []
      : [
          {
            target: 'acme/web#61',
            policy_id: 'ci-fix-attempt-cap',
            status: 'open',
            reason: 'three CI fixes without progress',
            project_id: 'p-alpha',
            created_at: ago(30),
          },
        ]
    this.events = {
      'j-live': [
        this.ev(1, 0, 'claimed', { runner: 'macmini-1' }),
        this.ev(1, 1, 'progress', { message: 'worktree ready at feat/issue-42' }),
        this.ev(1, 2, 'log', { line: 'claude: reading the issue and spec' }),
        this.ev(1, 3, 'log', { line: '<img src=x onerror="window.__pwned=1"> <b>not bold</b>' }),
        this.ev(1, 4, 'log', { line: '\u001b[32mtests passed\u001b[0m (42 passed)' }),
        this.ev(1, 5, 'progress', { message: 'pushed feat/issue-42; draft PR opened' }),
      ],
    }
    this.queue = {
      agents: { running: 1, cap: 1 },
      board: { swept_at: ago(4), note: '' },
      holds: ['credential hold: sweeps wait for a new token, Resume or Sweep now'],
      truncated: false,
      items: [
        this.queued(1, 'request', 'implement', 'acme/api#42', 'P0', 'an agent slot (1 of 1 in use)', 'j-queued'),
        { ...this.queued(2, 'board', 'implement', 'acme/api#64', 'P1', 'epic acme/api#60 (a sibling is being worked)'), epic: 'acme/api#60' },
        this.queued(3, 'job', 'pr_review', 'acme/web#57', 'P2', '<b>a runner</b> with acme/web ready <img src=x onerror="window.__pwned=1">', 'j-review'),
        this.queued(4, 'held', 'pr_review', 'acme/web#58', 'P1', 'reviewer runtime claude to recover'),
      ],
    }
    // Every decision the merge pass records; plane text with markup and a
    // hostile URL stay data.
    this.pulls = {
      truncated: false,
      pulls: [
        this.pull('acme/api', 71, 'merge', [], 1, { title: 'Add rate limits' }),
        this.pull('acme/web', 60, 'wait', ['checks-pending:Autop / ci-fix', 'human-not-approved-current-head:alice'], 3, {
          title: 'Fix login <img src=x onerror="window.__pwned=1">',
        }),
        this.pull('acme/api', 69, 'merge-failed', ['merge-command-failed:405'], 5, {
          title: 'Sneaky pull',
          url: 'javascript:alert(1)',
        }),
        this.pull('acme/web', 58, 'disabled', [], 9, { title: 'Docs refresh', head: null }),
      ],
    }
    // Three conversations for p-alpha, newest first: one open, one with a
    // proposal ready and one filed as an epic.
    this.authoring['p-alpha'] = {
      route: { ok: true, provider: 'claude', model: 'fable', reason: null, choices: AUTHORING_CHOICES },
      sessions: [
        this.authoringSession('as-open', 'Let runners report disk pressure', 'open', 2),
        this.authoringSession('as-proposed', 'Rate limits for the public API', 'proposed', 30, { login: 'bob' }),
        this.authoringSession('as-filed', 'Sign-in redirect loop on Safari', 'filed', 60 * 26, {
          filed: { epic: 'acme/api#90', issues: ['acme/api#91', 'acme/web#40'] },
        }),
        this.authoringSession('as-setup', 'Set up Alpha', 'open', 60 * 30, { kind: 'setup' }),
      ],
    }
    this.setupFacts['p-alpha'] = {
      facts: 1,
      read_at: ago(1),
      project: { id: 'p-alpha', name: 'Alpha', slug: 'alpha', status: 'active', paused_reason: null },
      org: { id: 800, login: 'acme', owner: true },
      installations: { atc: inst(1), coder: null, reviewer: inst(3, 'selected') },
      board: {
        number: 1,
        title: 'Alpha board',
        url: 'https://github.com/orgs/acme/projects/1',
        closed: false,
        ready: false,
        fields: {
          Status: { present: true, missing: ['Blocked'] },
          Priority: { present: true, missing: [] },
        },
      },
      control_repo: {
        id: 8003,
        full_name: 'acme/alpha-autopilot',
        default_branch: 'main',
        private: true,
        coverage: ALL,
        covered: true,
        files: {
          'AGENTS.md': true,
          'CLAUDE.md': false,
          'specs/README.md': true,
          '.specify/memory/constitution.md': true,
          '.specify/scripts/bash/create-new-feature.sh': true,
        },
        profiles: ['api'],
        error: null,
      },
      repos: [
        {
          id: 8001,
          full_name: 'acme/api',
          default_branch: 'main',
          private: true,
          archived: false,
          coverage: ALL,
          covered: true,
          files: { 'AGENTS.md': true, 'CLAUDE.md': true },
          labels: { missing: ['retro-proposal'], unchecked: false },
          profile: true,
          error: null,
        },
        {
          id: 8002,
          full_name: 'acme/web',
          default_branch: 'main',
          private: true,
          archived: false,
          coverage: ALL,
          covered: true,
          files: { 'AGENTS.md': false, 'CLAUDE.md': false },
          labels: { missing: [], unchecked: false },
          profile: false,
          error: null,
        },
      ],
      labels_required: ['autop', 'epic', 'needs-human', 'human-task', 'blocked-on-question', 'P0', 'P1', 'P2', 'P3', 'retro-proposal'],
      runners: [
        { id: 'r-mini', name: 'macmini-1', status: 'online', protocol: 21, runtimes: ['claude'], login: { claude: 'ok' }, serves_project: true },
        { id: 'r-old', name: 'laptop', status: 'offline', protocol: 20, runtimes: ['claude'], login: { claude: 'unreported' }, serves_project: false },
      ],
      routes: {
        implement: { ok: true, provider: 'claude', model: 'fable', reason: null },
        issue_authoring: { ok: false, provider: null, model: null, reason: 'issue authoring requires a native Claude or Codex route' },
      },
      scaffold: { ref: '0123456789abcdef0123456789abcdef01234567', version: 1 },
    }
    // as-open: a person asked, Autop answered with choices, the plane noted.
    this.transcripts['as-open'] = [
      this.authoringMessage(1, 'person', 'Runners should report **disk pressure** before jobs fail.', 12),
      this.authoringMessage(2, 'plane', 'The first turn was retried after the runner restarted.', 11),
      this.authoringMessage(
        3,
        'assistant',
        'Which repositories should change? See [the runner docs](https://docs.autop.dev/runners) and [this](javascript:alert(1)).\n\n- the runner\n- the plane',
        10,
        ['Runner and plane', 'Only the runner'],
      ),
    ]
    // as-proposed: one epic with two stories and a standalone issue.
    this.transcripts['as-proposed'] = [
      this.authoringMessage(1, 'person', 'The public API needs rate limits per workspace.', 40),
      this.authoringMessage(2, 'assistant', 'Here is the plan: an epic for the limiter and its console view, and a docs issue.', 31),
    ]
    this.proposals['as-proposed'] = this.proposal()
    this.plans['as-setup'] = this.writePlan()
    this.board = {
      number: 1,
      org: 'acme',
      title: 'Autop board',
      url: 'https://github.com/orgs/acme/projects/1',
      closed: false,
      total: 5,
      truncated: false,
      cached: false,
      cards: [
        this.card(1, 'Todo', 'P1', 'acme/api', 64, 'Add rate limits to the public API'),
        this.card(2, 'In Progress', 'P0', 'acme/api', 42, 'Fix login redirect loop'),
        this.card(3, 'Ready for Review', 'P2', 'acme/web', 57, 'Dark mode for settings'),
        this.card(4, 'Blocked', 'P1', 'acme/web', 61, 'Upgrade the build toolchain'),
        { ...this.card(5, 'Todo', '', 'acme/web', 70, 'Sneaky card'), url: 'javascript:alert(1)' },
      ],
    }
  }

  ev(attempt: number, sequence: number, kind: string, detail: Json): Json {
    return {
      cursor: `${attempt}:${sequence}`,
      attempt,
      sequence,
      kind,
      detail,
      occurred_at: new Date(now - (60 - sequence) * 1000).toISOString(),
    }
  }

  attempt(ordinal: number, outcome: unknown, state = 'succeeded'): Json {
    return {
      id: `a${ordinal}`,
      ordinal,
      runner_id: 'r-mini',
      state,
      protocol: 1,
      runner_tag: 'autop-runner/0.4.0',
      outcome,
      events: [],
    }
  }

  /** An attempt as a plane with attempt timing reports it. */
  timedAttempt(
    ordinal: number,
    state: string,
    runner_name: string | null,
    started_at: string,
    ended_at: string | null,
    execution_seconds: number,
    outcome: unknown,
  ): Json {
    return { ...this.attempt(ordinal, outcome, state), runner_name, started_at, ended_at, execution_seconds }
  }

  /** How many times the console asked for job `id`'s detail. */
  jobFetches(id: string): number {
    return this.requests.filter((r) => r.method === 'GET' && r.url.pathname === `/api/v1/workspaces/${WS}/jobs/${id}`)
      .length
  }

  card(n: number, status: string, priority: string, repoName: string, number: number, title: string): Json {
    return {
      id: `PVTI_${n}`,
      type: 'ISSUE',
      title,
      repo: repoName,
      number,
      state: 'OPEN',
      url: `https://github.com/${repoName}/issues/${number}`,
      status,
      priority,
    }
  }

  me(): { tenant: Json; workspaces: Json[]; csrf_token: string; platform_admin?: boolean } {
    return {
      tenant: this.tenant,
      workspaces: this.workspaces,
      csrf_token: CSRF,
      platform_admin: this.platformAdmin,
    }
  }

  /** Delay every `METHOD /path` request until the returned release is called. */
  hold(key: string): () => void {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    this.holds[key] = held
    return () => {
      if (this.holds[key] === held) delete this.holds[key]
      release()
    }
  }

  mutations(): Recorded[] {
    return this.requests.filter((r) => !['GET', 'HEAD', 'OPTIONS'].includes(r.method))
  }

  async install(page: Page): Promise<void> {
    await page.route(`${API}/**`, (route, request) => this.handle(route, request))
  }

  private cors(): Record<string, string> {
    return {
      'access-control-allow-origin': CONSOLE,
      'access-control-allow-credentials': 'true',
      vary: 'Origin',
    }
  }

  private json(route: Route, status: number, body: unknown) {
    return route.fulfill({
      status,
      headers: { ...this.cors(), 'content-type': 'application/json' },
      body: status === 204 ? '' : JSON.stringify(body),
    })
  }

  /** A conversation last changed `minutes` ago; `extra.login` names its starter. */
  authoringSession(id: string, title: string, state: string, minutes: number, extra: Json = {}): Json {
    const { login = 'octocat', ...rest } = extra as { login?: string } & Json
    return {
      id,
      kind: 'authoring',
      title,
      state,
      created_by: { login },
      created_at: ago(minutes + 10),
      updated_at: ago(minutes),
      filed: null,
      ...rest,
    }
  }

  /** A transcript entry written `minutes` ago. */
  authoringMessage(seq: number, role: string, content: string, minutes: number, choices: string[] | null = null): Json {
    return { seq, role, content, choices, created_at: ago(minutes) }
  }

  /** The session as `GET …/authoring/{sid}` answers it. */
  authoringDetail(session: Json): Json {
    const id = String(session.id)
    const proposal = this.proposals[id] ?? null
    const plan = this.plans[id] ?? null
    const spec = session.kind === 'authoring' && proposal && !proposal.discarded && (proposal.validation as string[]).length === 0
    const path = 'specs/007-rate-limits/spec.md'
    const sha = '4f1c2d3e5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d'
    return {
      ...session,
      messages: this.transcripts[id] ?? [],
      live_turn: this.liveTurns[id] ?? null,
      spec: spec ? { repo: 'acme/alpha-autopilot', sha, path, url: `https://github.com/acme/alpha-autopilot/blob/${sha}/${path}` } : null,
      authoring_branch: proposal ? `authoring/${id}` : null,
      proposal,
      plan,
      filing: this.filings[id] ?? null,
    }
  }

  /** A proposal as the plane stores it (contracts/turn-result.md items with
   * bodies); `items` replaces the default tree. */
  proposal(items?: Json[], validation: string[] = []): Json {
    const body = (text: string, bound: number) => `${text}\n\n## Size budget\nupper bound <= ${bound}`
    return {
      discarded: false,
      validation,
      items: items ?? [
        {
          index: 0,
          kind: 'epic',
          repo: 'acme/api',
          title: 'Workspace rate limits',
          body: '## Problem\nOne workspace can starve the others.\n\nSee [the design](https://github.com/acme/alpha-autopilot) and <b>no markup</b>.',
          priority: 'P1',
          spec_anchor: 'user-story-1',
          integration_branch: 'epic/007-rate-limits',
        },
        {
          index: 1,
          kind: 'story',
          repo: 'acme/api',
          title: 'Token-bucket limiter in the API',
          body: body('A limiter keyed by workspace.', 220),
          priority: 'P1',
          spec_anchor: 'user-story-1',
          parent: 0,
          blocked_by: [],
          size_upper_bound: 220,
          verification_minutes: 6,
        },
        {
          index: 2,
          kind: 'story',
          repo: 'acme/web',
          title: 'Show the limit on the workspace page',
          body: body('The console shows the remaining budget.', 140),
          priority: 'P2',
          spec_anchor: 'user-story-2',
          parent: 0,
          blocked_by: [1, 'acme/api#80'],
          size_upper_bound: 140,
          verification_minutes: null,
        },
        {
          index: 3,
          kind: 'standalone',
          repo: 'acme/web',
          title: 'Document the rate limits',
          body: body('A docs page for the limits.', 0),
          priority: 'P3',
          spec_anchor: 'user-story-3',
          blocked_by: [],
          size_upper_bound: 0,
          verification_minutes: 1,
        },
      ],
    }
  }

  /** A setup write plan with labels, product files and the control scaffold. */
  writePlan(validation: string[] = []): Json {
    return {
      plan: 1,
      discarded: false,
      validation,
      writes: [
        { index: 0, kind: 'labels', repo: 'acme/web' },
        {
          index: 1,
          kind: 'file',
          repo: 'acme/web',
          path: 'AGENTS.md',
          content: '# AGENTS.md — web\n\nRun `npm test` before opening a pull request.\n\n<b>This stays text.</b>\n',
          replaces: false,
          commands: [{ name: 'test', command: 'npm test' }, { name: 'lint', command: 'npm run lint' }, { name: 'build', command: 'npm run build' }],
          verification: [
            { name: 'test', command: 'npm test', exit_status: 0, seconds: 12.4, note: '' },
            { name: 'lint', command: 'npm run lint', exit_status: 2, seconds: 1.2, note: '' },
            { name: 'build', command: 'npm run build', exit_status: null, seconds: 300, note: 'timeout' },
          ],
          pr: { title: 'docs: add web contributor guidance', body: 'Adds repository guidance.' },
        },
        { index: 2, kind: 'file', repo: 'acme/web', path: 'CLAUDE.md', content: '@AGENTS.md\n', replaces: false },
        { index: 3, kind: 'labels', repo: 'acme/alpha-autopilot' },
        {
          index: 4,
          kind: 'control_bootstrap',
          repo: 'acme/alpha-autopilot',
          files: {
            'AGENTS.md': '# AGENTS.md — Alpha control\n',
            '.specify/memory/constitution.md': '# Alpha constitution\n',
          },
          pr: { title: 'chore: add the Autop control scaffold', body: 'Bootstraps the control repository.' },
        },
      ],
    }
  }

  /** Records filing outcomes by item index (`{ issue }`, `{ error }`, or both
   * when the links failed); the session is `filed` once every item has an issue. */
  fileItems(sid: string, outcomes: Record<number, {
    issue: string
    error?: string
    assignees?: string[]
    not_assigned?: string[]
    assign_error?: string
  } | { error: string }>) {
    const session = this.findAuthoring(sid)
    const filing = (this.filings[sid] ??= { items: {}, merge: null, confirmed_by: { login: 'octocat' } })
    const items = filing.items as Record<string, Json>
    for (const [index, outcome] of Object.entries(outcomes)) {
      const ref = 'issue' in outcome ? /^(.+)#(\d+)$/.exec(outcome.issue) : null
      items[index] = ref ? { ...outcome, issue: ref[0], url: `https://github.com/${ref[1]}/issues/${ref[2]}` } : outcome
    }
    const proposal = this.proposals[sid] as { items: Json[] }
    const refs = proposal.items.map((item) => (items[String(item.index)] as { issue?: string } | undefined)?.issue)
    session.state = refs.every(Boolean) ? 'filed' : 'filing'
    if (session.state === 'filed') {
      const epic = proposal.items.findIndex((item) => item.kind === 'epic')
      session.filed = { epic: epic >= 0 ? refs[epic] : null, issues: refs.filter((_, i) => i !== epic) }
    }
    session.updated_at = new Date().toISOString()
  }

  /** Records setup outcomes by repository name; API filing remains keyed by repository id. */
  writeRepos(sid: string, outcomes: Record<string, { pr: string } | { error: string }>) {
    const session = this.findAuthoring(sid)
    const filing = (this.filings[sid] ??= { repos: {}, confirmed_by: { login: 'octocat' } })
    const repos = filing.repos as Record<string, { labels?: string | { error: string }; pr?: { ref: string; url?: string } | { error: string } | null }>
    const facts = this.setupFacts['p-alpha'] as Json
    const known = [facts.control_repo as Json, ...(facts.repos as Json[])]
    for (const [name, outcome] of Object.entries(outcomes)) {
      const id = String(known.find((repo) => repo.full_name === name)?.id ?? name)
      const pr = 'pr' in outcome ? outcome.pr : null
      const ref = pr ? /^(.+)#(\d+)$/.exec(pr) : null
      repos[id] = ref
        ? { labels: 'done', pr: { ref: pr!, url: `https://github.com/${ref[1]}/pull/${ref[2]}` } }
        : { labels: 'done', pr: { error: 'error' in outcome ? outcome.error : 'invalid pull request' } }
    }
    const plan = this.plans[sid] as { writes: Json[] }
    const planned = [...new Set(plan.writes.map((write) => String(write.repo)))]
    const done = planned.every((name) => {
      const id = String(known.find((repo) => repo.full_name === name)?.id ?? name)
      const entry = repos[id]
      return entry?.pr && 'ref' in entry.pr
    })
    session.state = done ? 'filed' : 'filing'
    session.updated_at = new Date().toISOString()
  }

  /** Puts a turn in flight: `queued` or `running`, the claiming runner's name
   * and whether an online runner serves the project. */
  liveTurn(sid: string, view: { state: 'queued' | 'running'; runner?: string | null; runner_available?: boolean }) {
    const session = this.findAuthoring(sid)
    session.state = view.state === 'running' ? 'turn_running' : 'turn_queued'
    this.liveTurns[sid] = {
      state: view.state,
      job_id: `j-authoring-${sid}`,
      runner: view.runner ? { id: `r-${view.runner}`, name: view.runner } : null,
      runner_available: view.runner_available ?? true,
    }
  }

  /** Settles the live turn: an `ask` reply (with optional choices) returns
   * the session to `open`; an `error` writes a plane note and fails it. */
  settleTurn(sid: string, result: { reply: string; choices?: string[] } | { error: string }) {
    const session = this.findAuthoring(sid)
    const messages = (this.transcripts[sid] ??= [])
    const seq = messages.length + 1
    if ('error' in result) {
      messages.push(this.authoringMessage(seq, 'plane', result.error, 0))
      session.state = 'failed'
    } else {
      messages.push(this.authoringMessage(seq, 'assistant', result.reply, 0, result.choices ?? null))
      session.state = 'open'
    }
    this.liveTurns[sid] = null
    session.updated_at = new Date().toISOString()
  }

  findAuthoring(sid: string): Json {
    for (const store of Object.values(this.authoring)) {
      const session = store.sessions.find((s) => s.id === sid)
      if (session) return session
    }
    throw new Error(`no conversation ${sid}`)
  }

  workspaceHistory(workspaceId: string): Json[] {
    const explicit = this.workspaceHistories[workspaceId]
    if (explicit !== undefined) return explicit
    if (workspaceId !== WS) return []
    const rows = this.projects.flatMap((project) =>
      (this.authoring[String(project.id)]?.sessions ?? []).map((session) => ({
        id: session.id,
        project_id: project.id,
        project_name: project.name,
        title: session.title,
        state: session.state,
        created_at: session.created_at,
        updated_at: session.updated_at,
      })),
    )
    return rows.sort((a, b) =>
      String(b.updated_at).localeCompare(String(a.updated_at)) ||
      String(b.created_at).localeCompare(String(a.created_at)) ||
      String(a.id).localeCompare(String(b.id)),
    )
  }

  /** A pull-request snapshot captured `minutes` ago. */
  pull(repo: string, number: number, decision: string, reasons: string[], minutes: number, extra: Json = {}): Json {
    return {
      repo,
      number,
      url: `https://github.com/${repo}/pull/${number}`,
      title: `${repo} change ${number}`,
      head: `${number}`.padEnd(40, 'abcdef0123456789'),
      base: 'main',
      decision,
      reasons,
      captured_at: ago(minutes),
      ...extra,
    }
  }

  private queued(
    position: number,
    source: string,
    kind: string,
    target: string,
    priority: string,
    waiting_on: string,
    job_id: string | null = null,
  ): Json {
    return { position, source, kind, target, priority, epic: null, job_id, waiting_on }
  }

  private notFound(route: Route) {
    return this.json(route, 404, { detail: 'not found' })
  }

  private async handle(route: Route, request: Request) {
    const url = new URL(request.url())
    const method = request.method()
    if (method === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          ...this.cors(),
          'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
          'access-control-allow-headers': 'Content-Type, X-CSRF-Token, Last-Event-ID',
        },
      })
    }
    const headers = await request.allHeaders()
    let body: unknown = undefined
    const raw = request.postData()
    if (raw) {
      try {
        body = JSON.parse(raw)
      } catch {
        body = raw
      }
    }
    this.requests.push({ method, url, headers, body })
    const path = url.pathname

    if (path === '/healthz') return this.json(route, 200, { status: 'ok', version: '0.5.0' })
    if (!path.startsWith('/api/v1/')) return this.notFound(route)
    if (!this.signedIn) return this.json(route, 401, { detail: 'not signed in' })
    if (!['GET', 'HEAD'].includes(method) && headers['x-csrf-token'] !== CSRF) {
      return this.json(route, 403, { detail: 'invalid CSRF token' })
    }
    await this.holds[`${method} ${path}`]
    if (this.aborts.has(`${method} ${path}`)) return route.abort('failed')
    if (path.startsWith('/api/v1/admin/') && !this.platformAdmin) return this.notFound(route)
    const failure = this.failures[`${method} ${path}`]
    if (failure) return this.json(route, failure.status, { detail: failure.detail })

    if (path === '/api/v1/me' && method === 'DELETE') {
      if ((body as Json).confirm_login !== this.tenant.login) {
        return this.json(route, 422, { detail: 'login confirmation does not match' })
      }
      this.signedIn = false
      return this.json(route, 204, null)
    }
    if (path === '/api/v1/me') return this.json(route, 200, this.me())
    if (path === '/api/v1/session/logout') {
      this.signedIn = false
      return this.json(route, 204, null)
    }
    if (path === '/api/v1/admin/waitlist' && method === 'GET') {
      return this.json(route, 200, this.waitlist)
    }
    const grant = /^\/api\/v1\/admin\/waitlist\/(\d+)\/grant$/.exec(path)
    if (grant && method === 'POST') {
      const id = Number(grant[1])
      const entry = this.waitlist.find((item) => item.github_user_id === id)
      if (!entry) return this.notFound(route)
      this.waitlist = this.waitlist.filter((item) => item.github_user_id !== id)
      return this.json(route, 200, {
        tenant_id: `tenant-${id}`,
        github_user_id: id,
        login: entry.login,
        created: true,
      })
    }
    if (path === '/api/v1/admin/members' && method === 'GET') {
      return this.json(route, 200, { pending: this.waitlist, approved: this.approvedMembers })
    }
    const approve = /^\/api\/v1\/admin\/members\/pending\/(\d+)\/approve$/.exec(path)
    if (approve && method === 'POST') {
      const id = Number(approve[1])
      const entry = this.waitlist.find((item) => item.github_user_id === id)
      if (!entry) return this.notFound(route)
      this.waitlist = this.waitlist.filter((item) => item.github_user_id !== id)
      const existing = this.approvedMembers.find((item) => item.github_user_id === id)
      if (existing) existing.access_level = 'member'
      else this.approvedMembers.push({
        tenant_id: `tenant-${id}`,
        github_user_id: id,
        login: entry.login,
        name: entry.name,
        avatar_url: entry.avatar_url,
        access_level: 'member',
        registered_at: new Date().toISOString(),
        approved_at: new Date().toISOString(),
        approved_by_login: this.tenant.login,
        protected: false,
      })
      return this.json(route, 200, {
        tenant_id: existing?.tenant_id ?? `tenant-${id}`,
        github_user_id: id,
        login: entry.login,
        created: !existing,
      })
    }
    const level = /^\/api\/v1\/admin\/members\/([^/]+)\/level$/.exec(path)
    if (level && method === 'PUT') {
      const member = this.approvedMembers.find((item) => item.tenant_id === level[1])
      if (!member) return this.notFound(route)
      const changed = member.access_level !== (body as Json).access_level
      member.access_level = (body as Json).access_level
      return this.json(route, 200, { access_level: member.access_level, changed })
    }
    const revoke = /^\/api\/v1\/admin\/members\/([^/]+)\/revoke$/.exec(path)
    if (revoke && method === 'POST') {
      const member = this.approvedMembers.find((item) => item.tenant_id === revoke[1])
      if (!member) return this.notFound(route)
      this.approvedMembers = this.approvedMembers.filter((item) => item.tenant_id !== revoke[1])
      this.waitlist.push({
        github_user_id: member.github_user_id,
        login: member.login,
        name: member.name,
        avatar_url: member.avatar_url,
        attempts: 0,
        first_seen_at: new Date().toISOString(),
        last_seen_at: new Date().toISOString(),
        previously_approved: true,
      })
      return this.json(route, 200, { changed: true })
    }
    const match = /^\/api\/v1\/workspaces\/([^/]+)(\/.*)?$/.exec(path)
    if (!match || !this.workspaces.some((workspace) => workspace.id === match[1])) return this.notFound(route)
    const prefix = `/api/v1/workspaces/${match[1]}`
    const rest = path.slice(prefix.length)
    return this.workspace(route, method, match[1], rest, url, body as Json, headers)
  }

  private workspace(route: Route, method: string, workspaceId: string, rest: string, url: URL, body: Json, headers: Record<string, string>) {
    let m: RegExpExecArray | null
    const role = this.workspaces.find((workspace) => workspace.id === workspaceId)?.role
    const memberOrgRepos = /^\/orgs\/\d+\/repos$/.test(rest)
    if (
      role === 'member' &&
      ((rest.startsWith('/orgs') && !memberOrgRepos) || rest.startsWith('/org-candidates') || rest.startsWith('/runners'))
    ) {
      return this.json(route, 403, { detail: 'workspace route is not available to project members' })
    }
    if (rest === '/authoring' && method === 'GET') {
      return this.json(route, 200, { sessions: this.workspaceHistory(workspaceId) })
    }
    // organisations
    if (rest === '/orgs' && method === 'GET') return this.json(route, 200, this.orgs)
    if ((m = /^\/orgs\/(\d+)$/.exec(rest)) && method === 'GET') {
      const org = this.orgs.find((o) => o.id === Number(m![1]))
      return org ? this.json(route, 200, org) : this.notFound(route)
    }
    if (rest === '/org-candidates' && method === 'GET') return this.json(route, 200, this.orgCandidates)
    if ((m = /^\/org-candidates\/(\d+)\/installations$/.exec(rest)) && method === 'GET') {
      if (!this.orgCandidates.some((o) => o.id === Number(m![1]))) return this.notFound(route)
      return this.json(route, 200, this.candidateInstallations[Number(m![1])] ?? {
        atc: null, coder: null, reviewer: null,
      })
    }
    if ((m = /^\/orgs\/(\d+)\/link$/.exec(rest)) && method === 'POST') {
      const candidate = this.orgCandidates.find((o) => o.id === Number(m![1]))
      if (!candidate) return this.notFound(route)
      if (candidate.role !== 'admin') {
        return this.json(route, 422, { detail: `you must be an owner of ${String(candidate.login)}` })
      }
      const installations = this.candidateInstallations[Number(candidate.id)] as Record<string, Json> | undefined
      if (!installations || !['atc', 'coder', 'reviewer'].every((app) => installations[app]?.status === 'active')) {
        return this.json(route, 422, { detail: 'install and activate all three Autop Apps before adding this organisation' })
      }
      candidate.linked = true
      const linked = {
        id: candidate.id,
        login: candidate.login,
        role: 'admin',
        verified_at: new Date().toISOString(),
        installations,
        install_urls: installUrls(Number(candidate.id)),
        can_create_control_repo: false,
      }
      this.orgs.push(linked)
      this.repos[Number(candidate.id)] = []
      return this.json(route, 201, linked)
    }
    if ((m = /^\/orgs\/(\d+)\/repos$/.exec(rest))) {
      const list = this.repos[Number(m[1])]
      return list && this.orgs.some((o) => o.id === Number(m![1]))
        ? this.json(route, 200, list)
        : this.notFound(route)
    }
    if ((m = /^\/orgs\/(\d+)\/control-repo$/.exec(rest)) && method === 'POST') {
      const org = this.orgs.find((o) => o.id === Number(m![1]))
      const list = this.repos[Number(m[1])]
      if (!org || !list) return this.notFound(route)
      const name = `${String(org.login)}/${String(body.slug)}-autopilot`
      if (list.some((r) => r.full_name === name)) {
        return this.json(route, 409, { detail: `${name} already exists` })
      }
      const created = repo(9000 + list.length, name, { atc: true, coder: false, reviewer: false })
      list.push(created)
      return this.json(route, 201, created)
    }
    if ((m = /^\/orgs\/(\d+)\/verify$/.exec(rest)) && method === 'POST') {
      const id = Number(m[1])
      const org = this.orgs.find((o) => o.id === id)
      if (!org) return this.notFound(route)
      const update = this.verifyUpdates[id]
      if (update?.org) Object.assign(org, update.org)
      if (update?.repos) this.repos[id] = update.repos
      org.verified_at = new Date().toISOString()
      return this.json(route, 200, org)
    }
    if ((m = /^\/orgs\/(\d+)\/boards$/.exec(rest)) && method === 'POST') {
      const org = this.orgs.find((o) => o.id === Number(m![1]))
      if (!org) return this.notFound(route)
      return this.json(route, 201, {
        number: 7,
        node_id: 'PVT_7',
        url: `https://github.com/orgs/${String(org.login)}/projects/7`,
        title: body.title,
        added: ['Status: +Ready for Review, +Blocked', 'Priority: created P0, P1, P2, P3'],
        error: null,
        ...this.boardCreate,
      })
    }
    if ((m = /^\/orgs\/(\d+)$/.exec(rest)) && method === 'DELETE') {
      const id = Number(m[1])
      if (this.projects.some((p) => (p.org as Json).id === id)) {
        return this.json(route, 409, { detail: 'the organisation has projects; delete them first' })
      }
      this.orgs = this.orgs.filter((o) => o.id !== id)
      return this.json(route, 204, null)
    }
    // projects
    if (rest === '/projects' && method === 'GET') return this.json(route, 200, this.projects)
    if (rest === '/projects' && method === 'POST') {
      const org = this.orgs.find((o) => o.id === body.org_id)
      if (!org) return this.notFound(route)
      const control = this.repos[Number(org.id)]?.find((r) => r.id === body.control_repo_id)
      const waiting = control !== undefined && !control.covered
      const project = {
        id: `p-${String(body.slug)}`,
        name: body.name,
        slug: body.slug,
        org: { id: org.id, login: org.login },
        status: waiting ? 'paused' : 'active',
        paused_reason: waiting ? 'control_repo_uncovered' : null,
        board: { number: body.board_number, node_id: 'PVT_new' },
        control_repo_id: body.control_repo_id,
        repo_ids: body.repo_ids,
        config: body.config ?? {},
        config_version: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      this.projects.push(project)
      return this.json(route, 201, project)
    }
    if ((m = /^\/projects\/([^/]+)(\/.*)?$/.exec(rest))) {
      const project = this.projects.find((p) => p.id === decodeURIComponent(m![1]))
      if (!project) return this.notFound(route)
      const sub = m[2] ?? ''
      if (sub === '/runners' || sub.startsWith('/runners/')) {
        if (role === 'viewer') return this.json(route, 403, { detail: 'workspace owner or project member access required' })
        const projectId = String(project.id)
        const serving = (this.servingRunners[projectId] ??= [])
        if (sub === '/runners' && method === 'GET') return this.json(route, 200, serving)
        if (sub === '/runners' && method === 'POST') {
          if (body.workspace_id === workspaceId) {
            return this.json(route, 409, { detail: 'project workspace runners already serve by policy' })
          }
          const ownedWorkspace = this.workspaces.find((item) => item.id === body.workspace_id && item.role === 'owner')
          const source = ownedWorkspace && this.runners.find((runner) => runner.id === body.runner_id)
          if (!source) return this.notFound(route)
          const existing = serving.find((runner) => runner.runner_id === source.id)
          if (existing) return this.json(route, 200, existing)
          const created = {
            runner_id: source.id,
            name: `${String(this.tenant.login)}/${String(source.name)}`,
            status: source.status,
            runtimes: (source.capabilities as Json).runtimes,
            tools: (source.capabilities as Json).tools,
            last_seen_at: source.last_seen_at,
            attached: true,
            mine: true,
            owner: { login: this.tenant.login, avatar_url: this.tenant.avatar_url },
          }
          serving.push(created)
          return this.json(route, 201, created)
        }
        if ((m = /^\/runners\/([^/]+)$/.exec(sub)) && method === 'PATCH') {
          if (role !== 'owner') return this.json(route, 403, { detail: 'workspace Owner role required' })
          const runnerId = decodeURIComponent(m[1])
          const runner = serving.find((item) => item.runner_id === runnerId)
          if (!runner) return this.notFound(route)
          const limit = body.project_max_jobs
          if (limit !== null && (!Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > 16)) {
            return this.json(route, 422, { detail: 'project_max_jobs must be between 1 and 16' })
          }
          runner.project_max_jobs = limit
          return this.json(route, 200, runner)
        }
        if ((m = /^\/runners\/([^/]+)$/.exec(sub)) && method === 'DELETE') {
          const runnerId = decodeURIComponent(m[1])
          const runner = serving.find((item) => item.runner_id === runnerId)
          if (!runner) return this.json(route, 204, null)
          if (role === 'member' && !runner.mine) return this.notFound(route)
          if (runner.attached) this.servingRunners[projectId] = serving.filter((item) => item.runner_id !== runnerId)
          return this.json(route, 204, null)
        }
        return this.notFound(route)
      }
      if (sub === '/members' || sub.startsWith('/members/')) {
        if (role !== 'owner') return this.json(route, 403, { detail: 'workspace owner access required' })
        const projectId = String(project.id)
        const members = (this.members[projectId] ??= [])
        const candidates = (this.memberCandidates[projectId] ??= [])
        if (sub === '/members' && method === 'GET') {
          return this.json(route, 200, { members, candidates })
        }
        if (sub === '/members' && method === 'POST') {
          const login = typeof body.login === 'string' ? body.login.trim().toLowerCase() : null
          const candidate = login === null
            ? candidates.find((item) => item.github_user_id === body.github_user_id)
            : this.approvedAccounts.find((item) => String(item.login).toLowerCase() === login)
          if (!candidate) return this.notFound(route)
          const existing = members.find((item) => item.tenant_id === candidate.tenant_id)
          if (existing) return this.json(route, 200, { ...existing, unchanged: true })
          for (const item of candidates) if (item.tenant_id === candidate.tenant_id) item.member = true
          const created = {
            tenant_id: candidate.tenant_id,
            github_user_id: candidate.github_user_id,
            login: candidate.login,
            name: candidate.name,
            avatar_url: candidate.avatar_url,
            granted_at: new Date().toISOString(),
          }
          members.push(created)
          return this.json(route, 201, created)
        }
        if ((m = /^\/members\/([^/]+)$/.exec(sub)) && method === 'DELETE') {
          const tenantId = decodeURIComponent(m[1])
          this.members[projectId] = members.filter((item) => item.tenant_id !== tenantId)
          const candidate = candidates.find((item) => item.tenant_id === tenantId)
          if (candidate) candidate.member = false
          return this.json(route, 204, null)
        }
        return this.notFound(route)
      }
      if (sub === '' && method === 'GET') return this.json(route, 200, project)
      if (sub === '' && method === 'PATCH') {
        if (body.config && JSON.stringify(body.config).includes('"llm"')) {
          return this.json(route, 422, {
            detail:
              "invalid project config: config:scheduler.engine: only the deterministic engine is supported; config:agents.flows.review: unknown flow 'review'",
          })
        }
        const problem = identityProblem(body.config)
        if (problem) return this.json(route, 422, { detail: `invalid project config: ${problem}; ignored` })
        Object.assign(project, body, { updated_at: new Date().toISOString() })
        if (body.board_number !== undefined) project.board = { ...(project.board as Json), number: body.board_number }
        if (body.config) project.config_version = Number(project.config_version) + 1
        return this.json(route, 200, project)
      }
      if (sub === '' && method === 'DELETE') {
        this.projects = this.projects.filter((p) => p !== project)
        return this.json(route, 204, null)
      }
      if (sub === '/routing') {
        return this.json(route, 200, {
          flows: {
            implement: {
              route: {
                full: { provider: 'claude', model: 'opus' },
                fallbacks: [
                  { provider: 'codex', profile: 'c' },
                  { provider: 'gemini', model: 'g-2', profile: 'g' },
                  7,
                  { model: 'x' },
                ],
              },
            },
            pr_review: { route: { full: { provider: 'claude', model: 'sonnet' } } },
            pre_review: { route: null, reason: 'pre-review disabled (not configured for this project)' },
            ci_fix: {
              route: {
                full: { provider: 'codex', model: 'gpt-5' },
                fallbacks: [{ provider: 'claude', model: 'opus', profile: 'backup' }],
              },
            },
            issue_authoring: { route: { full: { provider: 'claude', model: 'fable' } } },
          },
          open_circuits: [],
        })
      }
      if (sub === '/sweep' && method === 'POST') return this.json(route, 202, { requested: true })
      if (sub === '/board/health' && method === 'GET') {
        const number = Number((project.board as Json).number)
        const fields = this.boardFields[String(project.id)] ?? {
          Status: { present: true, missing: [] },
          Priority: { present: true, missing: [] },
        }
        return this.json(route, 200, {
          number,
          title: `${String(project.name)} board`,
          url: `https://github.com/orgs/${String((project.org as Json).login)}/projects/${number}`,
          closed: this.boardClosed.has(String(project.id)),
          ready: Object.values(fields).every((f) => f.present && f.missing.length === 0),
          fields,
        })
      }
      if (sub === '/board/repair' && method === 'POST') {
        const fields = this.boardFields[String(project.id)] ?? {}
        const added = Object.entries(fields)
          .filter(([, f]) => !f.present || f.missing.length > 0)
          .map(([name, f]) =>
            f.present ? `${name}: +${f.missing.join(', +')}` : `${name}: created ${f.missing.join(', ')}`,
          )
        delete this.boardFields[String(project.id)]
        return this.json(route, 200, added.length > 0 ? { added } : { added, note: 'nothing to repair' })
      }
      if (sub === '/board') return this.json(route, 200, this.board)
      if (sub === '/queue') return this.json(route, 200, this.queue)
      if (sub === '/pulls') return this.json(route, 200, this.pulls)
      if (sub === '/setup-facts' && method === 'GET') return this.json(route, 200, this.setupFacts[String(project.id)])
      if (sub === '/authoring') {
        const store = (this.authoring[String(project.id)] ??= {
          route: { ok: true, provider: 'claude', model: 'fable', reason: null, choices: AUTHORING_CHOICES },
          sessions: [],
        })
        if (method === 'GET') {
          const kind = url.searchParams.get('kind') ?? 'authoring'
          if (kind !== 'authoring' && kind !== 'setup') return this.json(route, 422, { detail: 'invalid kind' })
          return this.json(route, 200, {
            ...store,
            sessions: store.sessions.filter((session) => session.kind === kind),
          })
        }
        if (method === 'POST') {
          const serial = Math.max(
            store.sessions.filter((session) => session.kind === 'authoring').length,
            ...store.sessions.map((session) => Number(/^as-new-(\d+)$/.exec(String(session.id))?.[1] ?? 0)),
          ) + 1
          const session = this.authoringSession(`as-new-${serial}`, '', 'open', 0, { kind: body?.kind ?? 'authoring' })
          store.sessions.unshift(session)
          return this.json(route, 201, { ...session, messages: [], live_turn: null, proposal: null, plan: null, filing: null })
        }
      }
      const message = /^\/authoring\/([^/]+)\/messages$/.exec(sub)
      if (message && method === 'POST') {
        const store = this.authoring[String(project.id)]
        const session = store?.sessions.find((s) => s.id === message[1])
        if (!store || !session) return this.json(route, 404, { error: 'not found' })
        if (!body?.model && !session.model && !(store.route as Json).ok) return this.json(route, 422, { error: 'route', reason: (store.route as Json).reason })
        if (session.state !== 'open' && session.state !== 'failed') return this.json(route, 409, { error: 'state' })
        if (body?.model) session.model = body.model
        const content = String(body?.content ?? '')
        if (!content) return this.json(route, 422, { error: 'content' })
        // The first person message names the conversation; the turn waits
        // for a runner (none serves the project until a test says so).
        if (!session.title) session.title = content.slice(0, 80)
        const transcript = (this.transcripts[message[1]] ??= [])
        transcript.push(this.authoringMessage(transcript.length + 1, 'person', content, 0))
        this.liveTurn(message[1], { state: 'queued', runner_available: false })
        session.updated_at = new Date().toISOString()
        return this.json(route, 201, { job_id: `j-authoring-${message[1]}` })
      }
      const one = /^\/authoring\/([^/]+)(?:\/(retry|cancel|close|confirm|discard))?$/.exec(sub)
      if (one) {
        const store = this.authoring[String(project.id)]
        const index = store?.sessions.findIndex((s) => s.id === one[1]) ?? -1
        const session = store?.sessions[index]
        if (!session) return this.json(route, 404, { error: 'not found' })
        const [, sid, verb] = one
        if (!verb && method === 'GET') return this.json(route, 200, this.authoringDetail(session))
        if (!verb && method === 'DELETE') {
          if (
            ['turn_queued', 'turn_running', 'filing'].includes(String(session.state)) ||
            this.liveTurns[sid] ||
            this.busyAuthoringDeletes.has(sid)
          ) {
            return this.json(route, 409, { detail: 'Authoring work is pending; wait for it to finish or stop.' })
          }
          store!.sessions.splice(index, 1)
          delete this.transcripts[sid]
          delete this.liveTurns[sid]
          delete this.proposals[sid]
          delete this.filings[sid]
          return this.json(route, 204, null)
        }
        if (verb === 'retry' && method === 'POST') {
          if (session.state !== 'failed') return this.json(route, 409, { error: 'state' })
          this.liveTurn(sid, { state: 'queued' })
          return this.json(route, 201, { job_id: `j-authoring-${sid}` })
        }
        if (verb === 'cancel' && method === 'POST') {
          if (!this.liveTurns[sid]) return this.json(route, 409, { error: 'no live turn' })
          return this.json(route, 202, {})
        }
        if (verb === 'close' && method === 'POST') {
          if (session.state !== 'open' && session.state !== 'failed') return this.json(route, 409, { error: 'state' })
          session.state = 'closed'
          return this.json(route, 200, session)
        }
        if (verb === 'confirm' && method === 'POST') {
          const plan = this.plans[sid] as { writes: Json[] } | undefined
          if (session.kind === 'setup') {
            if (!plan || (session.state !== 'proposed' && session.state !== 'filing')) return this.json(route, 409, { error: 'state' })
            const filing = (this.filings[sid] ??= { repos: {}, confirmed_by: { login: 'octocat' } })
            const repos = filing.repos as Record<string, { pr?: { ref: string } | { error: string } | null }>
            const facts = this.setupFacts[String(project.id)] as Json
            const known = [facts.control_repo as Json, ...(facts.repos as Json[])]
            const planned = [...new Set(plan.writes.map((write) => String(write.repo)))].filter((name) => {
              const id = String(known.find((repo) => repo.full_name === name)?.id ?? name)
              const result = repos[id]
              if (result?.pr && 'ref' in result.pr) return false
              delete repos[id]
              return true
            })
            const writes = (this.writingPlans[sid] ??= [])
            writes.push(planned)
            session.state = 'filing'
            return this.json(route, 202, this.authoringDetail(session))
          }
          const proposal = this.proposals[sid] as { items: Json[] } | undefined
          if (!proposal || (session.state !== 'proposed' && session.state !== 'filing')) return this.json(route, 409, { error: 'state' })
          // Errors become pending again; only items without an issue are planned.
          const filing = (this.filings[sid] ??= { items: {}, merge: null, confirmed_by: { login: 'octocat' } })
          const items = filing.items as Record<string, Json>
          for (const [index, entry] of Object.entries(items)) if ('error' in entry) delete items[index]
          const plans = (this.filingPlans[sid] ??= [])
          plans.push(proposal.items.map((item) => Number(item.index)).filter((i) => !items[String(i)]))
          session.state = 'filing'
          return this.json(route, 202, this.authoringDetail(session))
        }
        if (verb === 'discard' && method === 'POST') {
          const proposal = session.kind === 'setup' ? this.plans[sid] : this.proposals[sid]
          if (!proposal || session.state !== 'proposed') return this.json(route, 409, { error: 'state' })
          proposal.discarded = true
          session.state = 'open'
          const transcript = (this.transcripts[sid] ??= [])
          transcript.push(this.authoringMessage(transcript.length + 1, 'plane', session.kind === 'setup' ? 'The write plan was discarded. Say what should change.' : 'The proposal was discarded and its branch deleted.', 0))
          return this.json(route, 200, this.authoringDetail(session))
        }
      }
      if (sub === '/jobs' && method === 'POST') {
        const job = {
          ...this.jobs[0],
          id: 'j-new',
          kind: body.kind,
          target: body.issue === undefined ? 'acme/alpha-autopilot' : `acme/api#${String(body.issue)}`,
          state: 'queued',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }
        this.jobs.unshift(job)
        return this.json(route, 201, job)
      }
      return this.notFound(route)
    }
    // runners
    if (rest === '/runners' && method === 'GET') return this.json(route, 200, this.runners)
    if (rest === '/runners' && method === 'POST') {
      const runner = {
        ...this.runners[0],
        id: `r-${String(body.name)}`,
        name: body.name,
        status: 'pending',
        policy: { repo_ids: body.repo_ids, runtimes: body.runtimes },
        max_concurrent_jobs: body.max_concurrent_jobs,
        capabilities: { repos: [], runtimes: [], max_concurrent_jobs: null },
        registered_at: null,
        last_seen_at: null,
        enrollment_pending: true,
        load: { runner: null, host: null },
        active_jobs: 0,
      }
      this.runners.push(runner)
      const enrollment: Json = { ...runner, enrollment_token: ENROLL_TOKEN, enrollment_expires_in: 86400 }
      if (this.runnerEnrollmentId === null) delete enrollment.id
      else if (this.runnerEnrollmentId !== undefined) enrollment.id = this.runnerEnrollmentId
      return this.json(route, 201, enrollment)
    }
    if ((m = /^\/runners\/([^/]+)(\/.*)?$/.exec(rest))) {
      const runner = this.runners.find((r) => r.id === m![1])
      if (!runner) return this.notFound(route)
      const sub = m[2] ?? ''
      if (sub === '/drain') {
        runner.drain_requested = body.drain
        runner.status = body.drain ? 'draining' : 'online'
        return this.json(route, 200, runner)
      }
      // Spec 028 US4: request, cancel (requested/waiting) or clear (terminal).
      if (sub === '/control' && method === 'POST') {
        if (!['upgrade', 'restart'].includes(String(body.action)) || !['safe', 'force'].includes(String(body.mode))) {
          return this.json(route, 422, { detail: `unknown control action: ${String(body.action)}` })
        }
        const now = new Date().toISOString()
        runner.control = {
          action: body.action,
          mode: body.mode,
          state: 'requested',
          target: body.action === 'upgrade' ? runner.latest_version : null,
          from_version: runner.version,
          to_version: null,
          reason: null,
          requested_at: now,
          updated_at: now,
        }
        runner.status = body.action === 'upgrade' ? 'upgrading' : 'restarting'
        return this.json(route, 200, runner)
      }
      if (sub === '/control' && method === 'DELETE') {
        const control = runner.control as Json | null
        if (!control) return this.notFound(route)
        if (control.state === 'running') return this.json(route, 422, { detail: 'the request is already running' })
        if (control.state === 'requested' || control.state === 'waiting') {
          runner.control = { ...control, state: 'cancelled', updated_at: new Date().toISOString() }
          runner.status = 'online'
        } else runner.control = null
        return this.json(route, 204, null)
      }
      if (sub === '/enrollment') {
        runner.enrollment_pending = true
        return this.json(route, 200, { ...runner, enrollment_token: ENROLL_TOKEN, enrollment_expires_in: 86400 })
      }
      if (sub === '' && method === 'GET') return this.json(route, 200, runner)
      if (sub === '/load' && method === 'GET') return this.json(route, 200, this.loadSamples ? { samples: this.loadSamples } : loadSeries(runner, this.loadPoints))
      if (sub === '' && method === 'PATCH') {
        if (runner.status === 'revoked') return this.json(route, 422, { detail: 'this runner is revoked; create a new one' })
        if ('name' in body) runner.name = body.name
        if ('max_concurrent_jobs' in body) runner.max_concurrent_jobs = body.max_concurrent_jobs
        const policy = runner.policy as Json
        runner.policy = {
          repo_ids: 'repo_ids' in body ? body.repo_ids : policy.repo_ids,
          runtimes: 'runtimes' in body ? body.runtimes : policy.runtimes,
        }
        return this.json(route, 200, runner)
      }
      if (sub === '' && method === 'DELETE') {
        runner.status = 'revoked'
        return this.json(route, 204, null)
      }
      return this.notFound(route)
    }
    if (rest === '/sweeps' && method === 'GET') {
      const project = url.searchParams.get('project_id')
      if (project && !this.projects.some((p) => p.id === project)) return this.notFound(route)
      const list = this.sweeps
        .filter((s) => !project || s.project_id === project)
        .sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)) || String(b.id).localeCompare(String(a.id)))
      return this.json(route, 200, list.slice(0, Number(url.searchParams.get('limit') ?? 100)))
    }
    // jobs
    if (rest === '/jobs') {
      const states = url.searchParams.getAll('state')
      const kind = url.searchParams.get('kind')
      // A plane older than `exclude_kind` ignores it (FastAPI drops unknown
      // query parameters).
      const excluded = this.ignoresExcludeKind ? [] : url.searchParams.getAll('exclude_kind')
      const project = url.searchParams.get('project_id')
      const list = this.jobs.filter(
        (j) =>
          (!states.length || states.includes(String(j.state))) &&
          (!kind || j.kind === kind) &&
          !excluded.includes(String(j.kind)) &&
          (!project || j.project_id === project),
      )
      return this.json(route, 200, list.slice(0, Number(url.searchParams.get('limit') ?? 100)))
    }
    if ((m = /^\/jobs\/([^/]+)(\/.*)?$/.exec(rest))) {
      const job = this.jobs.find((j) => j.id === m![1])
      if (!job) return this.notFound(route)
      const sub = m[2] ?? ''
      const events = this.events[String(job.id)] ?? []
      if (sub === '') {
        return this.json(route, 200, {
          ...job,
          attempts:
            job.state === 'queued'
              ? []
              : [
                  this.attempt(
                    1,
                    job.state === 'leased'
                      ? null
                      : { ok: true, headline: 'Review posted: APPROVE', pr: 'https://github.com/acme/api/pull/57' },
                    job.state === 'leased' ? 'running' : 'succeeded',
                  ),
                ],
          actions:
            job.state === 'succeeded'
              ? [{ id: 1, kind: 'label', number: 57, state: 'done', attempts: 1, last_error: null, created_at: ago(11), updated_at: ago(11) }]
              : [],
          ...this.details[String(job.id)],
        })
      }
      if (sub === '/events') {
        return this.json(route, 200, { events, next: '1:5', state: job.state, done: false })
      }
      if (sub === '/events/stream') {
        const lastEventId = headers['last-event-id']
        this.streamCalls.push({ url, lastEventId })
        const after = lastEventId ?? url.searchParams.get('after') ?? ''
        const [a, s] = after ? after.split(':').map(Number) : [0, -1]
        const isNew = (e: Json) => Number(e.attempt) > a || (Number(e.attempt) === a && Number(e.sequence) > s)
        const delivered = events.filter((e) => !isNew(e))
        const pending = [...(this.replay ? delivered.slice(-this.replay) : []), ...events.filter(isNew)]
        // First connection: half the backlog then close without `end`, so the
        // browser must reconnect with Last-Event-ID; later: the rest + end.
        const first = !this.holdStream && this.streamCalls.length === 1 && pending.length > 2
        const batch = first ? pending.slice(0, 3) : pending
        if (this.holdStream) {
          // A live job: events so far, no `end`; the response never finishes.
          let text = ''
          for (const e of batch) text += `id: ${String(e.cursor)}\nevent: job-event\ndata: ${JSON.stringify(e)}\n\n`
          return route.fulfill({
            status: 200,
            headers: { ...this.cors(), 'content-type': 'text/event-stream' },
            body: text,
          })
        }
        let text = 'retry: 150\n\n'
        for (const e of batch) text += `id: ${String(e.cursor)}\nevent: job-event\ndata: ${JSON.stringify(e)}\n\n`
        if (!first) {
          if (this.streamRevokesWorkspace) {
            this.workspaces = this.workspaces.filter((workspace) => workspace.id !== this.streamRevokesWorkspace)
          }
          text += `event: end\ndata: ${JSON.stringify({ state: this.streamEndState ?? job.state })}\n\n`
        }
        return route.fulfill({
          status: 200,
          headers: { ...this.cors(), 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
          body: text,
        })
      }
      if (sub === '/cancel' && method === 'POST') {
        job.cancel_requested = true
        return this.json(route, 200, job)
      }
      if (sub === '/rerun' && method === 'POST') {
        const fresh = { ...job, id: 'j-rerun', state: 'queued', note: null }
        this.jobs.unshift(fresh)
        return this.json(route, 201, fresh)
      }
      return this.notFound(route)
    }
    if (rest.startsWith('/escalations')) {
      const project = url.searchParams.get('project_id')
      return this.json(route, 200, this.escalations.filter((e) => !project || e.project_id === project))
    }
    return this.notFound(route)
  }
}

export function addSharedWorkspace(mock: MockApi, role: unknown = 'viewer'): void {
  mock.workspaces.push({ id: SHARED_WS, name: 'Acme shared', is_default: false, role })
}

export function setSweepCadence(mock: MockApi, pollMinutes: number | undefined): void {
  const project = mock.projects.find((candidate) => candidate.id === 'p-alpha')!
  if (pollMinutes === undefined) delete project.scheduler
  else project.scheduler = { poll_minutes: pollMinutes, max_agents: 1 }
}

/** A project member sees only this project's already-filtered work. Workspace
 * management routes are refused in `workspace`, while its repository read is
 * kept available for the project pages. */
export function addMemberWorkspace(mock: MockApi): void {
  addSharedWorkspace(mock, 'member')
  const project = mock.projects.find((item) => item.id === 'p-alpha')
  if (!project) throw new Error('member fixture requires p-alpha')
  project.status = 'paused'
  project.paused_reason = 'paused_by_workspace_owner'
  mock.projects = [project]
  mock.jobs = mock.jobs.filter((job) => job.project_id === project.id)
  mock.escalations = mock.escalations.filter((escalation) => escalation.project_id === project.id)
}

/** US11: the serving view plus the persona's own `/runners` collection. */
export function addProjectRunnerFixtures(mock: MockApi, persona: 'owner' | 'member'): void {
  const studio = structuredClone(mock.runners[0])
  Object.assign(studio, { id: 'r-studio', name: 'studio', attached: null })
  const macmini = structuredClone(mock.runners[0])
  Object.assign(macmini, { id: 'r-carol-mini', name: 'macmini', attached: null })
  const laptop = structuredClone(mock.runners[1])
  Object.assign(laptop, { id: 'r-carol-laptop', name: 'laptop', attached: null })
  const attachedShadow = structuredClone(mock.runners[1])
  Object.assign(attachedShadow, {
    id: 'r-dave-desktop',
    name: 'dave/desktop',
    attached: { owner_login: 'dave' },
  })
  mock.servingRunners['p-alpha'] = [
    {
      runner_id: studio.id,
      name: studio.name,
      status: studio.status,
      runtimes: (studio.capabilities as Json).runtimes,
      tools: (studio.capabilities as Json).tools,
      last_seen_at: studio.last_seen_at,
      attached: false,
      mine: false,
      owner: { login: 'example-user', avatar_url: '/favicon.svg' },
    },
    {
      runner_id: macmini.id,
      name: 'carol/macmini',
      status: macmini.status,
      runtimes: (macmini.capabilities as Json).runtimes,
      last_seen_at: macmini.last_seen_at,
      attached: true,
      mine: persona === 'member',
      owner: { login: 'carol', avatar_url: '/favicon.svg' },
    },
  ]
  if (persona === 'member') {
    mock.tenant = { id: 'tenant-carol', login: 'carol', name: 'Carol', avatar_url: '/favicon.svg' }
    addMemberWorkspace(mock)
    mock.runners = [macmini, laptop, attachedShadow]
  } else {
    mock.tenant.login = 'example-user'
    mock.workspaces[0].name = 'example-user'
    const attached = structuredClone(macmini)
    Object.assign(attached, {
      name: 'carol/macmini',
      attached: { owner_login: 'carol' },
      control: null,
      load: undefined,
      active_jobs: 0,
    })
    ;(attached.capabilities as Json).runtime_auth = {}
    mock.runners = [studio, attached]
  }
}

/** Two projects under acme (one paused), while acme-labs stays empty. */
export function addOrgProjectFixtures(mock: MockApi): void {
  if (mock.projects.some((project) => project.id === 'p-beta')) return
  mock.projects.push({
    ...mock.projects[0],
    id: 'p-beta',
    name: 'Beta',
    slug: 'beta',
    status: 'paused',
    paused_reason: 'Paused by an operator',
    repo_ids: [8004],
  })
}

/** Shared-workspace states used by the Viewer organisation/project stories.
 * The owner fixture remains the constructor default. */
export function addEmptySharedWorkspace(mock: MockApi): void {
  addSharedWorkspace(mock)
  mock.orgs = []
  mock.projects = []
  mock.runners = []
  mock.jobs = []
  mock.escalations = []
}

export function addPausedSharedWorkspace(mock: MockApi): string {
  addSharedWorkspace(mock)
  addWaitingProject(mock)
  return 'p-waiting'
}

/** Viewer fixtures for the runner/job read-only story. */
export function addSharedRunnerJobWorkspace(mock: MockApi): void {
  addSharedWorkspace(mock)
  mock.runners[0].enrollment_pending = true
  mock.events['j-live'].push(mock.ev(1, 6, 'log', { line: 'provider token: [REDACTED]' }))
}

export function addEmptySharedRunnerJobWorkspace(mock: MockApi): void {
  addSharedWorkspace(mock)
  mock.runners = []
  mock.jobs = []
  mock.events = {}
}

/** Owner regression state includes a pending credential and both job actions. */
export function addOwnerRunnerJobWorkspace(mock: MockApi): void {
  mock.runners[0].enrollment_pending = true
}

export async function mockApi(page: Page, options: MockOptions = {}): Promise<MockApi> {
  const mock = new MockApi(options)
  await mock.install(page)
  return mock
}
