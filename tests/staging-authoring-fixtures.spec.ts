import { mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

import { expect, test } from '@playwright/test'

import type { AuthoringSession, Board, Job, Me, Project, Queue, Repo, SweepHistoryEntry } from '../src/api/types.ts'
import {
  ACKNOWLEDGEMENT,
  answerTurnSettled,
  buildReport,
  cloneSession,
  controlledLiveFailure,
  conversationInputs,
  filedReferences,
  loadStagingConfig,
  OverallBudgetExhausted,
  overallBudgetFailure,
  poll,
  pollScheduling,
  type PreflightReads,
  type SchedulingReads,
  type StagingConfig,
  safeTarget,
  validateConversation,
  validateFiling,
  validatePreflight,
  validateProposal,
  validateScheduling,
  writeReport,
} from './support/stagingAuthoring.ts'
import { type GhResult, type GithubEvidence, readGithubEvidence, validateGithubEvidence } from './support/stagingGithub.ts'

const SHA = '0123456789abcdef0123456789abcdef01234567'
const BRANCH = 'epic/staging-authoring-fixture'
const STORAGE_STATE = resolve(tmpdir(), `autop-staging-fixture-storage-state-${process.pid}.json`)
const AUTHORING_CHOICES = [
  { id: '', provider: 'claude', model: 'fable', reasoning: 'think-hard', default: true },
  { id: 'claude-opus-high', provider: 'claude', model: 'opus', reasoning: 'think-hard', default: false },
  { id: 'codex-astra-high', provider: 'codex', model: 'gpt-6-astra', reasoning: 'high', default: false },
]

test.beforeAll(() => writeFileSync(STORAGE_STATE, '{"cookies":[],"origins":[]}\n', { mode: 0o600 }))
test.afterAll(() => unlinkSync(STORAGE_STATE))

function environment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    AUTOP_STAGING_AUTHORING_ENABLED: 'true',
    AUTOP_STAGING_AUTHORING_ACK: ACKNOWLEDGEMENT,
    AUTOP_STAGING_CONSOLE_ORIGIN: 'https://app.staging.example',
    AUTOP_STAGING_API_ORIGIN: 'https://api.staging.example',
    AUTOP_STAGING_STORAGE_STATE: STORAGE_STATE,
    AUTOP_STAGING_WORKSPACE_ID: 'ws-staging',
    AUTOP_STAGING_PROJECT_ID: 'project-staging',
    AUTOP_STAGING_EXPECTED_ORG: 'acme',
    AUTOP_STAGING_BOARD_NUMBER: '42',
    AUTOP_STAGING_CONTROL_REPO: 'acme/control',
    AUTOP_STAGING_TARGET_REPOS: 'acme/api,acme/web',
    AUTOP_STAGING_EXPECTED_BOT_LOGIN: 'autop-atc[bot]',
    AUTOP_STAGING_FOLLOWUP_ANSWER: 'Use the first option.',
    AUTOP_STAGING_GITHUB_READS: 'true',
    ...overrides,
  }
}

function config(): StagingConfig {
  const loaded = loadStagingConfig(environment())
  if (!loaded.config) throw new Error(loaded.errors.join('; '))
  return loaded.config
}

function session(): AuthoringSession {
  const cfg = config()
  const inputs = conversationInputs(cfg, 'fixture-run', BRANCH)
  return {
    id: 'session-fixture',
    kind: 'authoring',
    title: inputs.opening.slice(0, 80),
    state: 'filed',
    created_by: { login: 'fixture-owner' },
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:10:00Z',
    filed: { epic: 'acme/api#101', issues: ['acme/api#102', 'acme/web#103'] },
    messages: [
      { seq: 1, role: 'person', content: inputs.opening, choices: null, created_at: '2026-01-01T00:00:00Z' },
      { seq: 2, role: 'assistant', content: 'Which documentation focus should I use?', choices: ['API', 'Console'], created_at: '2026-01-01T00:01:00Z' },
      { seq: 3, role: 'person', content: inputs.answer, choices: null, created_at: '2026-01-01T00:02:00Z' },
      { seq: 4, role: 'assistant', content: 'I prepared the proposal.', choices: null, created_at: '2026-01-01T00:03:00Z' },
    ],
    live_turn: null,
    spec: { repo: 'acme/control', sha: SHA, path: 'specs/123-staging/spec.md', url: `https://github.com/acme/control/blob/${SHA}/specs/123-staging/spec.md` },
    authoring_branch: 'authoring/session-fixture',
    proposal: {
      discarded: false,
      validation: [],
      items: [
        { index: 0, kind: 'epic', repo: 'acme/api', title: inputs.titles[0], body: 'Docs only.', priority: 'P2', spec_anchor: 'user-story-1', integration_branch: BRANCH, url: 'https://github.com/acme/api/issues/101' },
        { index: 1, kind: 'story', repo: 'acme/api', title: inputs.titles[1], body: 'Docs only.', priority: 'P2', spec_anchor: 'user-story-1', parent: 0, blocked_by: [], size_upper_bound: 40, verification_minutes: 2, url: 'https://github.com/acme/api/issues/102' },
        { index: 2, kind: 'story', repo: 'acme/web', title: inputs.titles[2], body: 'Docs only.', priority: 'P2', spec_anchor: 'user-story-2', parent: 0, blocked_by: [1], size_upper_bound: 40, verification_minutes: 2, url: 'https://github.com/acme/web/issues/103' },
      ],
    },
    filing: {
      items: {
        '0': { issue: 'acme/api#101', url: 'https://github.com/acme/api/issues/101' },
        '1': { issue: 'acme/api#102', url: 'https://github.com/acme/api/issues/102' },
        '2': { issue: 'acme/web#103', url: 'https://github.com/acme/web/issues/103' },
      },
      merge: 'merged',
      confirmed_by: { login: 'fixture-owner' },
    },
  }
}

function preflight(): PreflightReads {
  const me: Me = { tenant: { id: 'tenant', login: 'owner', name: null, avatar_url: null }, workspaces: [{ id: 'ws-staging', name: 'Staging', is_default: true, role: 'owner' }], csrf_token: 'fixture-never-reported' }
  const project: Project = {
    id: 'project-staging', name: 'Staging', slug: 'staging', org: { id: 1, login: 'acme' }, status: 'active', paused_reason: null,
    board: { number: 42, node_id: 'board' }, control_repo_id: 10, repo_ids: [11, 12], config: {}, config_version: 1,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  }
  const repos: Repo[] = [
    { id: 10, full_name: 'acme/control', private: true, archived: false, coverage: { atc: true, coder: true, reviewer: true }, covered: true },
    { id: 11, full_name: 'acme/api', private: true, archived: false, coverage: { atc: true, coder: true, reviewer: true }, covered: true },
    { id: 12, full_name: 'acme/web', private: true, archived: false, coverage: { atc: true, coder: true, reviewer: true }, covered: true },
  ]
  return { me, project, repos, authoring: { sessions: [], route: { ok: true, provider: 'codex', model: 'astra', reason: null, choices: AUTHORING_CHOICES } } }
}

function githubEvidence(current = session()): GithubEvidence {
  const specLine = (anchor: string) => `Spec: ${current.spec?.repo}@${current.spec?.sha}:${current.spec?.path}#${anchor}`
  return {
    available: true,
    reason: null,
    issues: {
      '0': { ref: 'acme/api#101', author: 'autop-atc[bot]', body: `${specLine('user-story-1')}\nIntegration branch: ${BRANCH}` },
      '1': { ref: 'acme/api#102', author: 'autop-atc[bot]', body: specLine('user-story-1') },
      '2': { ref: 'acme/web#103', author: 'autop-atc[bot]', body: specLine('user-story-2') },
    },
    parents: { '0': null, '1': 'acme/api#101', '2': 'acme/api#101' },
    blockedBy: { '0': [], '1': [], '2': ['acme/api#102'] },
    integrationRefs: { 'acme/api': true, 'acme/web': true },
    authoringBranchDeleted: true,
    specFileAtCommit: true,
    specPublished: true,
  }
}

function githubReader(overrides: Record<string, GhResult> = {}, current = session()): (endpoint: string) => Promise<GhResult> {
  const evidence = githubEvidence(current)
  const issueByRef = new Map(Object.values(evidence.issues).map((issue) => [issue.ref, issue]))
  return async (endpoint) => {
    if (overrides[endpoint]) return overrides[endpoint]
    const issueMatch = /^repos\/(.+)\/issues\/([1-9][0-9]*)(.*)$/.exec(endpoint)
    if (issueMatch) {
      const ref = `${issueMatch[1]}#${issueMatch[2]}`
      const issue = issueByRef.get(ref)
      if (!issue) return { kind: 'missing' }
      if (issueMatch[3] === '') return { kind: 'ok', value: { number: Number(issueMatch[2]), body: issue.body, user: { login: issue.author } } }
      if (issueMatch[3] === '/parent') {
        const parent = evidence.parents[Object.keys(evidence.issues).find((index) => evidence.issues[index].ref === ref) ?? '']
        if (!parent) return { kind: 'missing' }
        const [repo, number] = parent.split('#')
        return { kind: 'ok', value: { repository_url: `https://api.github.com/repos/${repo}`, number: Number(number) } }
      }
      if (issueMatch[3] === '/dependencies/blocked_by') {
        const index = Object.keys(evidence.issues).find((candidate) => evidence.issues[candidate].ref === ref) ?? ''
        return { kind: 'ok', value: evidence.blockedBy[index].map((blocked) => {
          const [repo, number] = blocked.split('#')
          return { repository_url: `https://api.github.com/repos/${repo}`, number: Number(number) }
        }) }
      }
    }
    if (/^repos\/[^/]+\/[^/]+$/.test(endpoint)) return { kind: 'ok', value: { default_branch: 'main' } }
    if (endpoint.includes('/git/ref/heads/')) {
      if (endpoint.endsWith(encodeURIComponent(BRANCH))) {
        return { kind: 'ok', value: { ref: `refs/heads/${BRANCH}`, object: { type: 'commit', sha: SHA } } }
      }
      return { kind: 'missing' }
    }
    if (endpoint.includes('/contents/')) return { kind: 'ok', value: { type: 'file' } }
    if (endpoint.includes(`/commits/${SHA}`)) return { kind: 'ok', value: { sha: SHA } }
    if (endpoint.includes(`/compare/${SHA}...main`)) return { kind: 'ok', value: { status: 'ahead' } }
    return { kind: 'missing' }
  }
}

function scheduling(): SchedulingReads {
  const cards = filedReferences(session()).map((entry, index) => ({ id: String(index), type: 'Issue', title: entry.ref, repo: entry.ref.split('#')[0], number: Number(entry.ref.split('#')[1]), state: 'open', url: entry.url, status: index === 1 ? 'In progress' : 'Todo', priority: 'P2' }))
  const board: Board = { number: 42, org: 'acme', title: 'Staging', url: null, closed: false, total: 3, truncated: false, cached: false, cards }
  const queue: Queue = { agents: { running: 1, cap: 2 }, board: { swept_at: '2026-01-01T00:11:00Z', note: '' }, holds: [], items: [], truncated: false }
  const sweeps: SweepHistoryEntry[] = [{ id: 'sweep-new', project_id: 'project-staging', report: {}, started_at: '2026-01-01T00:11:00Z', finished_at: '2026-01-01T00:11:05Z' }]
  const jobs: Job[] = [{ id: 'job-new', project_id: 'project-staging', kind: 'implement', target: 'acme/api#102', priority: 'P2', state: 'queued', repo_id: 11, runtime: null, mutating: true, cancel_requested: false, note: null, created_at: '2026-01-01T00:11:06Z', updated_at: '2026-01-01T00:11:06Z' }]
  return { board, queue, sweeps, jobs }
}

test('staging_config_requires_explicit_target', () => {
  expect(loadStagingConfig(environment({ AUTOP_STAGING_AUTHORING_ENABLED: undefined })).errors).toContain('AUTOP_STAGING_AUTHORING_ENABLED must be exactly true')
  expect(loadStagingConfig(environment({ AUTOP_STAGING_STORAGE_STATE: '/does/not/exist' })).errors).toContain('AUTOP_STAGING_STORAGE_STATE must name an existing absolute file')
  const reads = preflight()
  reads.project.id = 'another-project'
  expect(validatePreflight(config(), reads).status).toBe('FAIL')
  reads.project.id = 'project-staging'
  reads.project.board.number = 99
  expect(validatePreflight(config(), reads)).toMatchObject({ status: 'FAIL', reason: 'project board is 99' })
  const repoReads = preflight()
  repoReads.project.repo_ids = [11]
  expect(validatePreflight(config(), repoReads).status).toBe('FAIL')
})

test('staging_real_conversation_asks_then_answers', async () => {
  const current = session()
  const inputs = conversationInputs(config(), 'fixture-run', BRANCH)
  expect(validateConversation(current, inputs.opening, inputs.answer).status).toBe('PASS')
  expect(validateConversation(cloneSession(current, { messages: current.messages.filter((message) => message.role !== 'assistant') }), inputs.opening, inputs.answer).status).toBe('FAIL')
  expect(validateConversation(cloneSession(current, { messages: [current.messages[1], current.messages[0], ...current.messages.slice(2)] }), inputs.opening, inputs.answer).status).toBe('FAIL')
  const stale = cloneSession(current, { state: 'open', messages: current.messages.slice(0, 2), proposal: null, filing: null, filed: null })
  let reads = 0
  const settled = await poll('fixture answer turn', 100, 1, async () => reads++ === 0 ? stale : current, (value) => answerTurnSettled(value, inputs.opening, inputs.answer))
  expect(settled).toEqual(current)
  expect(reads).toBe(2)
  await expect(poll('late initial success', 10, 1, async () => {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 30))
    return current
  }, (value) => answerTurnSettled(value, inputs.opening, inputs.answer))).rejects.toThrow('late initial success did not settle within 10ms')
  let lateReads = 0
  await expect(poll('late repeated success', 15, 1, async () => {
    if (lateReads++ === 0) return stale
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 30))
    return current
  }, (value) => answerTurnSettled(value, inputs.opening, inputs.answer))).rejects.toThrow('late repeated success did not settle within 15ms')
  const delayedSessionDeadline = Date.now() + 10
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 30))
  let delayedSessionReads = 0
  await expect(poll('delayed session creation', 10, 1, async () => {
    delayedSessionReads += 1
    return current
  }, (value) => answerTurnSettled(value, inputs.opening, inputs.answer), delayedSessionDeadline)).rejects.toThrow('delayed session creation did not settle within 10ms')
  expect(delayedSessionReads).toBe(0)
})

test('staging_proposal_is_safe_to_confirm', () => {
  const current = cloneSession(session(), { state: 'proposed', filing: null, filed: null })
  const titles = conversationInputs(config(), 'fixture-run', BRANCH).titles
  expect(validateProposal(current, config(), BRANCH, titles).status).toBe('PASS')
  const foreign = cloneSession(current)
  if (foreign.proposal) foreign.proposal.items[2].repo = 'other/web'
  expect(validateProposal(foreign, config(), BRANCH, titles).status).toBe('FAIL')
  const malformed = cloneSession(current)
  if (malformed.proposal) malformed.proposal.items[0].integration_branch = 'main'
  expect(validateProposal(malformed, config(), BRANCH, titles).status).toBe('FAIL')
  const extraBlocker = cloneSession(current)
  if (extraBlocker.proposal) extraBlocker.proposal.items[2].blocked_by = [1, 'acme/api#99']
  expect(validateProposal(extraBlocker, config(), BRANCH, titles).status).toBe('FAIL')
  const parentedEpic = cloneSession(current)
  if (parentedEpic.proposal) parentedEpic.proposal.items[0].parent = 1
  expect(validateProposal(parentedEpic, config(), BRANCH, titles).status).toBe('FAIL')
  const blockedEpic = cloneSession(current)
  if (blockedEpic.proposal) blockedEpic.proposal.items[0].blocked_by = [1]
  expect(validateProposal(blockedEpic, config(), BRANCH, titles).status).toBe('FAIL')
})

test('staging_filing_survives_reload', () => {
  const current = session()
  const confirmed = cloneSession(current, { state: 'proposed', filing: null, filed: null })
  for (const item of confirmed.proposal!.items) item.url = null
  expect(validateFiling(confirmed, current, structuredClone(current)).status).toBe('PASS')
  const edited = cloneSession(current)
  edited.proposal!.items[1].body = 'Different work.'
  expect(validateFiling(confirmed, edited, current)).toMatchObject({ status: 'FAIL', reason: 'proposal changed after confirmation or reload' })
  expect(validateFiling(confirmed, current, edited)).toMatchObject({ status: 'FAIL', reason: 'proposal changed after confirmation or reload' })
  const incomplete = cloneSession(current)
  if (incomplete.filing && 'items' in incomplete.filing) delete incomplete.filing.items['2']
  expect(validateFiling(confirmed, incomplete, structuredClone(incomplete)).status).toBe('FAIL')
  const errored = cloneSession(current)
  if (errored.filing && 'items' in errored.filing) errored.filing.items['2'] = { issue: 'acme/web#103', error: 'link failed' }
  expect(validateFiling(confirmed, errored, structuredClone(errored)).status).toBe('FAIL')
  const changed = cloneSession(current)
  if (changed.filing && 'items' in changed.filing) changed.filing.items['2'] = { issue: 'acme/web#999' }
  expect(validateFiling(confirmed, current, changed).status).toBe('FAIL')
  const dropped = cloneSession(current)
  dropped.proposal?.items.pop()
  if (dropped.filing && 'items' in dropped.filing) delete dropped.filing.items['2']
  if (dropped.filed) dropped.filed.issues = ['acme/api#102']
  expect(validateFiling(confirmed, dropped, structuredClone(dropped)).status).toBe('FAIL')
  const changedSpec = cloneSession(current)
  if (changedSpec.spec) changedSpec.spec.sha = 'f'.repeat(40)
  expect(validateFiling(confirmed, changedSpec, structuredClone(changedSpec)).status).toBe('FAIL')
  const pending = cloneSession(current)
  if (pending.filing && 'items' in pending.filing) pending.filing.merge = 'pending'
  expect(validateFiling(confirmed, pending, structuredClone(pending)).status).toBe('FAIL')
  const refused = cloneSession(current)
  if (refused.filing && 'items' in refused.filing) refused.filing.merge = 'refused'
  expect(validateFiling(confirmed, refused, structuredClone(refused)).status).toBe('FAIL')
})

test('staging_github_matches_proposal', async () => {
  const current = session()
  expect(validateGithubEvidence(config(), current, githubEvidence()).status).toBe('PASS')
  expect(validateGithubEvidence(config(), current, { ...githubEvidence(), available: false, reason: 'read denied' }).status).toBe('NOT VERIFIED')
  const missingRef = githubEvidence()
  missingRef.integrationRefs['acme/web'] = false
  expect(validateGithubEvidence(config(), current, missingRef).status).toBe('FAIL')
  const wrongRelation = githubEvidence()
  wrongRelation.blockedBy['2'] = []
  expect(validateGithubEvidence(config(), current, wrongRelation).status).toBe('FAIL')
  const wrongBranchMetadata = githubEvidence()
  wrongBranchMetadata.issues['0'].body = wrongBranchMetadata.issues['0'].body.replace(BRANCH, `${BRANCH}-wrong`)
  expect(validateGithubEvidence(config(), current, wrongBranchMetadata).status).toBe('FAIL')
  const wrongSpecMetadata = githubEvidence()
  wrongSpecMetadata.issues['1'].body = `Spec: acme/control@${'f'.repeat(40)}:specs/wrong/spec.md#user-story-1\nExpected elsewhere: ${SHA} ${current.spec?.path}`
  expect(validateGithubEvidence(config(), current, wrongSpecMetadata).status).toBe('FAIL')
  const missingSpecFile = githubEvidence()
  missingSpecFile.specFileAtCommit = false
  expect(validateGithubEvidence(config(), current, missingSpecFile).status).toBe('FAIL')
  const missingRefObject = await readGithubEvidence(config(), current, githubReader({
    [`repos/acme/web/git/ref/heads/${encodeURIComponent(BRANCH)}`]: { kind: 'ok', value: {} },
  }))
  expect(missingRefObject.integrationRefs['acme/web']).toBe(false)
  expect(validateGithubEvidence(config(), current, missingRefObject).status).toBe('FAIL')
  const mixedCase = session()
  if (mixedCase.spec) mixedCase.spec.repo = 'Acme/Control'
  const mixedCaseProposal = cloneSession(mixedCase, { state: 'proposed', filing: null, filed: null })
  expect(validateProposal(mixedCaseProposal, config(), BRANCH, conversationInputs(config(), 'fixture-run', BRANCH).titles).status).toBe('PASS')
  const mixedCaseEvidence = await readGithubEvidence(config(), mixedCase, githubReader({}, mixedCase))
  expect(validateGithubEvidence(config(), mixedCase, mixedCaseEvidence).status).toBe('PASS')
})

test('staging_sweep_picks_filed_story', async () => {
  const current = session()
  expect(validateScheduling(current, scheduling(), '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging').status).toBe('PASS')
  const wrongOrg = scheduling()
  wrongOrg.board.org = 'other-org'
  expect(validateScheduling(current, wrongOrg, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging')).toMatchObject({ status: 'FAIL', reason: 'board response organisation is other-org' })
  const unrelated = scheduling()
  unrelated.jobs[0].target = 'acme/api#999'
  expect(validateScheduling(current, unrelated, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging').status).toBe('FAIL')
  const stale = scheduling()
  stale.sweeps[0].started_at = '2026-01-01T00:09:00Z'
  expect(validateScheduling(current, stale, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging').status).toBe('FAIL')
  const laterSweep = scheduling()
  laterSweep.sweeps.unshift({ id: 'sweep-later', project_id: 'project-staging', report: {}, started_at: '2026-01-01T00:12:00Z', finished_at: '2026-01-01T00:12:05Z' })
  expect(validateScheduling(current, laterSweep, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging').status).toBe('PASS')
  const truncated = scheduling()
  truncated.board.truncated = true
  expect(validateScheduling(current, truncated, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging').status).toBe('NOT VERIFIED')
  let validatedLateRead = false
  const late = await pollScheduling(10, 1, async () => {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 30))
    return scheduling()
  }, (reads) => {
    validatedLateRead = true
    return validateScheduling(current, reads, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging')
  })
  expect(late).toMatchObject({ status: 'FAIL', reason: 'scheduling deadline elapsed before the first completed read' })
  expect(validatedLateRead).toBe(false)
})

test('staging_sweep_picks_filed_story: draft hold inventory is not a reason', () => {
  const reads = scheduling()
  reads.queue.holds = ['runner unavailable']
  reads.sweeps[0].report = { stranded_draft_holds: ['acme/api#99'], refusal_reason: 'dependency pending' }
  const check = validateScheduling(session(), reads, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging')
  expect(check).toMatchObject({
    status: 'PASS',
    evidence: { observedReasons: ['queue hold: runner unavailable', 'sweep sweep-new refusal_reason: dependency pending'] },
  })
  expect(check.reason).not.toContain('stranded_draft_holds')
})

test('staging_report_never_promotes_unverified', async () => {
  const base = { runId: 'fixture', sessionId: null, startedAt: '2026-01-01T00:00:00Z', target: null, live: true as const, spec: null, issues: [] }
  const complete = buildReport({ ...base, checks: [{ name: 'all', status: 'PASS', reason: 'complete live evidence' }] })
  expect(complete.overall).toBe('PASS')
  expect(buildReport({ ...base, checks: [{ name: 'github', status: 'NOT VERIFIED', reason: 'denied' }] }).overall).toBe('NOT VERIFIED')
  expect(buildReport({ ...base, checks: [{ name: 'fixture', status: 'PASS', reason: 'fixtures are not a live run' }, { name: 'live', status: 'NOT VERIFIED', reason: 'not run' }] }).overall).toBe('NOT VERIFIED')
  expect(JSON.stringify(safeTarget(config()))).not.toContain('storageState')
  expect(JSON.stringify(safeTarget(config()))).not.toContain(STORAGE_STATE)
  const output = mkdtempSync(resolve(tmpdir(), 'autop-staging-report-fixture-'))
  try {
    const paths = writeReport(complete, output)
    expect(readFileSync(paths.json, 'utf8')).toContain('"overall": "PASS"')
    expect(readFileSync(paths.markdown, 'utf8')).toContain('Staging authoring verification: PASS')
    expect(statSync(paths.json).mode & 0o777).toBe(0o600)
    expect(statSync(paths.markdown).mode & 0o777).toBe(0o600)

    const credential = 'Cookie: atc_session=credential-bearing-secret'
    const failed = buildReport({ ...base, checks: [controlledLiveFailure('conversation', new Error(credential))] })
    const failedPaths = writeReport(failed, output)
    expect(readFileSync(failedPaths.json, 'utf8')).not.toContain(credential)
    expect(readFileSync(failedPaths.markdown, 'utf8')).not.toContain(credential)

    let exhausted: OverallBudgetExhausted | null = null
    let githubReads = 0
    try {
      await readGithubEvidence(config(), session(), async () => {
        githubReads += 1
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 30))
        throw new Error(credential)
      }, Date.now() + 10)
    } catch (error) {
      if (error instanceof OverallBudgetExhausted) exhausted = error
      else throw error
    }
    expect(exhausted?.stage).toBe('github')
    expect(githubReads).toBe(1)
    const exhaustedReport = buildReport({ ...base, runId: 'overall-budget-exhausted', checks: [overallBudgetFailure(exhausted?.stage ?? 'github')] })
    const exhaustedPaths = writeReport(exhaustedReport, output)
    expect(exhaustedReport.overall).toBe('FAIL')
    for (const path of [exhaustedPaths.json, exhaustedPaths.markdown]) {
      expect(readFileSync(path, 'utf8')).toContain('overall staging budget exhausted during github')
      expect(readFileSync(path, 'utf8')).not.toContain(credential)
    }

    const routeReads = preflight()
    routeReads.authoring.route = { ok: false, provider: null, model: null, reason: credential, choices: AUTHORING_CHOICES }
    const refusedProposal = cloneSession(session(), { state: 'proposed', filing: null, filed: null })
    if (refusedProposal.proposal) refusedProposal.proposal.validation = [credential]
    const erroredFiling = session()
    if (erroredFiling.filing && 'items' in erroredFiling.filing) erroredFiling.filing.items['2'] = { issue: 'acme/web#103', error: credential }
    const unsafeScheduling = scheduling()
    unsafeScheduling.queue.holds = [`access_token=queue-credential-value`]
    unsafeScheduling.sweeps[0].report = { error: { detail: 'api_key=sweep-credential-value' } }
    const observedScheduling = scheduling()
    observedScheduling.queue.holds = ['runner unavailable for the configured route']
    observedScheduling.sweeps[0].report = { error: 'integration branch is missing' }
    const observedSchedulingCheck = validateScheduling(session(), observedScheduling, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging')
    const validatorChecks = [
      validatePreflight(config(), routeReads),
      validateProposal(refusedProposal, config(), BRANCH, conversationInputs(config(), 'fixture-run', BRANCH).titles),
      validateFiling(cloneSession(session(), { state: 'proposed', filing: null, filed: null }), erroredFiling, structuredClone(erroredFiling)),
      validateScheduling(session(), unsafeScheduling, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging'),
      validateGithubEvidence(config(), session(), { ...githubEvidence(), available: false, reason: credential }),
    ]
    const validatorReport = buildReport({ ...base, runId: 'validator-inputs', checks: validatorChecks })
    const validatorPaths = writeReport(validatorReport, output)
    expect(readFileSync(validatorPaths.json, 'utf8')).not.toContain(credential)
    expect(readFileSync(validatorPaths.markdown, 'utf8')).not.toContain(credential)
    for (const path of [validatorPaths.json, validatorPaths.markdown]) {
      expect(readFileSync(path, 'utf8')).not.toContain('queue-credential-value')
      expect(readFileSync(path, 'utf8')).not.toContain('sweep-credential-value')
    }
    const observedReport = buildReport({ ...base, runId: 'observed-reasons', checks: [observedSchedulingCheck] })
    const observedPaths = writeReport(observedReport, output)
    for (const path of [observedPaths.json, observedPaths.markdown]) {
      expect(readFileSync(path, 'utf8')).toContain('runner unavailable for the configured route')
      expect(readFileSync(path, 'utf8')).toContain('integration branch is missing')
    }
  } finally {
    rmSync(output, { recursive: true, force: true })
  }
})

test('staging_report_never_promotes_unverified: serialized headers in holds and sweep errors', () => {
  const headers = JSON.stringify({ headers: { Cookie: 'atc_session=cookie-credential-value', Authorization: 'Bearer authorization-credential-value' } })
  const diagnostics = [
    headers,
    `request failed: ${headers}`,
    JSON.stringify(headers),
    "{'cOoKiE': 'atc_session=cookie-credential-value'}",
    '{"aUtHoRiZaTiOn":"Bearer authorization-credential-value"}',
    '{"X-CSRF-Token":"csrf-credential-value"}',
    'Cookie: atc_session=cookie-credential-value\nAuthorization: Bearer authorization-credential-value',
  ]
  const output = mkdtempSync(resolve(tmpdir(), 'autop-staging-header-fixture-'))
  try {
    for (const diagnostic of diagnostics) {
      for (const source of ['queue', 'sweep', 'nested-sweep']) {
        const reads = scheduling()
        if (source === 'queue') reads.queue.holds = [diagnostic]
        else reads.sweeps[0].report = { error: source === 'sweep' ? diagnostic : { detail: diagnostic } }
        const check = validateScheduling(session(), reads, '2026-01-01T00:10:30Z', 'acme', 42, 'project-staging')
        // Successful scheduling also copies observed reasons into JSON evidence.
        expect(check.status).toBe(source === 'queue' ? 'PASS' : 'FAIL')
        const report = buildReport({ runId: 'serialized-headers', sessionId: null, startedAt: '2026-01-01T00:00:00Z', target: null, live: true, spec: null, issues: [], checks: [check] })
        const paths = writeReport(report, output)
        for (const path of [paths.json, paths.markdown]) {
          const content = readFileSync(path, 'utf8')
          expect(content).toContain('[redacted credential-bearing diagnostic]')
          expect(content).not.toContain('cookie-credential-value')
          expect(content).not.toContain('authorization-credential-value')
          expect(content).not.toContain('csrf-credential-value')
        }
      }
    }
  } finally {
    rmSync(output, { recursive: true, force: true })
  }
})

test('staging_harness_preserves_web_gates', () => {
  console.log('Staging authoring: fixture coverage only; live verification was not run.')
  const normal = readFileSync('playwright.config.ts', 'utf8')
  const stagingConfig = readFileSync('playwright.staging.config.ts', 'utf8')
  const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
  expect(normal).toContain('**/e2e-staging-authoring.spec.ts')
  expect(stagingConfig).not.toContain('webServer')
  expect(stagingConfig).toContain("retries: 0")
  expect(stagingConfig).toContain("workers: 1")
  expect(packageJson.scripts.test).toBe('playwright test')
  expect(packageJson.scripts['test:staging']).toContain('playwright.staging.config.ts')
})
