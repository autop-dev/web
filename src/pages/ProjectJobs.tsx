import { endpoints } from '../api/endpoints'
import type { Project } from '../api/types'
import { Link } from '../components/Link'
import { ErrorPanel, Loading } from '../components/ui'
import { HOUSEKEEPING, withoutHousekeeping } from '../lib/housekeeping'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import { JobTable } from './Jobs'

/** Project execution history polls only while its tab is open. */
export function ProjectJobs({ project }: { project: Project }) {
  const { workspaceId } = useWorkspace()
  const jobs = useResource(
    () => endpoints.jobs(workspaceId, { project_id: project.id, exclude_kind: HOUSEKEEPING, limit: 10 }).then(withoutHousekeeping),
    [workspaceId, project.id],
    10000,
  )
  return (
    <section className="panel" aria-labelledby="recent-jobs">
      <div className="panel__header">
        <h2 id="recent-jobs">Recent jobs</h2>
        <Link to={`/jobs?project=${encodeURIComponent(project.id)}`}>All jobs</Link>
      </div>
      <p className="muted">The latest 10 jobs for this project. Open All jobs to filter its full history.</p>
      {jobs.error ? <ErrorPanel error={jobs.error} onRetry={jobs.reload} /> : !jobs.data ? <Loading /> :
        jobs.data.length === 0 ? <p className="muted">No jobs yet.</p> : <JobTable jobs={jobs.data} projects={[project]} />}
    </section>
  )
}
