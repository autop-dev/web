import { useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { Project } from '../api/types'
import { navigateUnblocked } from '../lib/router'
import { useAction } from '../lib/useAction'
import { useWorkspace } from '../lib/session'
import { FormError } from './ui'

export function ProjectDanger({ project }: { project: Project }) {
  const { workspaceId } = useWorkspace()
  const [confirm, setConfirm] = useState('')
  const deleting = useRef(false)
  const action = useAction()

  async function remove() {
    if (deleting.current || confirm !== project.slug) return
    deleting.current = true
    try {
      const done = await action.run(async () => {
        await endpoints.deleteProject(workspaceId, project.id)
        return true
      })
      // Deleted settings no longer have a draft to preserve.
      if (done) navigateUnblocked('/orgs')
    } finally {
      deleting.current = false
    }
  }

  return (
    <section className="project-danger" aria-labelledby="danger-zone">
      <h2 id="danger-zone">Danger zone</h2>
      <div className="panel panel--danger" aria-labelledby="delete-project">
        <h3 id="delete-project">Delete project</h3>
        <p>
          Deletes the project, its jobs and history from Autop. Nothing on GitHub changes. Type{' '}
          <code>{project.slug}</code> to confirm.
        </p>
        <div className="inline-form">
          <div className="field">
            <label htmlFor="confirm-delete">Project short name</label>
            <input id="confirm-delete" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          </div>
          <button
            type="button"
            className="btn btn--danger"
            disabled={confirm !== project.slug || action.busy}
            aria-busy={action.busy}
            onClick={() => void remove()}
          >
            {action.busy ? 'Deleting project…' : 'Delete project'}
          </button>
        </div>
        <FormError error={action.error} />
      </div>
    </section>
  )
}
