import { endpoints } from '../api/endpoints'
import type { FlowRoute, Project, Repo } from '../api/types'
import { ErrorPanel, GitHubLink, Loading, Time } from '../components/ui'
import { useWorktreeCleanup } from '../lib/housekeeping'
import { orgBoardUrl, repoUrl } from '../lib/format'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import { LastSweep, SweepCadence, WorktreeCleanup } from './ProjectPlaneWork'

function routeSummary(flow: FlowRoute): string {
  if (!flow.route) return flow.reason ?? 'off'
  const full = flow.route.full as Record<string, unknown> | undefined
  if (full && typeof full === 'object') {
    const parts = [full.provider, full.model].filter((v) => typeof v === 'string' && v)
    if (parts.length) {
      const fallbacks = Array.isArray(flow.route.fallbacks)
        ? flow.route.fallbacks.flatMap((fallback) => {
            if (!fallback || typeof fallback !== 'object') return []
            const { provider, model } = fallback as Record<string, unknown>
            if (typeof provider !== 'string') return []
            return [`${provider}${typeof model === 'string' && model ? ` · ${model}` : ''}`]
          })
        : []
      return [parts.join(' · '), ...fallbacks].join(' → ')
    }
  }
  const runtime = flow.route.runtime ?? flow.route.provider
  return typeof runtime === 'string' ? runtime : 'configured'
}

export function ProjectFacts({ project, repos }: { project: Project; repos: Repo[] }) {
  const { workspaceId, canManage } = useWorkspace()
  const routing = useResource(() => endpoints.routing(workspaceId, project.id), [workspaceId, project.id])
  const cleanup = useWorktreeCleanup(project.id)
  const byId = new Map(repos.map((repo) => [repo.id, repo]))
  const name = (rid: number) => byId.get(rid)?.full_name ?? `repository ${rid}`

  return (
    <div className="grid-2">
      <section className="panel" aria-labelledby="summary">
        <h2 id="summary">Summary</h2>
        <dl className="facts">
          <dt>Board</dt>
          <dd>
            <GitHubLink href={orgBoardUrl(project.org.login, project.board.number)}>
              {project.org.login} board #{project.board.number}
            </GitHubLink>
          </dd>
          <dt>Control repository</dt>
          <dd>
            <GitHubLink href={repoUrl(name(project.control_repo_id))}>{name(project.control_repo_id)}</GitHubLink>
          </dd>
          <dt>Repositories</dt>
          <dd>
            <ul className="plain">
              {project.repo_ids.map((rid) => (
                <li key={rid}>
                  <GitHubLink href={repoUrl(name(rid))}>{name(rid)}</GitHubLink>
                  {byId.get(rid) && !byId.get(rid)?.covered && (
                    <span className="muted"> — lost App coverage</span>
                  )}
                  <WorktreeCleanup job={cleanup.latest.get(rid)} loaded={cleanup.loaded} failed={cleanup.failed} />
                </li>
              ))}
            </ul>
          </dd>
          <dt>Last sweep</dt>
          <dd>
            <LastSweep projectId={project.id} />
          </dd>
          {project.scheduler && (
            <>
              <dt>Automatic sweeps</dt>
              <dd>
                <SweepCadence project={project} canManage={canManage} />
              </dd>
            </>
          )}
          <dt>Created</dt>
          <dd>
            <Time iso={project.created_at} />
          </dd>
          <dt>Updated</dt>
          <dd>
            <Time iso={project.updated_at} />
          </dd>
        </dl>
      </section>

      <section className="panel" aria-labelledby="routing">
        <h2 id="routing">Flows</h2>
        {routing.error ? (
          <ErrorPanel error={routing.error} onRetry={routing.reload} />
        ) : !routing.data ? (
          <Loading />
        ) : (
          <dl className="facts">
            {Object.entries(routing.data.flows).map(([flow, route]) => (
              <div key={flow} className="facts__row">
                <dt>{flow.replace(/_/g, ' ')}</dt>
                <dd className={route.route ? '' : 'muted'}>{routeSummary(route)}</dd>
              </div>
            ))}
          </dl>
        )}
        {routing.data && routing.data.open_circuits.length > 0 && (
          <p className="panel panel--notice">
            {routing.data.open_circuits.length} provider circuit(s) open: fallbacks are in use.
          </p>
        )}
      </section>
    </div>
  )
}
