import { type FormEvent, useRef, useState } from 'react'

import { ApiError } from '../api/client'
import { endpoints } from '../api/endpoints'
import type { Project, ProjectMember } from '../api/types'
import { useWorkspace } from '../lib/session'
import { useAction } from '../lib/useAction'
import { usePlaneClock } from '../lib/usePlaneClock'
import { useResource } from '../lib/useResource'
import { Link } from './Link'
import { ConfirmButton, DateTime, FormError, Loading } from './ui'

// A GitHub username's shape, as the plane checks it (spec 076).
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/

export function ProjectMembers({ project }: { project: Project }) {
  const { workspaceId, me } = useWorkspace()
  const resource = useResource(
    () => endpoints.projectMembers(workspaceId, project.id),
    [workspaceId, project.id],
  )
  const action = useAction()
  const singleFlight = useRef(false)
  const [login, setLogin] = useState('')
  const now = usePlaneClock(undefined)
  const trimmed = login.trim()
  const loginValid = LOGIN.test(trimmed)

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!loginValid || singleFlight.current) return
    singleFlight.current = true
    try {
      // Any owner adds any waitlist-approved account by its exact login
      // (spec 076); a refusal keeps the typed name and the current list.
      const member = await action.run(async () => {
        try {
          return await endpoints.addProjectMember(workspaceId, project.id, trimmed)
        } catch (cause) {
          // The plane answers unknown, unapproved and ambiguous names alike.
          if (cause instanceof ApiError && cause.status === 404) {
            throw new Error(`No account approved for Autop has the GitHub username ${trimmed}.`)
          }
          throw cause
        }
      })
      if (!member) return
      resource.setData((current) => current && ({
        members: [...current.members.filter((item) => item.tenant_id !== member.tenant_id), member]
          .sort((a, b) => a.login.localeCompare(b.login)),
        candidates: current.candidates.map((candidate) =>
          candidate.tenant_id === member.tenant_id ? { ...candidate, member: true } : candidate),
      }))
      setLogin('')
    } finally {
      singleFlight.current = false
    }
  }

  async function remove(member: ProjectMember) {
    if (singleFlight.current) return
    singleFlight.current = true
    try {
      const removed = await action.run(async () => {
        await endpoints.removeProjectMember(workspaceId, project.id, member.tenant_id)
        return true
      })
      if (!removed) return
      resource.setData((current) => current && ({
        members: current.members.filter((item) => item.tenant_id !== member.tenant_id),
        candidates: current.candidates.map((candidate) =>
          candidate.tenant_id === member.tenant_id ? { ...candidate, member: false } : candidate),
      }))
    } finally {
      singleFlight.current = false
    }
  }

  return (
    <section className="project-members" aria-labelledby="project-members-heading">
      <h2 id="project-members-heading">Members</h2>
      {me.platform_admin && <p className="help"><Link to="/admin/waitlist">Open Waitlist</Link> to approve new accounts.</p>}
      {resource.loading && !resource.data ? <Loading /> : resource.data && (
        <>
          <form className="project-members__add" onSubmit={(event) => void add(event)} noValidate>
            <div className="field project-members__login">
              <label htmlFor="project-member-login">GitHub username</label>
              <input
                id="project-member-login"
                value={login}
                maxLength={64}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-describedby="project-member-login-help"
                aria-invalid={trimmed !== '' && !loginValid}
                onChange={(event) => setLogin(event.target.value)}
              />
              <p id="project-member-login-help" className="help">
                Enter the exact GitHub username of an account approved for Autop.
                Someone who renamed their GitHub account may need to sign in to Autop once first.
              </p>
            </div>
            <button type="submit" className="btn btn--primary" disabled={!loginValid || action.busy}>
              {action.busy ? 'Working…' : 'Add'}
            </button>
          </form>
          {resource.data.members.length === 0 ? (
            <p className="muted">No one else is a member of this project.</p>
          ) : (
            <ul className="project-members__list">
              {resource.data.members.map((member) => (
                <li key={member.tenant_id} className="project-members__row">
                  <div>
                    <strong>{member.login}</strong>
                    {member.name && <span className="muted"> {member.name}</span>}
                    <span className="project-members__granted muted">Granted <DateTime iso={member.granted_at} now={now} /></span>
                  </div>
                  <ConfirmButton
                    label={`Remove ${member.login}`}
                    confirmLabel="Remove"
                    description={`${member.login} will lose access to this project.`}
                    danger
                    disabled={action.busy}
                    onConfirm={() => remove(member)}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <FormError error={resource.error ?? action.error} />
    </section>
  )
}
