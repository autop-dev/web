// The plane's deterministic housekeeping is no agent work: the project page
// shows it (the last board sweep, each repository's worktree cleanup), so
// job lists leave it out. The plane drops it before its limit
// (`exclude_kind`); the filter here covers an older plane that ignores it.
import { endpoints } from '../api/endpoints'
import type { Job } from '../api/types'
import { useWorkspace } from './session'
import { useResource } from './useResource'

export const REAP = 'reap_worktrees'
export const HOUSEKEEPING = [REAP]
export const withoutHousekeeping = (jobs: Job[]) => jobs.filter((j) => !HOUSEKEEPING.includes(j.kind))

/** The project's reap jobs, newest per repository; one read for every
 * repository (a few runners each reap a repo at most every 6 hours). */
export function useWorktreeCleanup(projectId: string) {
  const { workspaceId } = useWorkspace()
  const reaps = useResource(
    () => endpoints.jobs(workspaceId, { project_id: projectId, kind: REAP, limit: 100 }),
    [workspaceId, projectId],
    30000,
  )
  const latest = new Map<number, Job>()
  for (const job of reaps.data ?? []) {
    if (job.repo_id !== null && !latest.has(job.repo_id)) latest.set(job.repo_id, job)
  }
  return { latest, loaded: reaps.data !== undefined, failed: reaps.data === undefined && !!reaps.error }
}
