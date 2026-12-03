import { type FormEvent, type ReactNode, useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { Repo, RunnerCreate } from '../api/types'
import { RUNTIMES } from '../config'
import { projectRepos } from '../lib/projectRepos'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import { ActionButton } from './ActionButton'
import { ResourceState } from './ResourceState'
import { FormError } from './ui'

const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value]
}

/** The runner's settings, shared by create and edit (D101): an empty
 * selection is sent as null, which the plane reads as "all". */
export function RunnerForm({
  initial,
  submitLabel,
  busyLabel,
  busy,
  error,
  runtimesNote,
  onSubmit,
  onRepos,
}: {
  initial: RunnerCreate
  submitLabel: string
  busyLabel: string
  busy: boolean
  error: unknown
  runtimesNote?: ReactNode
  onSubmit: (value: RunnerCreate) => void | Promise<void>
  onRepos?: (repos: Repo[]) => void
}) {
  const { workspaceId } = useWorkspace()
  const projects = useResource(async () => {
    const list = await endpoints.projects(workspaceId)
    if (onRepos) onRepos(await projectRepos(workspaceId, list))
    return list
  }, [workspaceId])
  const [name, setName] = useState(initial.name)
  const [runtimes, setRuntimes] = useState<string[]>(initial.runtimes ?? [])
  const [repoIds, setRepoIds] = useState<number[]>(initial.repo_ids ?? [])
  const [concurrency, setConcurrency] = useState(initial.max_concurrent_jobs)
  const submitting = useRef(false)
  const nameValid = NAME.test(name)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current || busy || !nameValid || !projects.data || projects.error) return
    submitting.current = true
    // Drop stale repository IDs, but preserve existing partial project access
    // until its checkbox is changed. Saving a name must not expand access.
    const offered = new Set(projects.data.flatMap((p) => [...p.repo_ids, p.control_repo_id]))
    const kept = repoIds.filter((id) => offered.has(id))
    try {
      await onSubmit({
        name,
        repo_ids: kept.length ? kept : null,
        runtimes: runtimes.length ? runtimes : null,
        max_concurrent_jobs: concurrency,
      })
    } finally {
      submitting.current = false
    }
  }

  return (
    <form className="form runner-task-form" onSubmit={(event) => void submit(event)} noValidate aria-busy={busy || undefined}>
      <fieldset className="panel" disabled={busy}>
        <legend>Runner</legend>
        <div className="field">
          <label htmlFor="runner-name">Name</label>
          <input
            id="runner-name"
            value={name}
            maxLength={63}
            aria-describedby="runner-name-help"
            aria-invalid={name !== '' && !nameValid}
            onChange={(e) => setName(e.target.value.toLowerCase())}
          />
          <p id="runner-name-help" className="help">
            Lowercase letters, digits and dashes, e.g. <code>macmini-1</code>.
          </p>
        </div>
        <div className="field field--narrow">
          <label htmlFor="runner-concurrency">Jobs at once</label>
          <input
            id="runner-concurrency"
            type="number"
            min={1}
            max={16}
            value={concurrency}
            onChange={(e) => setConcurrency(Math.min(16, Math.max(1, Number(e.target.value) || 1)))}
          />
        </div>
      </fieldset>

      <fieldset className="panel" disabled={busy}>
        <legend>Allowed runtimes</legend>
        <p className="muted">Leave all unchecked to allow any runtime the runner reports ready.</p>
        {runtimesNote}
        <div className="choices choices--row">
          {RUNTIMES.map((rt) => (
            <label key={rt} className="choice">
              <input
                type="checkbox"
                checked={runtimes.includes(rt)}
                onChange={() => setRuntimes((list) => toggle(list, rt))}
              />
              <span>{rt}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="panel" disabled={busy}>
        <legend>Allowed projects</legend>
        <p className="muted">Leave all unchecked to allow every project. Selecting a project includes its repositories and control repository.</p>
        <ResourceState
          sourceName="Projects"
          dataPresent={!!projects.data}
          loading={projects.loading}
          error={projects.error}
          onRetry={projects.reload}
          empty={projects.data?.length === 0}
          emptyTitle="No projects yet"
          emptyDescription={<p className="muted">Leave this unrestricted until you create a project.</p>}
        >
          {projects.data && projects.data.length > 0 && (
          <div className="choices">
            {projects.data.map((project) => {
              const ids = [...new Set([...project.repo_ids, project.control_repo_id])]
              const checked = ids.every((id) => repoIds.includes(id))
              const partial = !checked && ids.some((id) => repoIds.includes(id))
              return (
                <label key={project.id} className="choice">
                  <input
                    type="checkbox"
                    checked={checked}
                    ref={(input) => { if (input) input.indeterminate = partial }}
                    onChange={(event) => {
                      const selected = event.target.checked
                      setRepoIds((current) => selected
                        ? [...new Set([...current, ...ids])]
                        : current.filter((id) => !ids.includes(id)))
                    }}
                  />
                  <span>{project.name}{partial && <small> (some repositories allowed)</small>}</span>
                </label>
              )
            })}
          </div>
          )}
        </ResourceState>
      </fieldset>

      <FormError error={error} />
      <div className="form__actions">
        <ActionButton
          htmlType="submit"
          variant="primary"
          size="large"
          pending={busy}
          pendingLabel={busyLabel}
          disabled={!nameValid || !projects.data || !!projects.error}
        >
          {submitLabel}
        </ActionButton>
      </div>
    </form>
  )
}
