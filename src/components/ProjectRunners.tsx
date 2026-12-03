import { useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { Project, Runner, ServingRunner, Workspace } from '../api/types'
import { useSession, useWorkspace } from '../lib/session'
import { useAction } from '../lib/useAction'
import { useResource } from '../lib/useResource'
import { Link } from './Link'
import { NativeSelectField } from './NativeSelectField'
import { ProjectRunnerLimit } from './ProjectRunnerLimit'
import { Badge, ConfirmButton, FormError, Loading } from './ui'

type Candidate = { workspace: Workspace; runner: Runner }

const order = (a: ServingRunner, b: ServingRunner) =>
  Number(a.attached) - Number(b.attached) || a.name.localeCompare(b.name)

export function ProjectRunners({ project }: { project: Project }) {
  const { workspaceId, workspace, me } = useWorkspace()
  const { selectWorkspace } = useSession()
  const member = workspace.role === 'member'
  const ownedWorkspaces = me.workspaces.filter((item) => item.role === 'owner')
  const resource = useResource(
    () => endpoints.projectRunners(workspaceId, project.id),
    [workspaceId, project.id],
  )
  const owned = useResource(
    async () => member
      ? (await Promise.all(ownedWorkspaces.map(async (ownedWorkspace) =>
          (await endpoints.runners(ownedWorkspace.id)).map((runner) => ({ workspace: ownedWorkspace, runner })),
        ))).flat()
      : [] as Candidate[],
    [member, me.workspaces],
  )
  const action = useAction()
  const singleFlight = useRef(false)
  const [selected, setSelected] = useState('')
  const attached = new Set(resource.data?.filter((runner) => runner.attached).map((runner) => runner.runner_id))
  const ownRunners = (owned.data ?? []).filter(({ runner }) => !runner.attached)
  const candidates = ownRunners.filter(({ runner }) => !attached.has(runner.id))
  const selectedCandidate = candidates.find(({ workspace: candidateWorkspace, runner }) =>
    `${candidateWorkspace.id}:${runner.id}` === selected)

  async function attach() {
    if (!selectedCandidate || singleFlight.current) return
    singleFlight.current = true
    try {
      const created = await action.run(() => endpoints.attachProjectRunner(workspaceId, project.id, {
        workspace_id: selectedCandidate.workspace.id,
        runner_id: selectedCandidate.runner.id,
      }))
      if (!created) return
      resource.setData((current) => current && [
        ...current.filter((runner) => runner.runner_id !== created.runner_id),
        created,
      ].sort(order))
      setSelected('')
    } finally {
      singleFlight.current = false
    }
  }

  async function detach(runner: ServingRunner) {
    if (singleFlight.current) return
    singleFlight.current = true
    try {
      const removed = await action.run(async () => {
        await endpoints.detachProjectRunner(workspaceId, project.id, runner.runner_id)
        return true
      })
      if (removed) resource.setData((current) => current?.filter((item) => item.runner_id !== runner.runner_id))
    } finally {
      singleFlight.current = false
    }
  }

  function updateRunner(updated: ServingRunner) {
    resource.setData((current) => current?.map((runner) =>
      runner.runner_id === updated.runner_id ? updated : runner,
    ))
  }

  return (
    <section className="panel project-runners" aria-labelledby="project-runners-heading">
      <h2 id="project-runners-heading">Runners</h2>
      <p className="help">Machines currently able to serve this project.</p>
      {resource.loading && !resource.data ? <Loading /> : resource.data && (
        resource.data.length === 0 ? <p className="muted">No runners currently serve this project.</p> : (
          <ul className="plain project-runners__list">
            {resource.data.map((runner) => (
              <li key={runner.runner_id} className="project-runners__row">
                <div className="project-runners__details">
                  <div className="project-runners__name">
                    <strong>{runner.name}</strong>
                    <Badge value={runner.status} />
                    {runner.attached && <Badge value="attached" />}
                    {runner.mine && <Badge value="yours" />}
                  </div>
                  <span className="project-runners__owner muted">
                    {runner.owner.avatar_url && (
                      <img
                        className="project-runners__avatar"
                        src={runner.owner.avatar_url}
                        alt={`${runner.owner.login} avatar`}
                      />
                    )}
                    owned by {runner.owner.login}
                  </span>
                  <span className="muted">
                    {runner.runtimes.length ? runner.runtimes.join(', ') : 'no runtimes reported'}
                    {!!runner.tools?.length && <> · {runner.tools.join(', ')}</>}
                  </span>
                  {'project_max_jobs' in runner && (
                    <ProjectRunnerLimit
                      workspaceId={workspaceId}
                      projectId={project.id}
                      runner={runner}
                      canEdit={workspace.role === 'owner'}
                      onUpdated={updateRunner}
                    />
                  )}
                </div>
                {(runner.mine || (!member && runner.attached)) && (
                  <ConfirmButton
                    label={`Detach ${runner.name}`}
                    confirmLabel="Detach"
                    description={`${runner.name} will stop serving this project.`}
                    danger
                    disabled={action.busy}
                    onConfirm={() => detach(runner)}
                  />
                )}
              </li>
            ))}
          </ul>
        )
      )}
      {member && owned.data && ownRunners.length === 0 && (
        <p className="muted">
          You have no runners to attach.{' '}
          {ownedWorkspaces[0] ? (
            <Link to="/runners" onClick={() => selectWorkspace(ownedWorkspaces[0].id)}>Open your workspace&apos;s Runners</Link>
          ) : 'Enroll one in a workspace you own.'}
        </p>
      )}
      {member && owned.data && ownRunners.length > 0 && (
        <div className="project-runners__attach">
          <NativeSelectField
            id="project-runner-candidate"
            label="Attach a runner"
            value={selected}
            disabled={candidates.length === 0 || action.busy}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Select a runner</option>
            {candidates.map(({ workspace: candidateWorkspace, runner }) => (
              <option key={`${candidateWorkspace.id}:${runner.id}`} value={`${candidateWorkspace.id}:${runner.id}`}>
                {ownedWorkspaces.length > 1 ? `${candidateWorkspace.name} / ` : ''}{runner.name}
              </option>
            ))}
          </NativeSelectField>
          <button type="button" className="btn btn--primary" disabled={!selectedCandidate || action.busy} onClick={() => void attach()}>
            {action.busy ? 'Working…' : 'Attach'}
          </button>
        </div>
      )}
      {member && owned.data && ownRunners.length > 0 && candidates.length === 0 && (
        <p className="muted">All of your runners are already attached.</p>
      )}
      <FormError error={resource.error ?? owned.error ?? action.error} />
    </section>
  )
}
