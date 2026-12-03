import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { Project } from '../api/types'
import { parsePositiveInteger, POSITIVE_INTEGER_ERROR } from '../lib/positiveInteger'
import { navigate } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useAction } from '../lib/useAction'
import { useResource } from '../lib/useResource'
import { RepositoryLoadError } from '../pages/ProjectDetail'
import { ActionButton } from './ActionButton'
import { NativeDialog } from './NativeDialog'
import { FormError, Loading } from './ui'

export function ImplementDialog({
  project,
  open,
  onClose,
  restoreFocusRef,
}: {
  project: Project
  open: boolean
  onClose: () => void
  restoreFocusRef: RefObject<HTMLElement | null>
}) {
  const { workspaceId } = useWorkspace()
  const repos = useResource(
    () => endpoints.orgRepos(workspaceId, project.org.id),
    [workspaceId, project.org.id],
  )
  const choices = (repos.data ?? []).filter((repo) => project.repo_ids.includes(repo.id))
  const [selectedRepoId, setSelectedRepoId] = useState<number | null>(null)
  const repoId = selectedRepoId ?? choices[0]?.id ?? null
  const repositoryAvailable = choices.some((repo) => repo.id === repoId)
  const [issue, setIssue] = useState('')
  const [issueTouched, setIssueTouched] = useState(false)
  const action = useAction()
  const submittingRef = useRef(false)
  const repositoryRef = useRef<HTMLSelectElement>(null)
  const issueNumber = parsePositiveInteger(issue)
  const issueInvalid = issueTouched && issueNumber === null
  const valid = repositoryAvailable && issueNumber !== null
  useEffect(() => {
    if (!repos.data) return
    const frame = window.requestAnimationFrame(() => repositoryRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [repos.data])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setIssueTouched(true)
    if (!valid || repoId === null || issueNumber === null || submittingRef.current || project.status !== 'active') return
    submittingRef.current = true
    try {
      const job = await action.run(() =>
        endpoints.createJob(workspaceId, project.id, { kind: 'implement', repo_id: repoId, issue: issueNumber }),
      )
      if (job) navigate(`/jobs/${job.id}`)
    } finally {
      submittingRef.current = false
    }
  }

  const form = (
    <form
      key={repos.data ? 'repositories-loaded' : 'repositories-unavailable'}
      id="implement-form"
      className="inline-form inline-form--dialog"
      onSubmit={submit}
      aria-label="Implement an issue"
    >
      <div className="field">
        <label htmlFor="impl-repo">Repository</label>
        <select
          ref={repositoryRef}
          id="impl-repo"
          value={repoId ?? ''}
          disabled={choices.length === 0}
          aria-describedby={!repositoryAvailable ? 'impl-repo-unavailable' : undefined}
          onChange={(event) => setSelectedRepoId(event.target.value ? Number(event.target.value) : null)}
        >
          {!repositoryAvailable && (
            <option value={repoId ?? ''} disabled>
              {repoId === null ? 'Choose a repository' : `Repository ${repoId} (unavailable)`}
            </option>
          )}
          {choices.map((repo) => (
            <option key={repo.id} value={repo.id}>
              {repo.full_name}
            </option>
          ))}
        </select>
        {!repositoryAvailable && (
          <p id="impl-repo-unavailable" role="status">
            {repoId !== null && 'The selected repository is unavailable. '}
            {choices.length ? 'Choose an available repository to continue.' : 'No repositories are available.'}
          </p>
        )}
      </div>
      <div className="field field--narrow">
        <label htmlFor="impl-issue">Issue number</label>
        <input
          id="impl-issue"
          inputMode="numeric"
          value={issue}
          aria-invalid={issueInvalid}
          aria-describedby={issueInvalid ? 'impl-issue-error' : undefined}
          onBlur={() => setIssueTouched(true)}
          onChange={(event) => {
            setIssue(event.target.value)
            setIssueTouched(true)
          }}
        />
        {issueInvalid && (
          <p id="impl-issue-error" className="form-error">
            {POSITIVE_INTEGER_ERROR}
          </p>
        )}
      </div>
      <FormError error={action.error} />
    </form>
  )

  return (
    <NativeDialog
      open={open}
      title="Implement an issue"
      description="Queue an implement job for one issue now, without waiting for the board sweep."
      pending={action.busy}
      initialFocusRef={repositoryRef}
      restoreFocusRef={restoreFocusRef}
      onDismiss={onClose}
      body={(
        <>
          {repos.error && <RepositoryLoadError error={repos.error} onRetry={repos.reload} />}
          {repos.data === undefined && !repos.error
            ? <Loading label="Loading repositories…" />
            : form}
        </>
      )}
    >
      <ActionButton onClick={onClose} disabled={action.busy}>
        Cancel
      </ActionButton>
      <ActionButton
        htmlType="submit"
        form="implement-form"
        variant="primary"
        disabled={!valid || action.busy || project.status !== 'active'}
        pending={action.busy}
      >
        Implement
      </ActionButton>
    </NativeDialog>
  )
}
