import type { Project, Runner } from '../api/types'
import { endpoints } from '../api/endpoints'
import { ActionButton } from '../components/ActionButton'
import { CollectionPage } from '../components/CollectionPage'
import { NAV_ICONS } from '../components/NavIcons'
import { Link } from '../components/Link'
import { Badge } from '../components/ui'
import { configuredProjects } from '../lib/runnerProjects'
import { useWorkspace } from '../lib/session'
import { type Resource, useResource } from '../lib/useResource'
import '../styles/runners.css'

function ProjectSummary({ runner, projects }: { runner: Runner; projects: Resource<Project[]> }) {
  let value
  if (projects.error) {
    value = (
      <span className="runner-projects__state">
        Projects unavailable.{' '}
        <ActionButton size="small" className="btn--ghost" onClick={projects.reload}>
          Try again
        </ActionButton>
      </span>
    )
  } else if (!projects.data) {
    value = <span className="muted">Loading projects…</span>
  } else {
    const matches = configuredProjects(runner, projects.data)
    // One line, the names separated: the list is read, not navigated.
    value = matches.length ? (
      <ul className="plain runner-projects__names" aria-label="Configured projects">
        {matches.map((project) => <li key={project.id}>{project.name}</li>)}
      </ul>
    ) : <span className="muted">No configured projects</span>
  }
  return (
    <div className="runner-projects">
      <span className="runner-projects__label">Configured projects</span>
      {value}
    </div>
  )
}

// A runner row answers "is it up, and what may it work on" in two lines; the
// capabilities, load and controls wait on the runner's own page.
function RunnerRow({ runner, projects }: { runner: Runner; projects: Resource<Project[]> }) {
  return (
    <li className="card runner-row">
      <div className="card__head runner__head">
        <span className="entity-icon" aria-hidden="true"><NAV_ICONS.runners /></span>
        <h2 className="card__title"><Link to={`/runners/${runner.id}`}>{runner.name}</Link></h2>
        <Badge value={runner.status} />
        {runner.attached && (
          <span className="runner__attached">
            <Badge value="attached" label={`attached · owned by ${runner.attached.owner_login}`} />
          </span>
        )}
      </div>
      {!runner.attached && runner.drain_requested && <p className="runner-row__drain">Drain requested</p>}
      {!runner.attached && <ProjectSummary runner={runner} projects={projects} />}
    </li>
  )
}

function RunnerList({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const runners = useResource(() => endpoints.runners(workspaceId), [workspaceId], 15000)
  const projects = useResource(() => endpoints.projects(workspaceId), [workspaceId], 15000)
  const active = (runners.data ?? []).filter((runner) => runner.status !== 'revoked')
  const revoked = (runners.data ?? []).filter((runner) => runner.status === 'revoked')
  const empty = Boolean(runners.data && active.length === 0 && revoked.length === 0)

  return (
    <CollectionPage
      title="Runners"
      subtitle="Connected machines and the projects they are configured to work on."
      actions={canManage ? <Link className="btn btn--primary" to="/runners/new">New runner</Link> : undefined}
      sourceName="Runners"
      dataPresent={runners.data !== undefined}
      loading={runners.loading}
      error={runners.error}
      empty={empty}
      emptyTitle="No runners yet"
      emptyDescription={canManage ? (
        <p>Jobs run on a machine you connect. <Link to="/runners/new">Create a runner</Link> and enroll it with the one-time token.</p>
      ) : <p>No runners are connected to this shared workspace.</p>}
      onRetry={runners.reload}
    >
      {!empty && (
        <>
          <ul className="cards runner-list" aria-label="Runners">
            {active.map((runner) => <RunnerRow key={runner.id} runner={runner} projects={projects} />)}
          </ul>
          {revoked.length > 0 && (
            <details className="panel runner-revoked">
              <summary>{revoked.length} revoked runner{revoked.length === 1 ? '' : 's'}</summary>
              <ul className="plain runner-revoked__list">
                {revoked.map((runner) => <RunnerRow key={runner.id} runner={runner} projects={projects} />)}
              </ul>
            </details>
          )}
        </>
      )}
    </CollectionPage>
  )
}

export default function RunnersPage() {
  const { workspaceId, canManage } = useWorkspace()
  return <RunnerList key={workspaceId} workspaceId={workspaceId} canManage={canManage} />
}
