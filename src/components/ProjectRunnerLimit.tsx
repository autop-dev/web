import { useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { ServingRunner } from '../api/types'
import { useAction } from '../lib/useAction'
import { FormError } from './ui'

export function ProjectRunnerLimit({
  workspaceId,
  projectId,
  runner,
  canEdit,
  onUpdated,
}: {
  workspaceId: string
  projectId: string
  runner: ServingRunner
  canEdit: boolean
  onUpdated: (runner: ServingRunner) => void
}) {
  const action = useAction()
  const singleFlight = useRef(false)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const limit = runner.project_max_jobs ?? null
  const cap = runner.runner_max_jobs
  const parsed = Number(value)
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= 16

  function openEditor() {
    action.clear()
    setValue(limit === null ? '' : String(limit))
    setEditing(true)
  }

  function closeEditor() {
    action.clear()
    setEditing(false)
  }

  async function update(maxJobs: number | null) {
    if (singleFlight.current) return
    singleFlight.current = true
    try {
      const updated = await action.run(() =>
        endpoints.setProjectRunnerLimit(workspaceId, projectId, runner.runner_id, maxJobs),
      )
      if (!updated) return
      onUpdated(updated)
      setEditing(false)
    } finally {
      singleFlight.current = false
    }
  }

  return (
    <div className="project-runner-limit">
      <span className="muted">
        {limit === null
          ? `No project limit · runner cap ${cap}`
          : `Up to ${limit} ${limit === 1 ? 'job' : 'jobs'} at a time for this project · runner cap ${cap}`}
        {limit !== null && cap !== undefined && limit >= cap && ` · runner cap ${cap} applies`}
      </span>
      {canEdit && !editing && (
        <button type="button" className="btn btn--small" onClick={openEditor}>Edit limit</button>
      )}
      {canEdit && editing && (
        <div className="project-runner-limit__editor">
          <label>
            Project job limit
            <input
              type="number"
              min={1}
              max={16}
              step={1}
              value={value}
              disabled={action.busy}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
          <div className="project-runner-limit__actions">
            <button
              type="button"
              className="btn btn--primary"
              disabled={!valid || action.busy}
              onClick={() => void update(parsed)}
            >
              {action.busy ? 'Saving…' : 'Save'}
            </button>
            {limit !== null && (
              <button type="button" className="btn" disabled={action.busy} onClick={() => void update(null)}>
                Remove limit
              </button>
            )}
            <button type="button" className="btn" disabled={action.busy} onClick={closeEditor}>
              Cancel
            </button>
          </div>
          <FormError error={action.error} />
        </div>
      )}
    </div>
  )
}
