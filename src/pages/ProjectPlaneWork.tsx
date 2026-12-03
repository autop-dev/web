// The plane's deterministic housekeeping of one project, shown on the
// project rather than among the agent work in Jobs: the latest board sweep
// and each repository's latest worktree cleanup (`reap_worktrees`).
import { endpoints } from '../api/endpoints'
import type { Job, Project } from '../api/types'
import { Badge, DateTime, Time } from '../components/ui'
import { Link } from '../components/Link'
import { useWorkspace } from '../lib/session'
import { usePlaneClock } from '../lib/usePlaneClock'
import { useResource } from '../lib/useResource'

const LIVE = new Set(['queued', 'leased', 'reconciling'])

export const MANUAL_SWEEPS_NOTICE =
  'Automatic sweeps are off (scheduler.poll_minutes is 0). Use Sweep now or set poll_minutes.'

export const manualOnly = (project: Project) => project.scheduler?.poll_minutes === 0

export function SweepCadence({ project, canManage }: { project: Project; canManage: boolean }) {
  const cadence = project.scheduler?.poll_minutes
  if (cadence === undefined) return null
  if (cadence > 0) return <>every {cadence === 1 ? 'minute' : `${cadence} minutes`}</>
  return (
    <span className="sweep-notice" role="note">
      Automatic sweeps are off (scheduler.poll_minutes is 0). Use{' '}
      <Link to={`/projects/${project.id}`}>Sweep now</Link> or{' '}
      {canManage ? <Link to={`/projects/${project.id}/advanced`}>set poll_minutes</Link> : 'set poll_minutes'}.
    </span>
  )
}

/** The newest board sweep: when it finished (or that it is running) and its
 * error, if the plane recorded one. */
export function LastSweep({ projectId }: { projectId: string }) {
  const { workspaceId } = useWorkspace()
  const sweeps = useResource(
    () => endpoints.sweeps(workspaceId, { project_id: projectId, limit: 1 }),
    [workspaceId, projectId],
    10000,
  )
  const now = usePlaneClock(undefined)
  if (sweeps.data === undefined) return <span className="muted">{sweeps.error ? 'unavailable' : 'loading…'}</span>
  const [last] = sweeps.data
  if (!last) return <span className="muted">no sweep yet</span>
  if (!last.finished_at) {
    return (
      <>
        <Badge value="running" /> started <DateTime iso={last.started_at} now={now} />
      </>
    )
  }
  const error = last.report?.error
  return (
    <>
      <DateTime iso={last.finished_at} now={now} />
      {typeof error === 'string' && (
        <>
          {' '}
          <Badge value="failed" label="finished with error" />
          <span className="plane-error">{error}</span>
        </>
      )}
    </>
  )
}

/** One repository's latest worktree cleanup, linked to its job. */
export function WorktreeCleanup({ job, loaded, failed }: { job: Job | undefined; loaded: boolean; failed: boolean }) {
  if (!job) {
    if (!loaded) return failed ? <span className="repo-cleanup muted">Worktree cleanup unavailable</span> : null
    return <span className="repo-cleanup muted">Worktree cleanup: not run yet</span>
  }
  const link = <Link to={`/jobs/${job.id}`}>Worktree cleanup</Link>
  if (LIVE.has(job.state)) {
    return (
      <span className="repo-cleanup">
        {link} <Badge value={job.state} />
      </span>
    )
  }
  return (
    <span className="repo-cleanup">
      {link} {job.state !== 'succeeded' && <Badge value={job.state} />}{' '}
      <Time iso={job.updated_at} />
      {job.note && <span className="muted"> · {job.note}</span>}
    </span>
  )
}
