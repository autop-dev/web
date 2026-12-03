import { useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { Project } from '../api/types'
import { pausedReasonText } from '../lib/format'
import { useAction } from '../lib/useAction'
import { useWorkspace } from '../lib/session'
import { ActionButton } from './ActionButton'
import { ConfirmButton, FormError } from './ui'

// Pausing is a settings decision, taken rarely, so it lives here rather than
// in the project's heading. Resuming is the way out of an exceptional state
// and is also offered in the heading while the project is paused.
export function ProjectStatusPanel({ project, onChange }: { project: Project; onChange: (updated: Project) => void }) {
  const { workspaceId } = useWorkspace()
  const action = useAction()
  const [notice, setNotice] = useState<string | null>(null)
  const resumeRef = useRef<HTMLButtonElement>(null)
  const waiting = project.paused_reason === 'control_repo_uncovered'

  async function setStatus(status: 'active' | 'paused') {
    const updated = await action.run(() =>
      endpoints.patchProject(workspaceId, project.id, {
        status,
        paused_reason: status === 'paused' ? 'paused from the console' : null,
      }),
    )
    if (updated) {
      onChange(updated)
      setNotice(status === 'paused' ? 'Project paused. No new work is dispatched.' : 'Project resumed.')
    }
  }

  return (
    <section className="panel panel--form" aria-labelledby="dispatch">
      <h2 id="dispatch">Dispatch</h2>
      {project.status === 'active' ? (
        <>
          <p>Autop sweeps this project's board and dispatches its work. Pausing stops new work; running jobs finish.</p>
          <ConfirmButton
            label="Pause project"
            confirmLabel="Pause project"
            description={`Pause ${project.name}; no new work will be dispatched.`}
            pendingLabel="Pausing project…"
            completionFocusRef={resumeRef}
            onConfirm={() => setStatus('paused')}
          />
        </>
      ) : (
        <>
          <p>
            Paused{project.paused_reason && <>: {pausedReasonText(project.paused_reason)}</>}. No new work is dispatched.
            {waiting && ' Autop resumes the project itself once every App can reach its control repository.'}
          </p>
          {!waiting && (
            <ActionButton ref={resumeRef} variant="primary" pending={action.busy} pendingLabel="Resuming…" onClick={() => void setStatus('active')}>
              Resume project
            </ActionButton>
          )}
        </>
      )}
      {notice && <p role="status" className="muted">{notice}</p>}
      <FormError error={action.error} />
    </section>
  )
}
