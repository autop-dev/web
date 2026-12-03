import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import type { AuthoringSession, ProposalItem } from '../../src/api/types.ts'
import {
  fail,
  filedReferences,
  notVerified,
  OverallBudgetExhausted,
  pass,
  type Check,
  type StagingConfig,
  withinOverallBudget,
} from './stagingAuthoring.ts'

const execFileAsync = promisify(execFile)

type IssueRead = { ref: string; author: string; body: string }
export type GithubEvidence = {
  available: boolean
  reason: string | null
  issues: Record<string, IssueRead>
  parents: Record<string, string | null>
  blockedBy: Record<string, string[]>
  integrationRefs: Record<string, boolean>
  authoringBranchDeleted: boolean | null
  specFileAtCommit: boolean | null
  specPublished: boolean | null
}

export type GhResult = { kind: 'ok'; value: unknown } | { kind: 'missing' } | { kind: 'denied'; reason: string }
export type GithubReader = (endpoint: string, timeoutMs?: number) => Promise<GhResult>

async function gh(endpoint: string, timeoutMs = 15_000): Promise<GhResult> {
  try {
    const { stdout } = await execFileAsync('gh', ['api', '--method', 'GET', endpoint, '-H', 'Accept: application/vnd.github+json', '-H', 'X-GitHub-Api-Version: 2026-03-10'], {
      encoding: 'utf8',
      maxBuffer: 5 * 1024 * 1024,
      timeout: Math.max(1, Math.min(15_000, timeoutMs)),
      env: process.env,
    })
    return { kind: 'ok', value: JSON.parse(stdout) as unknown }
  } catch (error) {
    const stderr = typeof error === 'object' && error && 'stderr' in error ? String(error.stderr) : ''
    if (/HTTP 404|Not Found/i.test(stderr)) return { kind: 'missing' }
    return { kind: 'denied', reason: `GitHub read failed for ${endpoint}` }
  }
}

function splitRef(ref: string): { repo: string; number: number } {
  const match = /^([^#]+)#([1-9][0-9]*)$/.exec(ref)
  if (!match) throw new Error(`invalid filed reference ${ref}`)
  return { repo: match[1], number: Number(match[2]) }
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function issueRef(value: unknown): string | null {
  const item = object(value)
  const repositoryUrl = typeof item?.repository_url === 'string' ? item.repository_url : null
  const htmlUrl = typeof item?.html_url === 'string' ? item.html_url : null
  const number = typeof item?.number === 'number' ? item.number : null
  const repo = repositoryUrl?.match(/\/repos\/([^/]+\/[^/]+)$/)?.[1] ?? htmlUrl?.match(/github\.com\/([^/]+\/[^/]+)\/issues\//)?.[1]
  return repo && number ? `${repo}#${number}` : null
}

export async function readGithubEvidence(
  config: StagingConfig,
  session: AuthoringSession,
  read: GithubReader = gh,
  deadline = Number.POSITIVE_INFINITY,
): Promise<GithubEvidence> {
  if (!config.githubReads) {
    return unavailable('AUTOP_STAGING_GITHUB_READS is false; required GitHub evidence was not authorized')
  }
  try {
    const budgetedRead = (endpoint: string) => withinOverallBudget(
      deadline,
      () => 'github',
      () => read(endpoint, Math.max(1, deadline - Date.now())),
    )
    const refs = filedReferences(session)
    const evidence = available()
    const repositories = new Map<string, Record<string, unknown>>()
    for (const repo of new Set([config.controlRepo, ...(session.proposal?.items ?? []).map((item) => item.repo)])) {
      const result = await budgetedRead(`repos/${repo}`)
      if (result.kind !== 'ok') return unavailable(result.kind === 'missing' ? `GitHub repository access is unavailable for ${repo}` : result.reason)
      const metadata = object(result.value)
      if (!metadata) return unavailable(`GitHub repository response for ${repo} is truncated`)
      repositories.set(repo.toLowerCase(), metadata)
    }
    for (const filed of refs) {
      const { repo, number } = splitRef(filed.ref)
      const issueResult = await budgetedRead(`repos/${repo}/issues/${number}`)
      if (issueResult.kind === 'denied') return unavailable(issueResult.reason)
      if (issueResult.kind === 'missing') return evidence
      const rawIssue = object(issueResult.value)
      const author = object(rawIssue?.user)?.login
      if (!rawIssue || typeof author !== 'string' || typeof rawIssue.body !== 'string') {
        return unavailable(`GitHub issue response for ${filed.ref} is incomplete or truncated`)
      }
      evidence.issues[String(filed.index)] = { ref: filed.ref, author, body: rawIssue.body }
      const parentResult = await budgetedRead(`repos/${repo}/issues/${number}/parent`)
      if (parentResult.kind === 'denied') return unavailable(parentResult.reason)
      const parent = parentResult.kind === 'missing' ? null : issueRef(parentResult.value)
      if (parentResult.kind === 'ok' && !parent) return unavailable(`GitHub parent response for ${filed.ref} is incomplete`)
      evidence.parents[String(filed.index)] = parent
      const dependencyResult = await budgetedRead(`repos/${repo}/issues/${number}/dependencies/blocked_by`)
      if (dependencyResult.kind !== 'ok') {
        return unavailable(dependencyResult.kind === 'missing' ? `GitHub dependency evidence is unavailable for ${filed.ref}` : dependencyResult.reason)
      }
      if (!Array.isArray(dependencyResult.value)) return unavailable(`GitHub dependency response for ${filed.ref} is truncated`)
      const dependencies = dependencyResult.value.map(issueRef)
      if (dependencies.some((ref) => ref === null)) return unavailable(`GitHub dependency response for ${filed.ref} is incomplete`)
      evidence.blockedBy[String(filed.index)] = dependencies as string[]
    }

    const branch = session.proposal?.items.find((item) => item.kind === 'epic')?.integration_branch
    if (!branch) return unavailable('proposal has no integration branch to verify')
    for (const repo of new Set((session.proposal?.items ?? []).map((item) => item.repo))) {
      const result = await budgetedRead(`repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`)
      if (result.kind === 'denied') return unavailable(result.reason)
      evidence.integrationRefs[repo] = result.kind === 'ok' && matchesCommitRef(result.value, branch)
    }

    if (!session.spec || !session.authoring_branch) return unavailable('session lacks spec or authoring branch evidence')
    const specRepo = session.spec.repo
    const encodedSpecPath = session.spec.path.split('/').map(encodeURIComponent).join('/')
    const specFile = await budgetedRead(`repos/${specRepo}/contents/${encodedSpecPath}?ref=${encodeURIComponent(session.spec.sha)}`)
    if (specFile.kind === 'denied') return unavailable(specFile.reason)
    if (specFile.kind === 'missing') {
      evidence.specFileAtCommit = false
    } else {
      const file = object(specFile.value)
      if (!file || file.type !== 'file') return unavailable('pinned spec file response is incomplete or truncated')
      evidence.specFileAtCommit = true
    }
    const specCommit = await budgetedRead(`repos/${specRepo}/commits/${session.spec.sha}`)
    if (specCommit.kind === 'denied') return unavailable(specCommit.reason)
    const repoRead = repositories.get(specRepo.toLowerCase())
    if (!repoRead || typeof repoRead.default_branch !== 'string') return unavailable('control repository default branch is unavailable')
    if (specCommit.kind === 'missing') {
      evidence.specPublished = false
    } else {
      const comparisonResult = await budgetedRead(`repos/${specRepo}/compare/${session.spec.sha}...${encodeURIComponent(repoRead.default_branch)}`)
      if (comparisonResult.kind === 'denied') return unavailable(comparisonResult.reason)
      const comparison = comparisonResult.kind === 'ok' ? object(comparisonResult.value) : null
      evidence.specPublished = comparison?.status === 'ahead' || comparison?.status === 'identical'
    }
    const authoringRef = await budgetedRead(`repos/${specRepo}/git/ref/heads/${encodeURIComponent(session.authoring_branch)}`)
    if (authoringRef.kind === 'denied') return unavailable(authoringRef.reason)
    evidence.authoringBranchDeleted = authoringRef.kind === 'missing'
    return evidence
  } catch (error) {
    if (error instanceof OverallBudgetExhausted) throw error
    return unavailable('GitHub evidence read failed; authenticated error details were not recorded')
  }
}

function matchesCommitRef(value: unknown, branch: string): boolean {
  const ref = object(value)
  const commit = object(ref?.object)
  return ref?.ref === `refs/heads/${branch}`
    && commit?.type === 'commit'
    && typeof commit.sha === 'string'
    && /^[0-9a-f]{40}$/i.test(commit.sha)
}

function available(): GithubEvidence {
  return {
    available: true,
    reason: null,
    issues: {},
    parents: {},
    blockedBy: {},
    integrationRefs: {},
    authoringBranchDeleted: null,
    specFileAtCommit: null,
    specPublished: null,
  }
}

function unavailable(reason: string): GithubEvidence {
  return {
    available: false,
    reason,
    issues: {},
    parents: {},
    blockedBy: {},
    integrationRefs: {},
    authoringBranchDeleted: null,
    specFileAtCommit: null,
    specPublished: null,
  }
}

function expectedBlockers(item: ProposalItem, refs: Map<number, string>): string[] {
  return (item.blocked_by ?? []).map((blocker) => typeof blocker === 'number' ? refs.get(blocker) ?? `missing-index:${blocker}` : blocker).sort()
}

function metadataValues(body: string, key: 'Spec' | 'Integration branch'): string[] {
  const name = key === 'Spec' ? 'spec' : 'integration[ \\t]+branch'
  return [...body.matchAll(new RegExp(`^[ \\t>*+-]*${name}:[ \\t]*\`?(.*?)\`?[ \\t\\r]*$`, 'gmi'))].map((match) => match[1])
}

export function validateGithubEvidence(config: StagingConfig, session: AuthoringSession, evidence: GithubEvidence): Check {
  if (!evidence.available) return notVerified('github', 'GitHub evidence is unavailable; authenticated read details were not recorded')
  if (!session.spec) return fail('github', 'session spec is absent')
  const refs = new Map(filedReferences(session).map((entry) => [entry.index, entry.ref]))
  const items = session.proposal?.items ?? []
  const epic = items.find((item) => item.kind === 'epic')
  if (!epic) return fail('github', 'proposal epic is absent')
  for (const item of items) {
    const issue = evidence.issues[String(item.index)]
    if (!issue) return fail('github', `issue evidence for item ${item.index} is missing`)
    if (issue.author.toLowerCase() !== config.expectedBotLogin) return fail('github', `${issue.ref} author is ${issue.author}`)
    const expectedSpec = `${session.spec.repo}@${session.spec.sha}:${session.spec.path}#${item.spec_anchor}`
    const specs = metadataValues(issue.body, 'Spec')
    if (specs.length !== 1 || specs[0] !== expectedSpec) {
      return fail('github', `${issue.ref} Spec metadata does not match the pinned item spec`)
    }
    if (item.kind === 'epic') {
      const branches = metadataValues(issue.body, 'Integration branch')
      if (!item.integration_branch || branches.length !== 1 || branches[0] !== item.integration_branch) {
        return fail('github', `${issue.ref} Integration branch metadata does not match the proposal`)
      }
    }
    if (!(String(item.index) in evidence.parents)) return fail('github', `${issue.ref} parent evidence is missing`)
    const expectedParent = item.kind === 'story' ? refs.get(epic.index) ?? null : null
    if (evidence.parents[String(item.index)] !== expectedParent) {
      return fail('github', `${issue.ref} parent is ${evidence.parents[String(item.index)] ?? 'none'}, expected ${expectedParent ?? 'none'}`)
    }
    if (!(String(item.index) in evidence.blockedBy)) return fail('github', `${issue.ref} dependency evidence is missing`)
    const actualBlockers = [...evidence.blockedBy[String(item.index)]].sort()
    const expected = expectedBlockers(item, refs)
    if (JSON.stringify(actualBlockers) !== JSON.stringify(expected)) {
      return fail('github', `${issue.ref} blockers are ${actualBlockers.join(', ') || 'none'}, expected ${expected.join(', ') || 'none'}`)
    }
  }
  const affectedRepos = [...new Set(items.map((item) => item.repo))]
  const missingRefs = affectedRepos.filter((repo) => evidence.integrationRefs[repo] !== true)
  if (missingRefs.length > 0) return fail('github', `integration branch is missing in ${missingRefs.join(', ')}`)
  if (!evidence.specFileAtCommit) return fail('github', 'pinned spec file is missing at the pinned commit')
  if (!evidence.specPublished) return fail('github', 'pinned spec commit is not an ancestor of the control default branch')
  if (!evidence.authoringBranchDeleted) return fail('github', 'authoring branch still exists')
  return pass('github', 'issue authors, metadata, native relationships, integration refs and published control spec match')
}
