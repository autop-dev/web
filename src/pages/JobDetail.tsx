import { memo, type ReactNode, type RefObject, useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import { type Attempt, type JobDetail, type JobTiming, TERMINAL_STATES } from '../api/types'
import { ItemPage } from '../components/ItemPage'
import { LogStream } from '../components/LogStream'
import { OutcomeText } from '../components/OutcomeText'
import {
  Badge,
  ConfirmButton,
  DateTime,
  FormError,
  GitHubLink,
} from '../components/ui'
import { useAction } from '../lib/useAction'
import { cleanLogText, duration, safeGithubUrl, targetUrl } from '../lib/format'
import { jobsCollectionHref, validatedJobsReturn } from '../lib/jobsReturn'
import { navigate, useLocation } from '../lib/router'
import { Link } from '../components/Link'
import { useWorkspace } from '../lib/session'
import { usePlaneClock } from '../lib/usePlaneClock'
import { useResource } from '../lib/useResource'

// The job refreshes every 10 seconds while active; the log need not re-render.
const Log = memo(LogStream)

// Mirrors atc/api/v1_console.py RERUNNABLE: comment-driven kinds are re-run
// from GitHub, where their comment lives.
const RERUNNABLE = new Set([
  'noop',
  'implement',
  'pr_review',
  'pre_review',
  'ci_fix',
  'conflict_fix',
  'epic_finalize',
  'retro',
  'project_audit',
])

function text(value: unknown): string | null {
  const cleaned = typeof value === 'string' ? cleanLogText(value).trim() : ''
  return cleaned === '' ? null : cleaned
}

// Where a latest attempt can explain itself, in display order. The runtime's
// own words sit under `run`; nothing else in the outcome is read as prose.
const EXPLANATION_FIELDS = ['reason', 'note', 'error', 'headline', 'result']
const RUN_FIELDS = ['headline', 'result']

/** Every distinct explanation the latest attempt supplies, in full. */
function explanations(outcome: Record<string, unknown>): string[] {
  const run = outcome.run
  const nested =
    typeof run === 'object' && run !== null && !Array.isArray(run) ? (run as Record<string, unknown>) : {}
  const found = [
    ...EXPLANATION_FIELDS.map((key) => text(outcome[key])),
    ...RUN_FIELDS.map((key) => text(nested[key])),
  ]
  return [...new Set(found.filter((value) => value !== null))]
}

const flat = (value: string) => value.replace(/\s+/g, ' ').trim()

/** The plane's job note is often an explanation cut short: it repeats one when
 * it equals it or is its prefix, with or without a trailing ellipsis. */
function repeats(note: string, shown: string[]): boolean {
  const prefix = flat(flat(note).replace(/(…|\.{3})$/, ''))
  return prefix !== '' && shown.some((value) => flat(value).startsWith(prefix))
}

/** The answer to "what happened?": the state, everything the latest attempt
 * says about its outcome, and the plane's note where it adds context. */
function Headline({ job, statusRef }: { job: JobDetail; statusRef: RefObject<HTMLParagraphElement | null> }) {
  const last: Attempt | undefined = job.attempts[job.attempts.length - 1]
  const outcome = last?.outcome ?? {}
  const explained = explanations(outcome)
  const note = text(job.note)
  // With nothing else to say, the note is the explanation.
  const shown = explained.length === 0 && note ? [note] : explained
  const statusNote = note && explained.length > 0 && !repeats(note, explained) ? note : null
  const pr = safeGithubUrl(outcome.pr) ?? safeGithubUrl(outcome.pr_url)
  // An audit's report (spec 035): Markdown, below what the attempt says.
  // Cleaned but not trimmed: leading indentation is Markdown.
  const cleaned = job.kind === 'project_audit' && typeof outcome.report === 'string' ? cleanLogText(outcome.report) : ''
  const report = cleaned.trim() === '' ? null : cleaned
  return (
    <section className={`panel headline headline--${job.state}`} aria-labelledby="outcome">
      <h2 id="outcome">Outcome</h2>
      <p className="headline__state" ref={statusRef} tabIndex={-1}>
        <span data-testid="outcome-state">
          <Badge value={job.state} />
        </span>
        {job.cancel_requested && !TERMINAL_STATES.includes(job.state) && (
          <span className="muted"> cancellation requested</span>
        )}
      </p>
      {shown.map((value, i) => <OutcomeText key={i} text={value} />)}
      {statusNote && (
        <p className="headline__note">
          <span className="muted">Status note: </span>
          <span data-testid="outcome-note">{statusNote}</span>
        </p>
      )}
      {report && (
        <>
          <p className="markdown__heading">
            <strong>Audit report</strong>
          </p>
          <OutcomeText text={report} />
        </>
      )}
      {pr && (
        <p>
          <GitHubLink href={pr}>Pull request</GitHubLink>
        </p>
      )}
    </section>
  )
}

const unavailable = <span className="muted">unavailable</span>

/** Whole seconds from the response's `as_of` to `now`; an active lease counts
 * only until it expires, as the plane counts it. */
function sinceAsOf(timing: JobTiming, now: number, until?: string | null): number {
  const cap = until ? Date.parse(until) : Number.NaN
  const seconds = Math.floor(((Number.isNaN(cap) ? now : Math.min(now, cap)) - Date.parse(timing.as_of)) / 1000)
  return Number.isNaN(seconds) ? 0 : Math.max(0, seconds)
}

/** Execution the response's figures leave out by `now`, while a lease runs. */
const running = (timing: JobTiming | undefined, now: number) =>
  timing?.running ? sinceAsOf(timing, now, timing.lease_expires_at) : 0

function runnerName(attempt: Attempt): ReactNode {
  if (attempt.runner_name === undefined) return unavailable
  return attempt.runner_name ?? <span className="muted">deleted runner</span>
}

function queueWait(job: JobDetail, now: number): ReactNode {
  const t = job.timing
  if (!t) return unavailable
  if (t.first_started_at || TERMINAL_STATES.includes(job.state)) return `Waited ${duration(t.queued_seconds)}`
  return `Waiting ${duration(t.queued_seconds + sinceAsOf(t, now))} so far`
}

function runTime(job: JobDetail, now: number): ReactNode {
  const t = job.timing
  if (job.attempts.length === 0) return 'Not started'
  if (t?.execution_seconds == null) return unavailable
  if (t.running) return `Running ${duration(t.execution_seconds + running(t, now))} so far`
  return `Ran ${duration(t.execution_seconds)}${TERMINAL_STATES.includes(job.state) ? '' : ' so far'}`
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="facts__row">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/** State and time at a glance; every time is a date and time with its age. */
function Status({ job }: { job: JobDetail }) {
  const now = usePlaneClock(job.timing?.as_of)
  const last = job.attempts.at(-1)
  return (
    <section className="panel" aria-labelledby="job-status">
      <h2 id="job-status">Status</h2>
      <dl className="facts status">
        <Fact term="State">
          <Badge value={job.state} />
        </Fact>
        <Fact term="Priority">{job.priority}</Fact>
        <Fact term="Runner">{last ? runnerName(last) : 'Not claimed'}</Fact>
        <Fact term="Attempts">{job.attempts.length}</Fact>
        <Fact term="Created">
          <DateTime iso={job.created_at} now={now} />
        </Fact>
        <Fact term="Started">
          {last ? <DateTime iso={job.timing?.first_started_at} now={now} /> : 'Not started'}
        </Fact>
        <Fact term="Finished">
          {TERMINAL_STATES.includes(job.state) ? <DateTime iso={job.timing?.ended_at} now={now} /> : 'Not finished'}
        </Fact>
        <Fact term="Updated">
          <DateTime iso={job.updated_at} now={now} />
        </Fact>
        <Fact term="Queue wait">{queueWait(job, now)}</Fact>
        <Fact term="Run time">{runTime(job, now)}</Fact>
      </dl>
    </section>
  )
}

/** `live`: the job's latest attempt, the only one an active lease can run. */
function attemptDuration(attempt: Attempt, live: boolean, timing: JobTiming | undefined, now: number): ReactNode {
  if (attempt.execution_seconds === undefined) return unavailable
  if (attempt.ended_at !== null) return duration(attempt.execution_seconds)
  return `${duration(attempt.execution_seconds + (live ? running(timing, now) : 0))} so far`
}

// Memoised: the outcome does not change with the clock that ticks its row.
const AttemptOutcome = memo(function AttemptOutcome({ outcome }: { outcome: Attempt['outcome'] }) {
  if (!outcome || Object.keys(outcome).length === 0) return <span className="muted">—</span>
  return (
    <details>
      <summary>{text(outcome.headline) ?? text(outcome.result) ?? 'details'}</summary>
      <pre className="code">{cleanLogText(JSON.stringify(outcome, null, 2))}</pre>
    </details>
  )
})

function Attempts({ job }: { job: JobDetail }) {
  const now = usePlaneClock(job.timing?.as_of)
  if (job.attempts.length === 0) return <p className="muted">Not claimed by a runner yet.</p>
  return (
    <div className="table-wrap">
      <table className="table table--stack">
        <caption className="visually-hidden">Attempts</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">State</th>
            <th scope="col">Runner</th>
            <th scope="col">Started</th>
            <th scope="col">Ended</th>
            <th scope="col">Duration</th>
            <th scope="col">Runner build</th>
            <th scope="col">Outcome</th>
          </tr>
        </thead>
        <tbody>
          {job.attempts.map((a) => (
            <tr key={a.id}>
              <th scope="row" data-label="Attempt">
                {a.ordinal}
              </th>
              <td data-label="State">
                <Badge value={a.state} />
              </td>
              <td data-label="Runner">{runnerName(a)}</td>
              <td data-label="Started">
                <DateTime iso={a.started_at} now={now} />
              </td>
              <td data-label="Ended">
                {a.ended_at === null ? 'Not finished' : <DateTime iso={a.ended_at} now={now} />}
              </td>
              <td data-label="Duration">{attemptDuration(a, a === job.attempts.at(-1), job.timing, now)}</td>
              <td data-label="Runner build">
                <span>
                  {a.runner_tag ?? '—'}
                  {a.protocol !== null && <span className="muted"> · protocol {a.protocol}</span>}
                </span>
              </td>
              <td className="cell-wrap" data-label="Outcome">
                <AttemptOutcome outcome={a.outcome} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Actions({ job }: { job: JobDetail }) {
  if (job.actions.length === 0) return null
  return (
    <section className="panel" aria-labelledby="plane-actions">
      <h2 id="plane-actions">GitHub actions by Autop</h2>
      <ul className="plain">
        {job.actions.map((a) => (
          <li key={a.id}>
            <Badge value={a.state} /> {a.kind.replace(/_/g, ' ')}
            {a.number !== null && ` #${a.number}`}
            {a.attempts > 1 && <span className="muted"> · {a.attempts} tries</span>}
            {a.last_error && <span className="muted"> · {cleanLogText(a.last_error)}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function JobDetailPage({ id }: { id: string }) {
  const { workspaceId, canManageProject } = useWorkspace()
  const { search } = useLocation()
  // Refresh every 10 seconds (while the tab is visible) until the last loaded
  // job is terminal.
  const [polling, setPolling] = useState(true)
  const job = useResource(() => endpoints.job(workspaceId, id), [workspaceId, id], polling ? 10_000 : undefined)
  const action = useAction()
  const statusRef = useRef<HTMLParagraphElement>(null)
  const cancellationFocusRef = useRef<HTMLElement | null>(null)
  const terminal = job.data ? TERMINAL_STATES.includes(job.data.state) : false
  if (job.data && polling === terminal) setPolling(!terminal)

  const requestedJobsHref = validatedJobsReturn(search.get('return_to'))
  if (!job.data) {
    return (
      <ItemPage
        title="Job" back={{ to: requestedJobsHref ?? '/jobs', label: 'Jobs' }} sourceName="Job"
        dataPresent={false}
        loading={job.loading}
        error={job.error}
        onRetry={job.reload}
      />
    )
  }
  const j = job.data
  const jobsHref = requestedJobsHref ?? jobsCollectionHref(new URLSearchParams({ project: j.project_id }))
  return (
    <ItemPage
      sourceName="Job"
      dataPresent
      loading={job.loading}
      error={job.error}
      allowStale
      staleAt={j.updated_at}
      onRetry={job.reload}
      back={{ to: jobsHref, label: 'Jobs' }}
        title={`${j.kind.replace(/_/g, ' ')} · ${j.target}`}
      subtitle={
        <>
          {j.priority}
          {targetUrl(j.target) && (
            <>
              {' · '}
              <GitHubLink href={targetUrl(j.target)}>Open on GitHub</GitHubLink>
            </>
          )}
        </>
      }
      actions={
        <>
          <Link className="btn" to={`/projects/${j.project_id}`}>
            Project
          </Link>
            {canManageProject && !terminal && !j.cancel_requested && (
              <ConfirmButton
                label="Cancel"
                confirmLabel="Cancel job"
                description={
                  `Request cancellation of ${j.kind.replace(/_/g, ' ')} for ${j.target}.`
                }
                pendingLabel="Requesting cancellation…"
                completionFocusRef={cancellationFocusRef}
                danger
                disabled={action.busy}
                onConfirm={async () => {
                  cancellationFocusRef.current = null
                  const updated = await action.run(() => endpoints.cancelJob(workspaceId, id))
                  if (updated) {
                    // Keep focus on a mounted status through the asynchronous reload.
                    cancellationFocusRef.current = statusRef.current
                    job.reload()
                  }
                }}
              />
            )}
            {canManageProject && terminal && RERUNNABLE.has(j.kind) && (
              <ConfirmButton
                label="Re-run"
                confirmLabel="Start again"
                description={
                  `Create a new run of ${j.kind.replace(/_/g, ' ')} for ${j.target}.`
                }
                pendingLabel="Starting new run…"
                disabled={action.busy}
                onConfirm={async () => {
                  const fresh = await action.run(() => endpoints.rerunJob(workspaceId, id))
                  if (fresh) navigate(`/jobs/${fresh.id}`)
                }}
              />
            )}
        </>
      }
    >
      {canManageProject && <FormError error={action.error} />}
      <div className="job-detail">
      <Headline job={j} statusRef={statusRef} />
      <Status job={j} />
      <Log workspaceId={workspaceId} jobId={id} asOf={j.timing?.as_of} onEnd={job.reload} />
      <section className="panel" aria-labelledby="attempts">
        <h2 id="attempts">Attempts</h2>
        <Attempts job={j} />
      </section>
      <Actions job={j} />
      </div>
    </ItemPage>
  )
}
