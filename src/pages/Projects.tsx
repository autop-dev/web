import { endpoints } from '../api/endpoints'
import type { Project } from '../api/types'
import { CollectionPage } from '../components/CollectionPage'
import { Link } from '../components/Link'
import { Badge } from '../components/ui'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import '../styles/project-list.css'

// Active projects first, then paused, each group by name: the list is for
// reaching today's work, and a paused project is the exception to notice.
function byActivity(a: Project, b: Project): number {
  if (a.status !== b.status) return a.status === 'active' ? -1 : 1
  return a.name.localeCompare(b.name)
}

export default function ProjectsPage() {
  const { workspaceId, canManage } = useWorkspace()
  const projects = useResource(() => endpoints.projects(workspaceId), [workspaceId])
  const sorted = [...(projects.data ?? [])].sort(byActivity)
  return (
    <CollectionPage
      title="Projects"
      subtitle="Each project is a board, a control repository and the repositories Autop works on."
      actions={canManage ? <Link className="btn btn--primary" to="/projects/new">New project</Link> : undefined}
      sourceName="Projects"
      dataPresent={projects.data !== undefined}
      loading={projects.loading}
      error={projects.error}
      allowStale
      empty={projects.data?.length === 0}
      emptyTitle="No projects yet"
      emptyDescription={canManage ? (
        <p>
          <Link to="/projects/new">Create a project</Link> on a linked organisation, or{' '}
          <Link to="/orgs">connect an organisation</Link> first.
        </p>
      ) : <p>This workspace has no projects yet.</p>}
      onRetry={projects.reload}
    >
      <ul className="project-list" aria-label="Projects">
        {sorted.map((project) => (
          <li key={project.id}>
            <Link className="project-list__link" to={`/projects/${encodeURIComponent(project.id)}`}>
              <span className="project-list__head">
                <span className="project-list__name">{project.name}</span>
                <Badge value={project.status} />
              </span>
              <span className="project-list__meta">
                <span className="project-list__org">{project.org.login}</span>
                <span>
                  {project.repo_ids.length} repositor{project.repo_ids.length === 1 ? 'y' : 'ies'}
                </span>
                {project.status === 'paused' && (
                  <span>paused: {project.paused_reason?.replace(/_/g, ' ') ?? 'no reason given'}</span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </CollectionPage>
  )
}
