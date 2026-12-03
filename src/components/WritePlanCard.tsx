// Spec 044 US8: a setup plan is evidence, not an editor. File contents are
// text nodes, and any change goes through discard and another chat turn.

import { useRef } from 'react'

import type { AuthoringSession, PlanWrite, Repo, SetupFacts, SetupFiling, Verification } from '../api/types'
import { safeGithubUrl, targetLabel, targetUrl } from '../lib/format'
import { Badge, ConfirmButton, FormError, GitHubLink } from './ui'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function repoList(repos: string[]) {
  return repos.length < 2 ? repos.join('') : `${repos.slice(0, -1).join(', ')} and ${repos.at(-1)}`
}

type PlanFile = { path: string; content: string; replaces: boolean | null; verification?: Verification[] }

function filesFor(writes: PlanWrite[], facts?: SetupFacts): PlanFile[] {
  return writes.flatMap<PlanFile>((write) => {
    if (write.kind === 'file') return [{ path: write.path, content: write.content, replaces: write.replaces, verification: write.verification }]
    if (write.kind !== 'control_bootstrap') return []
    const knownFiles = facts?.control_repo.files
    return Object.entries(write.files).map(([path, content]) => ({
      path,
      content,
      replaces: knownFiles ? knownFiles[path] ?? false : null,
      verification: undefined,
    }))
  })
}

function VerificationRow({ result }: { result: Verification }) {
  const status = result.exit_status === null ? '– not run' : `${result.exit_status === 0 ? '✓' : '✕'} exit ${result.exit_status}`
  const tone = result.exit_status === 0 ? 'ok' : result.exit_status === null ? 'muted' : 'bad'
  return (
    <li>
      <code>{result.command}</code>
      <span className={`write-plan__verify write-plan__verify--${tone}`}>{status}</span>
    </li>
  )
}

function failure(entry: SetupFiling['repos'][string] | undefined) {
  if (entry?.labels && entry.labels !== 'done') return entry.labels.error
  if (entry?.pr && 'error' in entry.pr) return entry.pr.error
  return null
}

type Props = {
  session: AuthoringSession
  facts?: SetupFacts
  factsError?: unknown
  repositories?: Repo[]
  controlRepositoryId?: number
  onConfirm: () => Promise<boolean>
  onDiscard: () => Promise<boolean>
  busy: boolean
  error: unknown
}

export function WriteValidationReasons({ reasons }: { reasons: string[] }) {
  return (
    <ul className="message__reasons" aria-label="Refused writes">
      {reasons.map((reason, index) => <li key={index}>{reason}</li>)}
    </ul>
  )
}

export function WritePlanCard({ session, facts, factsError, repositories, controlRepositoryId, onConfirm, onDiscard, busy, error }: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  const plan = session.plan
  if (!plan) return null
  const repos = [...new Set(plan.writes.map((write) => write.repo))]
  const groups = repos.map((repo) => ({ repo, writes: plan.writes.filter((write) => write.repo === repo) }))
  const fileCount = groups.reduce((total, group) => total + filesFor(group.writes, facts).length, 0)
  const labelCount = groups.filter((group) => group.writes.some((write) => write.kind === 'labels')).length
  const hasBootstrap = plan.writes.some((write) => write.kind === 'control_bootstrap')
  const filing = session.filing && 'repos' in session.filing ? session.filing : null
  const controlRepository = facts?.control_repo.full_name ?? repositories?.find((repo) => repo.id === controlRepositoryId)?.full_name
  const hasControlWrite = plan.writes.some((write) => write.kind === 'control_bootstrap' || write.repo === controlRepository)
  const reviewReady = !!controlRepository
    && (labelCount === 0 || !!facts)
    && (!hasControlWrite || !!facts)
    && (!hasBootstrap || !!facts?.control_repo.files)
  const repoIds = new Map([
    ...(repositories?.map((repo) => [repo.full_name, String(repo.id)] as const) ?? []),
    ...(facts?.repos.map((repo) => [repo.full_name, String(repo.id)] as const) ?? []),
    ...(facts ? [[facts.control_repo.full_name, String(facts.control_repo.id)] as const] : []),
  ])
  const retryRepos = filing ? groups.filter(({ repo, writes }) => {
    const entry = filing.repos[repoIds.get(repo) ?? repo]
    const pull = entry?.pr && 'ref' in entry.pr ? entry.pr : null
    const labelsDone = !writes.some((write) => write.kind === 'labels') || entry?.labels === 'done'
    const pullDone = !writes.some((write) => write.kind !== 'labels') || pull !== null
    return !!failure(entry) || !labelsDone || !pullDone
  }).map(({ repo }) => repo) : []
  async function confirm() {
    if (await onConfirm()) heading.current?.focus()
  }
  return (
    <section className="panel write-plan" aria-labelledby="write-plan-heading">
      <h2 id="write-plan-heading" ref={heading} tabIndex={-1}>Write plan</h2>
      <p className="write-plan__summary">
        {plural(fileCount, 'file')} in {plural(repos.length, 'repository', 'repositories')}, labels in {labelCount}
      </p>
      {!reviewReady && <p className="muted" role="status">
        {factsError ? 'Setup facts could not be loaded.' : facts ? 'Repository file details are unavailable.' : 'Setup facts are loading.'}{' '}
        Write confirmation is disabled until the file, label and scaffold details are available.
      </p>}
      <div className="write-plan__groups">
        {groups.map(({ repo, writes }) => {
          const pull = writes.flatMap((write) => 'pr' in write && write.pr ? [write.pr] : [])[0]
          const hasLabels = writes.some((write) => write.kind === 'labels')
          const isControlRepo = writes.some((write) => write.kind === 'control_bootstrap') || repo === controlRepository
          return (
            <section key={repo} className="write-plan__repo" aria-labelledby={`write-plan-${repo}`}>
              <h3 id={`write-plan-${repo}`}><code>{repo}</code></h3>
              {pull && <p className="write-plan__pull"><span className="muted">Pull request</span> {pull.title}</p>}
              <ul className="write-plan__files">
                {filesFor(writes, facts).map((file) => (
                  <li key={file.path}>
                    <details>
                      <summary><code>{file.path}</code>{' '}
                        {file.replaces === null
                          ? <Badge value="unknown" label="file status unavailable" />
                          : <Badge value={file.replaces ? 'replaces' : 'new'} label={file.replaces ? 'replaces existing' : 'new file'} />}
                      </summary>
                      <pre>{file.content}</pre>
                    </details>
                    {file.verification && <ul className="write-plan__verification" aria-label={`Verification for ${file.path}`}>
                      {file.verification.map((result, index) => <VerificationRow key={index} result={result} />)}
                    </ul>}
                  </li>
                ))}
              </ul>
              {hasLabels && <p className="write-plan__labels"><span className="muted">Labels</span> {facts?.labels_required.join(', ') ?? 'unavailable'}</p>}
              {isControlRepo && <p className="write-plan__scaffold"><span className="muted">Control scaffold</span> {facts ? `version ${facts.scaffold.version}` : 'unavailable'}</p>}
            </section>
          )
        })}
      </div>
      {filing && <ul className="write-plan__progress" aria-label="Repository progress">
        {repos.map((repo) => {
          const entry = filing.repos[repoIds.get(repo) ?? repo]
          const failed = failure(entry)
          const pull = entry?.pr && 'ref' in entry.pr ? entry.pr : null
          const writes = groups.find((group) => group.repo === repo)?.writes ?? []
          const labelsDone = !writes.some((write) => write.kind === 'labels') || entry?.labels === 'done'
          const pullDone = !writes.some((write) => write.kind !== 'labels') || pull !== null
          const done = !failed && labelsDone && pullDone
          return (
            <li key={repo}>
              <code>{repo}</code>
              <span>
                <Badge value={failed ? 'failed' : done ? 'done' : 'pending'} /> {failed}
                {pull && <GitHubLink href={safeGithubUrl(pull.url ?? null) ?? targetUrl(pull.ref)}>{targetLabel(pull.ref)}</GitHubLink>}
              </span>
              {failed && <ConfirmButton label="Retry" confirmLabel={`Write in ${repoList(retryRepos)}; Autop Coder opens one pull request per repository`} disabled={busy || !reviewReady} completionFocusRef={heading} onConfirm={confirm} />}
            </li>
          )
        })}
      </ul>}
      <FormError error={error} />
      {session.state === 'proposed' && <div className="write-plan__actions">
        <ConfirmButton label={`Write ${plural(fileCount, 'file')}`} confirmLabel={`Write in ${repoList(repos)}; Autop Coder opens one pull request per repository`} disabled={busy || !reviewReady} completionFocusRef={heading} onConfirm={confirm} />
        <ConfirmButton label="Discard plan" confirmLabel="Yes, discard plan" danger disabled={busy} onConfirm={async () => { await onDiscard() }} />
      </div>}
    </section>
  )
}
