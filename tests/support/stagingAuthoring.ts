import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'

import type { APIRequestContext } from '@playwright/test'

import type {
  AuthoringList,
  AuthoringSession,
  Board,
  Job,
  Me,
  Project,
  Queue,
  Repo,
  SweepHistoryEntry,
} from '../../src/api/types.ts'

export type CheckStatus = 'PASS' | 'FAIL' | 'NOT VERIFIED'
export type Check = { name: string; status: CheckStatus; reason: string; evidence?: unknown }
export type LiveFailureStage = 'preflight' | 'conversation' | 'proposal' | 'filing' | 'scheduling' | 'github'

export type StagingConfig = {
  consoleOrigin: string
  apiOrigin: string
  storageState: string
  workspaceId: string
  projectId: string
  expectedOrg: string
  boardNumber: number
  controlRepo: string
  targetRepos: string[]
  expectedBotLogin: string
  followupAnswer: string
  githubReads: boolean
  pollMs: number
  turnMs: number
  filingMs: number
  sweepMs: number
  overallMs: number
}

export type SafeTarget = Pick<
  StagingConfig,
  'consoleOrigin' | 'apiOrigin' | 'workspaceId' | 'projectId' | 'expectedOrg' | 'boardNumber' | 'controlRepo' | 'targetRepos'
>

export type StagingReport = {
  runId: string
  sessionId: string | null
  startedAt: string
  finishedAt: string
  target: SafeTarget | null
  live: true
  overall: CheckStatus
  spec: { repo: string; sha: string; path: string } | null
  issues: { index: number; ref: string; url: string | null }[]
  checks: Check[]
}

export const ACKNOWLEDGEMENT = 'dedicated-disposable-project-with-authoring-mutations'
export const STAGING_REPORT_BUFFER_MS = 120_000

export class OverallBudgetExhausted extends Error {
  constructor(readonly stage: LiveFailureStage) {
    super(`overall staging budget exhausted during ${stage}`)
    this.name = 'OverallBudgetExhausted'
  }
}

export async function withinOverallBudget<T>(
  deadline: number,
  stage: () => LiveFailureStage,
  operation: () => Promise<T>,
): Promise<T> {
  if (!Number.isFinite(deadline)) return operation()
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new OverallBudgetExhausted(stage())
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(() => reject(new OverallBudgetExhausted(stage())), remaining)
      }),
    ])
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId)
  }
}

const required = (env: NodeJS.ProcessEnv, name: string, errors: string[]): string => {
  const value = env[name]?.trim()
  if (!value) errors.push(`${name} is required`)
  return value ?? ''
}

function origin(value: string, name: string, errors: string[]): string {
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:' || parsed.origin !== value) errors.push(`${name} must be an HTTPS origin without a path`)
    return parsed.origin
  } catch {
    errors.push(`${name} must be a valid HTTPS origin`)
    return value
  }
}

function boundedInt(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
  errors: string[],
): number {
  const raw = env[name]
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    errors.push(`${name} must be an integer from ${minimum} through ${maximum}`)
    return fallback
  }
  return value
}

export function loadStagingConfig(
  env: NodeJS.ProcessEnv = process.env,
  checkout = process.cwd(),
  fileExists: (path: string) => boolean = existsSync,
): { config: StagingConfig | null; errors: string[] } {
  const errors: string[] = []
  if (env.AUTOP_STAGING_AUTHORING_ENABLED !== 'true') errors.push('AUTOP_STAGING_AUTHORING_ENABLED must be exactly true')
  if (env.AUTOP_STAGING_AUTHORING_ACK !== ACKNOWLEDGEMENT) {
    errors.push(`AUTOP_STAGING_AUTHORING_ACK must be exactly ${ACKNOWLEDGEMENT}`)
  }
  const consoleOrigin = origin(required(env, 'AUTOP_STAGING_CONSOLE_ORIGIN', errors), 'AUTOP_STAGING_CONSOLE_ORIGIN', errors)
  const apiOrigin = origin(required(env, 'AUTOP_STAGING_API_ORIGIN', errors), 'AUTOP_STAGING_API_ORIGIN', errors)
  const storageState = required(env, 'AUTOP_STAGING_STORAGE_STATE', errors)
  if (storageState && (!isAbsolute(storageState) || !fileExists(storageState))) {
    errors.push('AUTOP_STAGING_STORAGE_STATE must name an existing absolute file')
  } else if (storageState) {
    try {
      if (!statSync(storageState).isFile()) errors.push('AUTOP_STAGING_STORAGE_STATE must name a file')
      const parsedState = JSON.parse(readFileSync(storageState, 'utf8')) as unknown
      if (!parsedState || typeof parsedState !== 'object' || !Array.isArray((parsedState as { cookies?: unknown }).cookies) || !Array.isArray((parsedState as { origins?: unknown }).origins)) {
        errors.push('AUTOP_STAGING_STORAGE_STATE must contain Playwright storage state')
      }
      const resolvedCheckout = realpathSync(checkout)
      const resolvedState = realpathSync(storageState)
      const pathFromCheckout = relative(resolvedCheckout, resolvedState)
      if (pathFromCheckout === '' || (!pathFromCheckout.startsWith('..') && !isAbsolute(pathFromCheckout))) {
        errors.push('AUTOP_STAGING_STORAGE_STATE must be outside the Git checkout')
      }
    } catch {
      errors.push('AUTOP_STAGING_STORAGE_STATE must be a readable Playwright storage-state JSON file')
    }
  }
  const workspaceId = required(env, 'AUTOP_STAGING_WORKSPACE_ID', errors)
  const projectId = required(env, 'AUTOP_STAGING_PROJECT_ID', errors)
  const expectedOrg = required(env, 'AUTOP_STAGING_EXPECTED_ORG', errors).toLowerCase()
  const controlRepo = required(env, 'AUTOP_STAGING_CONTROL_REPO', errors).toLowerCase()
  const expectedBotLogin = required(env, 'AUTOP_STAGING_EXPECTED_BOT_LOGIN', errors).toLowerCase()
  const followupAnswer = required(env, 'AUTOP_STAGING_FOLLOWUP_ANSWER', errors)
  if (followupAnswer.length > 1_000) errors.push('AUTOP_STAGING_FOLLOWUP_ANSWER must be at most 1000 characters')
  const boardNumber = boundedInt(env, 'AUTOP_STAGING_BOARD_NUMBER', 0, 1, 1_000_000, errors)
  const targetRepos = (env.AUTOP_STAGING_TARGET_REPOS ?? '')
    .split(',')
    .map((repo) => repo.trim().toLowerCase())
    .filter(Boolean)
  if (targetRepos.length === 0) errors.push('AUTOP_STAGING_TARGET_REPOS must be a comma-separated, non-empty allowlist')
  if (new Set(targetRepos).size !== targetRepos.length) errors.push('AUTOP_STAGING_TARGET_REPOS must not contain duplicates')
  if (targetRepos.some((repo) => !repo.startsWith(`${expectedOrg}/`) || repo.split('/').length !== 2)) {
    errors.push('every AUTOP_STAGING_TARGET_REPOS entry must be owner/repo in AUTOP_STAGING_EXPECTED_ORG')
  }
  if (controlRepo && (!controlRepo.startsWith(`${expectedOrg}/`) || controlRepo.split('/').length !== 2)) {
    errors.push('AUTOP_STAGING_CONTROL_REPO must be owner/repo in AUTOP_STAGING_EXPECTED_ORG')
  }
  const githubReads = env.AUTOP_STAGING_GITHUB_READS === 'true'
  if (env.AUTOP_STAGING_GITHUB_READS && !['true', 'false'].includes(env.AUTOP_STAGING_GITHUB_READS)) {
    errors.push('AUTOP_STAGING_GITHUB_READS must be exactly true or false')
  }
  const pollMs = boundedInt(env, 'AUTOP_STAGING_POLL_MS', 5_000, 1_000, 30_000, errors)
  const turnMs = boundedInt(env, 'AUTOP_STAGING_TURN_MS', 600_000, 30_000, 1_800_000, errors)
  const filingMs = boundedInt(env, 'AUTOP_STAGING_FILING_MS', 600_000, 30_000, 1_800_000, errors)
  const sweepMs = boundedInt(env, 'AUTOP_STAGING_SWEEP_MS', 900_000, 30_000, 2_700_000, errors)
  const overallMs = boundedInt(env, 'AUTOP_STAGING_OVERALL_MS', 3_000_000, 240_000, 3_600_000, errors)
  if ((2 * turnMs) + filingMs + sweepMs + STAGING_REPORT_BUFFER_MS > overallMs) {
    errors.push('two turn deadlines, filing, sweep and a 120000ms reporting buffer must fit within AUTOP_STAGING_OVERALL_MS')
  }

  const config: StagingConfig = {
    consoleOrigin,
    apiOrigin,
    storageState,
    workspaceId,
    projectId,
    expectedOrg,
    boardNumber,
    controlRepo,
    targetRepos,
    expectedBotLogin,
    followupAnswer,
    githubReads,
    pollMs,
    turnMs,
    filingMs,
    sweepMs,
    overallMs,
  }
  return { config: errors.length === 0 ? config : null, errors }
}

export function safeTarget(config: StagingConfig): SafeTarget {
  const { consoleOrigin, apiOrigin, workspaceId, projectId, expectedOrg, boardNumber, controlRepo, targetRepos } = config
  return { consoleOrigin, apiOrigin, workspaceId, projectId, expectedOrg, boardNumber, controlRepo, targetRepos }
}

export async function apiGet<T>(request: APIRequestContext, config: StagingConfig, path: string): Promise<T> {
  const response = await request.get(`${config.apiOrigin}${path}`, { failOnStatusCode: false })
  if (!response.ok()) throw new Error(`GET ${path} returned HTTP ${response.status()}`)
  return response.json() as Promise<T>
}

export type PreflightReads = { me: Me; project: Project; repos: Repo[]; authoring: AuthoringList }

export async function readPreflight(request: APIRequestContext, config: StagingConfig): Promise<PreflightReads> {
  const root = `/api/v1/workspaces/${encodeURIComponent(config.workspaceId)}`
  const me = await apiGet<Me>(request, config, '/api/v1/me')
  const project = await apiGet<Project>(request, config, `${root}/projects/${encodeURIComponent(config.projectId)}`)
  const [repos, authoring] = await Promise.all([
    apiGet<Repo[]>(request, config, `${root}/orgs/${project.org.id}/repos`),
    apiGet<AuthoringList>(request, config, `${root}/projects/${encodeURIComponent(config.projectId)}/authoring`),
  ])
  return { me, project, repos, authoring }
}

export function validatePreflight(config: StagingConfig, reads: PreflightReads): Check {
  const workspace = reads.me.workspaces.find((candidate) => candidate.id === config.workspaceId)
  if (!workspace) return fail('preflight', 'authenticated account cannot access the configured workspace')
  if (workspace.role !== 'owner') return fail('preflight', `workspace role is ${workspace.role}, not owner`)
  const project = reads.project
  if (project.id !== config.projectId) return fail('preflight', `project response id is ${project.id}`)
  if (project.org.login.toLowerCase() !== config.expectedOrg) return fail('preflight', `project organisation is ${project.org.login}`)
  if (project.board.number !== config.boardNumber) return fail('preflight', `project board is ${project.board.number}`)
  if (project.status !== 'active') return fail('preflight', `project is ${project.status}; paused details were not recorded`)
  const byId = new Map(reads.repos.map((repo) => [repo.id, repo.full_name.toLowerCase()]))
  const control = byId.get(project.control_repo_id)
  if (control !== config.controlRepo) return fail('preflight', `project control repository is ${control ?? 'unavailable'}`)
  const selected = [project.control_repo_id, ...project.repo_ids].map((id) => reads.repos.find((repo) => repo.id === id))
  if (selected.some((repo) => !repo?.covered || repo.archived)) return fail('preflight', 'a configured repository is unavailable, archived or not covered by all Apps')
  const actualTargets = project.repo_ids.map((id) => byId.get(id) ?? `unavailable-id:${id}`).sort()
  const expectedTargets = [...config.targetRepos].sort()
  if (JSON.stringify(actualTargets) !== JSON.stringify(expectedTargets)) {
    return fail('preflight', `project target repositories are ${actualTargets.join(', ')}`)
  }
  if (!reads.authoring.route.ok) return fail('preflight', 'authoring route is unusable; route details were not recorded')
  if (!reads.authoring.route.provider || !reads.authoring.route.model) return fail('preflight', 'authoring route does not name a provider and model')
  return pass('preflight', 'authenticated owner, project identity, repository allowlist and authoring route match')
}

export function conversationInputs(config: StagingConfig, runId: string, integrationBranch: string): { opening: string; answer: string; titles: [string, string, string] } {
  const titles: [string, string, string] = [
    `AUTOP staging ${runId}: documentation epic`,
    `AUTOP staging ${runId}: documentation story one`,
    `AUTOP staging ${runId}: documentation story two`,
  ]
  const opening = `[AUTOP-STAGING ${runId}] Plan disposable documentation-only work for ${config.targetRepos.join(', ')}. Ask me one question with at least two choices before proposing anything. Do not file issues yet.`
  const answer = `${config.followupAnswer}\n\nCreate exactly one disposable documentation-only epic with exactly two bounded stories and one dependency between the stories. Use only ${config.targetRepos.join(', ')}. Use the integration branch ${integrationBranch}. Use these exact titles: "${titles[0]}", "${titles[1]}", and "${titles[2]}". Keep every change documentation-only. Do not add standalone issues or human tasks.`
  return { opening, answer, titles }
}

export function validateConversation(session: AuthoringSession, opening: string, answer: string): Check {
  const exchange = session.messages.filter((message) => message.role !== 'plane')
  if (exchange.length < 3) return fail('conversation', `observed only ${exchange.length} person/assistant messages`)
  const [first, second, third] = exchange
  if (first.role !== 'person' || first.content !== opening) return fail('conversation', 'opening person message is missing or out of order')
  if (second.role !== 'assistant' || !second.content.includes('?') || !second.choices || second.choices.length < 2) {
    return fail('conversation', 'assistant did not ask a question with at least two choices in the second message')
  }
  if (third.role !== 'person' || third.content !== answer) return fail('conversation', 'follow-up person answer is missing or out of order')
  return pass('conversation', 'ordered person/assistant/person exchange contains the required question and choices')
}

export function answerTurnSettled(session: AuthoringSession, opening: string, answer: string): boolean {
  return !['turn_queued', 'turn_running'].includes(session.state)
    && validateConversation(session, opening, answer).status === 'PASS'
}

export function validateProposal(session: AuthoringSession, config: StagingConfig, integrationBranch: string, titles: [string, string, string]): Check {
  if (session.state !== 'proposed') return fail('proposal', `session state is ${session.state}, not proposed`)
  const proposal = session.proposal
  if (!proposal) return fail('proposal', 'session has no proposal')
  if (proposal.discarded) return fail('proposal', 'proposal is discarded')
  if (proposal.validation.length > 0) return fail('proposal', `plane validation returned ${proposal.validation.length} refusal reason(s); details were not recorded`)
  if (!session.spec || session.spec.repo.toLowerCase() !== config.controlRepo || !/^[0-9a-f]{40}$/i.test(session.spec.sha)) {
    return fail('proposal', 'proposal lacks a commit-pinned spec in the configured control repository')
  }
  if (!/^specs\/[^/]+\/spec\.md$/.test(session.spec.path)) return fail('proposal', `unexpected spec path ${session.spec.path}`)
  const items = proposal.items
  const epics = items.filter((item) => item.kind === 'epic')
  const stories = items.filter((item) => item.kind === 'story')
  if (items.length !== 3 || epics.length !== 1 || stories.length !== 2) {
    return fail('proposal', `expected one epic and two stories; observed ${epics.length} epic, ${stories.length} stories, ${items.length} total`)
  }
  const indices = new Set(items.map((item) => item.index))
  if (indices.size !== items.length) return fail('proposal', 'proposal item indices are not unique')
  if (items.some((item) => !config.targetRepos.includes(item.repo.toLowerCase()))) return fail('proposal', 'proposal contains a repository outside the allowlist')
  if (items.some((item) => item.human)) return fail('proposal', 'proposal contains a human task')
  if (epics[0].title !== titles[0] || JSON.stringify(stories.map((story) => story.title).sort()) !== JSON.stringify(titles.slice(1).sort())) {
    return fail('proposal', 'proposal titles do not match the uniquely marked documentation-only request')
  }
  if (epics[0].integration_branch !== integrationBranch) return fail('proposal', `integration branch is ${epics[0].integration_branch ?? 'missing'}`)
  if (epics[0].parent != null || (epics[0].blocked_by?.length ?? 0) > 0) {
    return fail('proposal', 'the epic must not have a parent or dependency edge')
  }
  if (stories.some((story) => story.parent !== epics[0].index || story.size_upper_bound == null || story.size_upper_bound > 300)) {
    return fail('proposal', 'each story must be bounded to 300 lines and parented by the epic')
  }
  if (items.some((item) => !item.spec_anchor)) return fail('proposal', 'every proposal item must carry a spec anchor')
  const storyIndices = new Set(stories.map((story) => story.index))
  const dependencyEdges = stories.flatMap((story) =>
    (story.blocked_by ?? []).filter((blocked): blocked is number => typeof blocked === 'number').map((blocked) => [story.index, blocked]),
  )
  const allBlockers = stories.flatMap((story) => story.blocked_by ?? [])
  if (allBlockers.length !== 1 || dependencyEdges.length !== 1 || !storyIndices.has(dependencyEdges[0][1]) || dependencyEdges[0][0] === dependencyEdges[0][1]) {
    return fail('proposal', 'the two stories must have exactly one dependency edge between them')
  }
  return pass('proposal', 'proposal is the expected allowlisted epic/two-story tree with one dependency and pinned spec')
}

export function filedReferences(session: AuthoringSession): { index: number; ref: string; url: string | null }[] {
  return (session.proposal?.items ?? []).flatMap((item) => {
    const entry = session.filing && 'items' in session.filing ? session.filing.items[String(item.index)] : undefined
    if (!entry || !('issue' in entry)) return []
    const expectedUrl = `https://github.com/${entry.issue.replace('#', '/issues/')}`
    return [{ index: item.index, ref: entry.issue, url: entry.url === expectedUrl ? entry.url : null }]
  })
}

function authoredProposal(proposal: AuthoringSession['proposal']): string | undefined {
  if (!proposal) return JSON.stringify(proposal)
  return JSON.stringify({
    ...proposal,
    items: proposal.items.map((item) => {
      const authored = { ...item }
      // The API fills this derived URL once the issue is filed.
      delete authored.url
      return authored
    }),
  })
}

export function validateFiling(confirmed: AuthoringSession, beforeReload: AuthoringSession, afterReload: AuthoringSession): Check {
  const proposal = confirmed.proposal
  const beforeFiling = beforeReload.filing && 'items' in beforeReload.filing ? beforeReload.filing : null
  const afterFiling = afterReload.filing && 'items' in afterReload.filing ? afterReload.filing : null
  if (!proposal || !confirmed.spec) return fail('filing', 'confirmed proposal or spec identity is missing')
  if (authoredProposal(beforeReload.proposal) !== authoredProposal(proposal) || authoredProposal(afterReload.proposal) !== authoredProposal(proposal)) {
    return fail('filing', 'proposal changed after confirmation or reload')
  }
  const expectedSpec = specIdentity(confirmed)
  if (specIdentity(beforeReload) !== expectedSpec || specIdentity(afterReload) !== expectedSpec) {
    return fail('filing', 'pinned spec identity changed after confirmation or reload')
  }
  if (!proposal || beforeReload.state !== 'filed' || !beforeFiling) return fail('filing', `filing state is ${beforeReload.state}`)
  if (beforeFiling.merge !== 'merged') return fail('filing', 'control spec merge is not merged; merge details were not recorded')
  const expectedIndices = proposal.items.map((item) => String(item.index)).sort()
  if (JSON.stringify(Object.keys(beforeFiling.items).sort()) !== JSON.stringify(expectedIndices)) {
    return fail('filing', 'filing index mapping does not exactly match the confirmed proposal')
  }
  const expectedSession = cloneSession(beforeReload, { proposal })
  const refs = filedReferences(expectedSession)
  if (refs.length !== proposal.items.length) return fail('filing', `only ${refs.length} of ${proposal.items.length} items have filed references`)
  if (new Set(refs.map((entry) => entry.ref)).size !== refs.length) return fail('filing', 'filed references are not unique')
  for (const item of proposal.items) {
    const entry = beforeFiling.items[String(item.index)]
    if (!entry || !('issue' in entry)) return fail('filing', `proposal item ${item.index} is incomplete`)
    if (entry.error) return fail('filing', `proposal item ${item.index} has a filing error; details were not recorded`)
    if (!new RegExp(`^${escapeRegex(item.repo)}#[1-9][0-9]*$`, 'i').test(entry.issue)) return fail('filing', `proposal item ${item.index} has an invalid filed reference; reference details were not recorded`)
  }
  const epic = proposal.items.find((item) => item.kind === 'epic')
  const expectedEpic = epic ? beforeFiling.items[String(epic.index)] : undefined
  const expectedIssues = proposal.items.filter((item) => item.kind !== 'epic').map((item) => beforeFiling?.items[String(item.index)]).flatMap((entry) => entry && 'issue' in entry ? [entry.issue] : [])
  if (!beforeReload.filed || !expectedEpic || !('issue' in expectedEpic) || beforeReload.filed.epic !== expectedEpic.issue || JSON.stringify(beforeReload.filed.issues) !== JSON.stringify(expectedIssues)) {
    return fail('filing', 'session filed summary does not match proposal-index filing references')
  }
  if (JSON.stringify(confirmed.messages) !== JSON.stringify(beforeReload.messages) || JSON.stringify(beforeReload.messages) !== JSON.stringify(afterReload.messages)) {
    return fail('filing', 'transcript changed after confirmation or reload')
  }
  if (JSON.stringify(Object.keys(afterFiling?.items ?? {}).sort()) !== JSON.stringify(expectedIndices)) {
    return fail('filing', 'reloaded filing index mapping does not exactly match the confirmed proposal')
  }
  const reloadedExpectedSession = cloneSession(afterReload, { proposal })
  if (JSON.stringify(refs) !== JSON.stringify(filedReferences(reloadedExpectedSession))) return fail('filing', 'filed references changed after reload')
  if (afterReload.state !== 'filed') return fail('filing', `reloaded session state is ${afterReload.state}`)
  if (JSON.stringify(beforeReload.filed) !== JSON.stringify(afterReload.filed)) return fail('filing', 'filed summary changed after reload')
  if (Object.values(afterFiling?.items ?? {}).some((entry) => 'error' in entry && entry.error)) return fail('filing', 'reloaded filing contains an error')
  if (afterFiling?.merge !== 'merged') return fail('filing', 'reloaded control spec merge is not merged; merge details were not recorded')
  return pass('filing', 'filing completed once, transcript and unique references persisted, and control spec merged')
}

function specIdentity(session: AuthoringSession): string | null {
  return session.spec ? `${session.spec.repo}@${session.spec.sha}:${session.spec.path}` : null
}

export type SchedulingReads = { board: Board; queue: Queue; sweeps: SweepHistoryEntry[]; jobs: Job[] }

export async function pollScheduling(
  timeoutMs: number,
  intervalMs: number,
  read: () => Promise<SchedulingReads>,
  validate: (reads: SchedulingReads) => Check,
): Promise<Check> {
  let latest = fail('scheduling', 'scheduling deadline elapsed before the first completed read')
  try {
    await poll('scheduling evidence', timeoutMs, intervalMs, read, (reads) => {
      latest = validate(reads)
      return latest.status !== 'FAIL'
    })
  } catch (error) {
    if (!(error instanceof Error && error.message.startsWith('scheduling evidence did not settle within '))) throw error
    // Keep the last on-time validation (including sanitized hold/refusal details).
  }
  return latest
}

export function validateScheduling(
  session: AuthoringSession,
  reads: SchedulingReads,
  confirmationStartedAt: string,
  expectedOrg: string,
  boardNumber: number,
  projectId: string,
): Check {
  if (reads.board.org.toLowerCase() !== expectedOrg.toLowerCase()) return fail('scheduling', `board response organisation is ${reads.board.org}`)
  if (reads.board.number !== boardNumber) return fail('scheduling', `board response is ${reads.board.number}`)
  if (reads.board.truncated) return notVerified('scheduling', 'board evidence is truncated')
  if (reads.queue.truncated) return notVerified('scheduling', 'queue evidence is truncated')
  const refs = filedReferences(session)
  const cards = new Set(reads.board.cards.flatMap((card) => card.repo && card.number ? [`${card.repo}#${card.number}`] : []))
  const missingCards = refs.filter((entry) => !cards.has(entry.ref)).map((entry) => entry.ref)
  if (missingCards.length > 0) return fail('scheduling', `filed cards absent from board: ${missingCards.join(', ')}`)
  const confirmation = Date.parse(confirmationStartedAt)
  const newSweeps = reads.sweeps.filter((entry) => entry.project_id === projectId && Date.parse(entry.started_at) >= confirmation)
  if (newSweeps.length === 0) return fail('scheduling', `no new sweep observed; ${schedulingReasonSummary(reads.queue.holds, newSweeps)}`)
  const completedSweeps = newSweeps.filter((entry) => entry.finished_at && !entry.report?.error)
  if (completedSweeps.length === 0) {
    if (newSweeps.some((entry) => !entry.finished_at)) return fail('scheduling', `all new sweeps are still running; ${schedulingReasonSummary(reads.queue.holds, newSweeps)}`)
    return fail('scheduling', `all new completed sweeps reported errors; ${schedulingReasonSummary(reads.queue.holds, newSweeps)}`)
  }
  const items = new Map((session.proposal?.items ?? []).map((item) => [item.index, item]))
  const unblockedStoryRefs = refs.filter((entry) => {
    const item = items.get(entry.index)
    return item?.kind === 'story' && (item.blocked_by?.length ?? 0) === 0
  }).map((entry) => entry.ref)
  const match = completedSweeps.flatMap((sweep) => reads.jobs
    .filter((entry) => entry.kind === 'implement' && entry.project_id === projectId && Date.parse(entry.created_at) >= Date.parse(sweep.started_at) && unblockedStoryRefs.includes(entry.target))
    .map((job) => ({ sweep, job }))).at(0)
  if (!match) return fail('scheduling', `no completed sweep has a new implement job for an unblocked filed story; ${schedulingReasonSummary(reads.queue.holds, newSweeps)}`)
  const { sweep, job } = match
  const observedReasons = schedulingReasons(reads.queue.holds, newSweeps)
  const reasonSummary = observedReasons.length > 0 ? `; ${observedReasons.join('; ')}` : ''
  return pass('scheduling', `board contains all filed cards; sweep ${sweep.id} created implement job ${job.id} for ${job.target}${reasonSummary}`, {
    boardStatuses: reads.board.cards.filter((card) => card.repo && card.number && refs.some((entry) => entry.ref === `${card.repo}#${card.number}`)).map((card) => ({ ref: `${card.repo}#${card.number}`, status: card.status })),
    sweepId: sweep.id,
    jobId: job.id,
    holdCount: reads.queue.holds.length,
    observedReasons,
  })
}

function schedulingReasonSummary(holds: string[], sweeps: SweepHistoryEntry[]): string {
  const reasons = schedulingReasons(holds, sweeps)
  return reasons.length > 0 ? reasons.join('; ') : 'no hold or refusal reasons observed'
}

function schedulingReasons(holds: string[], sweeps: SweepHistoryEntry[]): string[] {
  return [
    ...holds.map((reason) => `queue hold: ${sanitizeObservedReason(reason)}`),
    ...sweeps.flatMap((sweep) => Object.entries(sweep.report ?? {})
      .filter(([key]) => key !== 'stranded_draft_holds' && /error|reason|refus|hold/i.test(key))
      .map(([key, value]) => `sweep ${sweep.id} ${key}: ${sanitizeObservedReason(value)}`)),
  ]
}

function sanitizeObservedReason(value: unknown): string {
  const sanitized = typeof value === 'string' ? sanitizeCredentialText(value) : JSON.stringify(redactSensitiveValues(value)) ?? String(value)
  return sanitized
    .replace(/\b(cookie|authorization|x-csrf-token)\s*:\s*[^\r\n]*/gi, '$1: [redacted]')
    .replace(/(https?:\/\/)[^/@\s]+:[^/@\s]+@/gi, '$1[redacted]@')
    .slice(0, 500)
}

function redactSensitiveValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitiveValues)
  if (typeof value === 'string') return sanitizeCredentialText(value)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key,
    /cookie|authorization|csrf|token|secret|password|api[_-]?key/i.test(key) ? '[redacted]' : redactSensitiveValues(entry),
  ]))
}

function sanitizeCredentialText(value: string): string {
  // Header dumps can be quoted, escaped or embedded in another error string.
  // Omit the diagnostic rather than guess where a credential's value ends.
  if (/\b(cookie|authorization|x-csrf-token)\b["'\\\s]*[:=]/i.test(value)) return '[redacted credential-bearing diagnostic]'
  return value.replace(
    /\b(csrf(?:[_-]?token)?|(?:access|refresh|id)[_-]?token|api[_-]?key|token|secret|password)\b["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;&}\]]+)/gi,
    '$1=[redacted]',
  )
}

export async function poll<T>(label: string, timeoutMs: number, intervalMs: number, read: () => Promise<T>, done: (value: T) => boolean, deadline = Date.now() + timeoutMs): Promise<T> {
  let observed: T | undefined
  while (true) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    const result = await Promise.race([
      read().then((value) => ({ kind: 'value' as const, value, completedAt: Date.now() })),
      new Promise<{ kind: 'timeout' }>((resolvePromise) => {
        timeoutId = setTimeout(() => resolvePromise({ kind: 'timeout' }), remaining)
      }),
    ]).finally(() => {
      if (timeoutId !== undefined) clearTimeout(timeoutId)
    })
    if (result.kind === 'timeout' || result.completedAt > deadline) break
    observed = result.value
    if (done(observed)) return observed
    const sleepMs = Math.min(intervalMs, Math.max(0, deadline - Date.now()))
    if (sleepMs === 0) break
    await new Promise((resolvePromise) => setTimeout(resolvePromise, sleepMs))
  }
  throw new Error(`${label} did not settle within ${timeoutMs}ms; last observed state: ${observedState(observed)}`)
}

function observedState(value: unknown): string {
  if (value && typeof value === 'object' && 'state' in value) return String((value as { state: unknown }).state)
  return 'condition not met'
}

export function pass(name: string, reason: string, evidence?: unknown): Check {
  return { name, status: 'PASS', reason, ...(evidence === undefined ? {} : { evidence }) }
}

export function fail(name: string, reason: string, evidence?: unknown): Check {
  return { name, status: 'FAIL', reason, ...(evidence === undefined ? {} : { evidence }) }
}

export function notVerified(name: string, reason: string): Check {
  return { name, status: 'NOT VERIFIED', reason }
}

export function controlledLiveFailure(stage: LiveFailureStage, _error: unknown): Check {
  return fail('live_scenario', `unexpected failure during ${stage}; authenticated error details were not recorded`)
}

export function overallBudgetFailure(stage: LiveFailureStage): Check {
  return fail('overall_budget', `overall staging budget exhausted during ${stage}; authenticated error details were not recorded`)
}

export function overallStatus(checks: Check[]): CheckStatus {
  if (checks.some((check) => check.status === 'FAIL')) return 'FAIL'
  if (checks.some((check) => check.status === 'NOT VERIFIED') || checks.length === 0) return 'NOT VERIFIED'
  return 'PASS'
}

export function buildReport(input: Omit<StagingReport, 'overall' | 'finishedAt'>): StagingReport {
  return { ...input, finishedAt: new Date().toISOString(), overall: overallStatus(input.checks) }
}

export function writeReport(report: StagingReport, outputRoot = resolve('test-results/staging-authoring')): { json: string; markdown: string } {
  mkdirSync(outputRoot, { recursive: true })
  const json = resolve(outputRoot, `${report.runId}.json`)
  const markdown = resolve(outputRoot, `${report.runId}.md`)
  writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  const lines = [
    `# Staging authoring verification: ${report.overall}`,
    '',
    `- Run: ${report.runId}`,
    `- Session: ${report.sessionId ?? 'not created'}`,
    `- Started: ${report.startedAt}`,
    `- Finished: ${report.finishedAt}`,
    `- Target: ${report.target ? `${report.target.expectedOrg} board ${report.target.boardNumber}, project ${report.target.projectId}` : 'configuration rejected'}`,
    `- Spec: ${report.spec ? `${report.spec.repo}@${report.spec.sha}:${report.spec.path}` : 'not observed'}`,
    `- Issues: ${report.issues.map((entry) => `${entry.index}=${entry.ref}${entry.url ? ` (${entry.url})` : ''}`).map(md).join(', ') || 'none'}`,
    '',
    '| Check | Status | Reason |',
    '| --- | --- | --- |',
    ...report.checks.map((check) => `| ${md(check.name)} | ${check.status} | ${md(check.reason)} |`),
    '',
    'This report contains no cookies, CSRF values, storage state or authenticated traffic.',
  ]
  writeFileSync(markdown, `${lines.join('\n')}\n`, { mode: 0o600 })
  return { json, markdown }
}

function md(value: string): string {
  return value.replaceAll('|', '\\|').replaceAll('\n', ' ')
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function cloneSession(session: AuthoringSession, changes: Partial<AuthoringSession> = {}): AuthoringSession {
  return structuredClone({ ...session, ...changes })
}
