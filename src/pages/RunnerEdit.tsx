import { endpoints } from '../api/endpoints'
import type { RunnerCreate } from '../api/types'
import { RunnerForm } from '../components/RunnerForm'
import { ErrorPanel, Loading, PageHeader } from '../components/ui'
import { useAction } from '../lib/useAction'
import { navigate } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'

/** Edit a runner's policy after creation (D101). The plane applies it at
 * once: a removed repository or runtime stops taking new work, an added
 * repository is cloned onto the runner, and nothing needs re-enrolling. */
export default function RunnerEditPage({ id }: { id: string }) {
  const { workspaceId } = useWorkspace()
  const runner = useResource(() => endpoints.runner(workspaceId, id), [workspaceId, id])
  const action = useAction()

  async function submit(value: RunnerCreate) {
    const saved = await action.run(() => endpoints.updateRunner(workspaceId, id, value))
    if (saved) navigate(`/runners/${id}`)
  }

  if (runner.error) return <ErrorPanel error={runner.error} onRetry={runner.reload} />
  if (!runner.data) return <Loading />
  const r = runner.data
  if (r.status === 'revoked') {
    return (
      <div className="runner-task">
        <PageHeader title={`Edit ${r.name}`} back={{ to: `/runners/${id}`, label: r.name }} />
        <p className="muted">This runner is revoked; create a new one instead.</p>
      </div>
    )
  }
  const ready = r.capabilities.runtimes
  return (
    <div className="runner-task">
      <PageHeader
        title={`Edit ${r.name}`}
        subtitle="Changes apply at once. Work already running finishes; new repositories are cloned onto the runner."
        back={{ to: `/runners/${id}`, label: r.name }}
      />
      <RunnerForm
        initial={{
          name: r.name,
          repo_ids: r.policy.repo_ids ?? null,
          runtimes: r.policy.runtimes ?? null,
          max_concurrent_jobs: r.max_concurrent_jobs,
        }}
        submitLabel="Save changes"
        busyLabel="Saving…"
        busy={action.busy}
        error={action.error}
        runtimesNote={
          <p className="help">
            {ready.length ? `Ready on this runner: ${ready.join(', ')}. ` : ''}A runtime it has not reported ready
            starts working after the runner restarts with that CLI installed.
          </p>
        }
        onSubmit={submit}
      />
    </div>
  )
}
