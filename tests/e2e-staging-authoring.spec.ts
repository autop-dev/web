import { randomUUID } from 'node:crypto'

import { expect, test } from '@playwright/test'

import type { AuthoringSession, Board, Job, Queue, SweepHistoryEntry } from '../src/api/types.ts'
import {
  answerTurnSettled,
  apiGet,
  buildReport,
  cloneSession,
  controlledLiveFailure,
  conversationInputs,
  fail,
  filedReferences,
  loadStagingConfig,
  notVerified,
  OverallBudgetExhausted,
  overallBudgetFailure,
  pass,
  poll,
  pollScheduling,
  readPreflight,
  safeTarget,
  STAGING_REPORT_BUFFER_MS,
  type Check,
  type LiveFailureStage,
  type SchedulingReads,
  validateConversation,
  validateFiling,
  validatePreflight,
  validateProposal,
  validateScheduling,
  writeReport,
  withinOverallBudget,
} from './support/stagingAuthoring.ts'
import { readGithubEvidence, validateGithubEvidence } from './support/stagingGithub.ts'

test('live staging authoring files and schedules the proposed stories', async ({ page, request }) => {
  const startedAtMs = Date.now()
  const startedAt = new Date().toISOString()
  const runId = `${startedAt.replaceAll(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
  const loaded = loadStagingConfig()
  const checks: Check[] = []
  let session: AuthoringSession | null = null
  let sessionId: string | null = null
  let failureStage: LiveFailureStage = 'preflight'

  const finish = () => {
    const report = buildReport({
      runId,
      sessionId,
      startedAt,
      target: loaded.config ? safeTarget(loaded.config) : null,
      live: true,
      spec: session?.spec ? { repo: session.spec.repo, sha: session.spec.sha, path: session.spec.path } : null,
      issues: session ? filedReferences(session) : [],
      checks,
    })
    const paths = writeReport(report)
    expect(report.overall, `live staging result ${report.overall}; reports: ${paths.json}, ${paths.markdown}`).toBe('PASS')
  }

  if (!loaded.config) {
    checks.push(notVerified('configuration', loaded.errors.join('; ')))
    finish()
    return
  }
  const config = loaded.config
  const verificationDeadline = startedAtMs + config.overallMs - STAGING_REPORT_BUFFER_MS
  const root = `/api/v1/workspaces/${encodeURIComponent(config.workspaceId)}`
  const sessionPath = (id: string) => `${root}/projects/${encodeURIComponent(config.projectId)}/authoring/${encodeURIComponent(id)}`
  const readSession = async (id: string) => {
    const observed = await apiGet<AuthoringSession>(request, config, sessionPath(id))
    session = observed
    return observed
  }
  const integrationBranch = `epic/staging-authoring-${runId.toLowerCase()}`
  const inputs = conversationInputs(config, runId, integrationBranch)
  const observedApiOrigins = new Set<string>()
  page.on('request', (browserRequest) => {
    const url = new URL(browserRequest.url())
    if (url.pathname.startsWith('/api/v1/')) observedApiOrigins.add(url.origin)
  })

  const runVerification = async () => {
    const preflight = validatePreflight(config, await readPreflight(request, config))
    checks.push(preflight)
    if (preflight.status !== 'PASS') throw new Error(preflight.reason)

    failureStage = 'conversation'
    await page.goto(`/chat?project=${encodeURIComponent(config.projectId)}`)
    await expect(page.getByLabel('Message')).toBeVisible()
    const initialApiOrigin = observedApiOrigins.size === 1 && observedApiOrigins.has(config.apiOrigin)
      ? pass('browser_api_origin', `deployed console uses only ${config.apiOrigin}`)
      : fail('browser_api_origin', `deployed console API origins were ${[...observedApiOrigins].join(', ') || 'not observed'}`)
    checks.push(initialApiOrigin)
    if (initialApiOrigin.status !== 'PASS') throw new Error(initialApiOrigin.reason)
    const initialTurnDeadline = Date.now() + config.turnMs
    await page.getByLabel('Message').fill(inputs.opening)
    await page.getByRole('button', { name: 'Send message' }).click()
    const navigationRemainingMs = initialTurnDeadline - Date.now()
    if (navigationRemainingMs <= 0) throw new Error(`initial authoring turn did not settle within ${config.turnMs}ms before session navigation`)
    await page.waitForURL(new RegExp(`/projects/${escapeRegex(config.projectId)}/authoring/[^/?#]+`), { timeout: navigationRemainingMs })
    sessionId = decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1) ?? '')
    if (!sessionId) throw new Error('deployed UI did not expose the created session id')

    session = await poll(
      'initial authoring turn',
      config.turnMs,
      config.pollMs,
      () => readSession(sessionId as string),
      (value) => !['turn_queued', 'turn_running'].includes(value.state),
      initialTurnDeadline,
    )
    const exchange = session.messages.filter((message) => message.role !== 'plane')
    const question = exchange[1]
    if (exchange[0]?.role !== 'person' || exchange[0].content !== inputs.opening || question?.role !== 'assistant' || !question.content.includes('?') || !question.choices || question.choices.length < 2) {
      throw new Error(`assistant question/choices missing after initial turn; observed state ${session.state}`)
    }
    await expect(page.locator('.message--assistant').last()).toBeVisible()
    for (const choice of question.choices) await expect(page.getByRole('button', { name: choice, exact: true })).toBeVisible()

    await page.locator('#authoring-message').fill(inputs.answer)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    failureStage = 'proposal'
    session = await poll(
      'proposal turn',
      config.turnMs,
      config.pollMs,
      () => readSession(sessionId as string),
      (value) => answerTurnSettled(value, inputs.opening, inputs.answer),
    )
    const conversation = validateConversation(session, inputs.opening, inputs.answer)
    const proposal = validateProposal(session, config, integrationBranch, inputs.titles)
    checks.push(conversation, proposal)
    if (conversation.status !== 'PASS') throw new Error(conversation.reason)
    if (proposal.status !== 'PASS') throw new Error(proposal.reason)
    const confirmed = structuredClone(session)

    await expect(page.getByRole('heading', { name: 'Proposal · 1 epic, 2 stories' })).toBeVisible()
    await page.getByRole('button', { name: 'File 3 issues', exact: true }).click()
    const confirmationStartedAt = new Date().toISOString()
    await page.getByRole('button', { name: /^File 3 issues in / }).click()
    failureStage = 'filing'
    session = await poll(
      'issue filing and control-spec merge',
      config.filingMs,
      config.pollMs,
      () => readSession(sessionId as string),
      (value) => {
        const filing = value.filing && 'items' in value.filing ? value.filing : null
        const merge = filing?.merge
        return value.state === 'failed'
          || (value.state === 'filed' && merge === 'merged')
          || (typeof merge === 'string' && /failed|refused|conflict|error/i.test(merge))
          || Object.values(filing?.items ?? {}).some((item) => 'error' in item && !('issue' in item))
      },
    )
    const filed = session
    await page.reload()
    await expect(page.getByRole('region', { name: 'Conversation' })).toBeVisible()
    const reloaded = await apiGet<AuthoringSession>(request, config, sessionPath(sessionId))
    session = cloneSession(reloaded, { proposal: confirmed.proposal, spec: confirmed.spec })
    const filing = validateFiling(confirmed, filed, reloaded)
    checks.push(filing)
    if (filing.status !== 'PASS') throw new Error(filing.reason)

    failureStage = 'scheduling'
    const scheduling = await pollScheduling(
      config.sweepMs,
      config.pollMs,
      async (): Promise<SchedulingReads> => {
        const [board, queue, sweeps, jobs] = await Promise.all([
          apiGet<Board>(request, config, `${root}/projects/${encodeURIComponent(config.projectId)}/board`),
          apiGet<Queue>(request, config, `${root}/projects/${encodeURIComponent(config.projectId)}/queue`),
          apiGet<SweepHistoryEntry[]>(request, config, `${root}/sweeps?project_id=${encodeURIComponent(config.projectId)}&limit=50`),
          apiGet<Job[]>(request, config, `${root}/jobs?project_id=${encodeURIComponent(config.projectId)}&limit=100`),
        ])
        return { board, queue, sweeps, jobs }
      },
      (reads) => validateScheduling(session as AuthoringSession, reads, confirmationStartedAt, config.expectedOrg, config.boardNumber, config.projectId),
    )
    checks.push(scheduling)

    failureStage = 'github'
    const github = validateGithubEvidence(config, session, await readGithubEvidence(config, session, undefined, verificationDeadline))
    checks.push(github)

    if (observedApiOrigins.size !== 1 || !observedApiOrigins.has(config.apiOrigin)) {
      checks.push(fail('browser_api_origin_after_run', `deployed console later used ${[...observedApiOrigins].join(', ') || 'no API origin'}`))
    }
  }

  try {
    await withinOverallBudget(verificationDeadline, () => failureStage, runVerification)
  } catch (error) {
    if (error instanceof OverallBudgetExhausted) {
      checks.push(overallBudgetFailure(error.stage))
    } else if (!checks.some((check) => check.status !== 'PASS')) {
      checks.push(controlledLiveFailure(failureStage, error))
    }
  }
  finish()
})

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
