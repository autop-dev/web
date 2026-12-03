import { useEffect, useRef, useState } from 'react'

import { describeError } from '../api/client'
import { endpoints } from '../api/endpoints'
import type { Org, Project, Repo } from '../api/types'
import { useProject } from '../lib/project'
import { GitHubLink } from '../components/ui'
import { APP_KEYS, APP_LABELS } from '../config'
import { installationSettingsUrl } from '../lib/format'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import { ProjectJobs } from './ProjectJobs'
import { PullsPanel } from './ProjectPulls'
import { QueuePanel } from './ProjectQueue'
import '../styles/projects.css'
import '../styles/authoring.css'

type CoverageProps = { project: Project; repos: Repo[]; org: Org | undefined; canManage: boolean; onRefresh: () => void }

/** Spec 032: a project accepted before every App covers its control
 * repository waits, paused, until they do; the plane resumes it. */
function ControlCoveragePanel({ project, repos, org, canManage, onRefresh }: CoverageProps) {
  const control = repos.find((r) => r.id === project.control_repo_id)
  const repoName = control?.full_name ?? `repository ${project.control_repo_id}`
  return (
    <section className="panel panel--notice coverage-panel" aria-labelledby="control-coverage">
      <h2 id="control-coverage">Waiting for App access to {repoName}</h2>
      <p>Autop starts the project by itself once every App can reach its control repository.</p>
      <ul className="plain coverage-rows">
        {APP_KEYS.map((app) => {
          const inst = org?.installations[app]
          return (
            <li key={app} className="coverage-row">
              <span>{APP_LABELS[app]}</span>
              {control?.coverage[app] ? (
                <span>✓ has access</span>
              ) : inst && canManage ? (
                <GitHubLink
                  href={installationSettingsUrl(project.org.login, inst.installation_id)}
                  aria-label={`Add ${repoName} to ${APP_LABELS[app]}`}
                >
                  add it on GitHub
                </GitHubLink>
              ) : (
                <span className="muted">no access</span>
              )}
            </li>
          )
        })}
      </ul>
      <button type="button" className="btn btn--small" onClick={onRefresh}>
        Refresh
      </button>
    </section>
  )
}

export function RepositoryLoadError({
  error,
  onRetry,
  stale = false,
}: {
  error: unknown
  onRetry: () => void
  stale?: boolean
}) {
  return (
    <div className="panel panel--error" role="alert">
      <p>
        <strong>{stale ? 'Repository choices are stale.' : 'Repositories could not be loaded.'}</strong>{' '}
        {describeError(error)}
      </p>
      <button type="button" className="btn" onClick={onRetry}>
        Retry repositories
      </button>
    </div>
  )
}

export default function ProjectDetailPage({ id, section }: { id: string; section: 'jobs' | 'pulls' }) {
  const { workspaceId, canManage } = useWorkspace()
  const project = useProject()
  const orgId = project.data?.org.id
  const reposKey = orgId ? `${workspaceId}:${orgId}` : undefined
  const [loadedReposKey, setLoadedReposKey] = useState<string | undefined>(undefined)
  const currentReposKey = useRef(reposKey)
  useEffect(() => {
    currentReposKey.current = reposKey
  }, [reposKey])
  const repos = useResource(
    async () => {
      if (!orgId || !reposKey) return [] as Repo[]
      const value = await endpoints.orgRepos(workspaceId, orgId)
      if (currentReposKey.current === reposKey) setLoadedReposKey(reposKey)
      return value
    },
    [workspaceId, orgId],
  )
  const waiting = project.data?.paused_reason === 'control_repo_uncovered'
  const orgs = useResource(
    () => (waiting && canManage ? endpoints.orgs(workspaceId) : Promise.resolve([] as Org[])),
    [workspaceId, waiting, canManage],
  )
  if (!project.data) return null
  const p = project.data
  const repositoryData = loadedReposKey === reposKey ? repos.data : undefined

  return (
    <>
      {Boolean(repos.error) && (
        <RepositoryLoadError error={repos.error} onRetry={repos.reload} stale={Boolean(repositoryData)} />
      )}
      {/* The way out of a coverage pause is shown wherever the project opens. */}
      {p.status === 'paused' && waiting && repositoryData && (
        <ControlCoveragePanel
          project={p}
          repos={repositoryData}
          org={orgs.data?.find((o) => o.id === p.org.id)}
          canManage={canManage}
          onRefresh={() => {
            project.reload()
            repos.reload()
            orgs.reload()
          }}
        />
      )}

      {section === 'pulls' && <PullsPanel projectId={id} />}
      {section === 'jobs' && <>
        <QueuePanel projectId={id} />
        <ProjectJobs project={p} />
      </>}
    </>
  )
}
