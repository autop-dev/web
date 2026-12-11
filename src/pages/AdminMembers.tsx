import { useRef, useState } from 'react'

import { ApiError } from '../api/client'
import { endpoints } from '../api/endpoints'
import type { ApprovedMember, PendingMember } from '../api/types'
import { ActionButton } from '../components/ActionButton'
import { ConfirmButton, DateTime, ErrorPanel, Loading, PageHeader } from '../components/ui'
import { navigate, useLocation } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useAction } from '../lib/useAction'
import { usePlaneClock } from '../lib/usePlaneClock'
import { useResource } from '../lib/useResource'
import '../styles/admin.css'

export default function AdminMembersPage() {
  const { me } = useWorkspace()
  const location = useLocation()
  const tab = location.search.get('tab') === 'approved' ? 'approved' : 'pending'
  const membersRequest = useRef(0)
  const approvedThroughRequest = useRef(new Map<number, number>())
  const levelsThroughRequest = useRef(new Map<string, { request: number; level: ApprovedMember['access_level'] }>())
  const members = useResource(async () => {
    const request = ++membersRequest.current
    const result = await endpoints.adminMembers()
    return { ...result, pending: result.pending.filter((item) =>
      (approvedThroughRequest.current.get(item.github_user_id) ?? 0) < request),
    approved: result.approved.map((item) => {
      const changed = levelsThroughRequest.current.get(item.tenant_id)
      return changed && request <= changed.request ? { ...item, access_level: changed.level } : item
    }) }
  }, [])
  const action = useAction()
  const [status, setStatus] = useState('')
  const statusRef = useRef<HTMLParagraphElement>(null)
  const now = usePlaneClock(undefined)
  const selectTab = (next: 'pending' | 'approved') =>
    navigate(next === 'pending' ? '/admin/members' : '/admin/members?tab=approved')

  async function approve(entry: PendingMember) {
    const result = await action.run(async () => {
      try {
        const approved = await endpoints.approveMember(entry.github_user_id)
        return { approved: true, login: approved.login }
      } catch (error) {
        if (error instanceof ApiError && error.kind === 'not_found') {
          // Both a missing entry and loss of administrator access answer 404.
          await endpoints.adminMembers()
          return { approved: false, login: entry.login }
        }
        throw error
      }
    })
    if (!result) return
    approvedThroughRequest.current.set(entry.github_user_id, membersRequest.current)
    members.setData((current) => current && ({ ...current,
      pending: current.pending.filter((item) => item.github_user_id !== entry.github_user_id) }))
    setStatus(result.approved
      ? `${result.login} now has Member access.`
      : `${result.login} is no longer waiting. They may have signed in or been approved already.`)
  }

  async function changeLevel(member: ApprovedMember) {
    const next = member.access_level === 'member' ? 'admin' : 'member'
    const result = await action.run(() => endpoints.setMemberLevel(member.tenant_id, next))
    if (!result) return
    // Reconcile reads already in flight; later refreshes remain authoritative.
    levelsThroughRequest.current.set(member.tenant_id, { request: membersRequest.current, level: result.access_level })
    members.setData((current) => current && ({ ...current,
      approved: current.approved.map((item) => item.tenant_id === member.tenant_id
        ? { ...item, access_level: result.access_level } : item),
    }))
    setStatus(`${member.login} now has ${next === 'admin' ? 'Admin' : 'Member'} access.`)
  }

  async function revoke(member: ApprovedMember) {
    const result = await action.run(() => endpoints.revokeMember(member.tenant_id))
    if (!result) return
    approvedThroughRequest.current.delete(member.github_user_id)
    members.setData((current) => current && ({ ...current,
      approved: current.approved.filter((item) => item.tenant_id !== member.tenant_id) }))
    members.reload()
    setStatus(`${member.login} lost access and was removed from other owners' projects.`)
    selectTab('pending')
  }

  const pending = members.data?.pending ?? []
  const approved = members.data?.approved ?? []
  return <>
    <PageHeader title="Members" subtitle="Approve accounts and manage access levels."
      actions={members.data ? <ActionButton pending={members.loading} pendingLabel="Refreshing…" onClick={members.reload}>Refresh</ActionButton> : undefined} />
    <div className="members-tabs" role="tablist" aria-label="Member status">
      {(['pending', 'approved'] as const).map((value) => <button key={value} id={`members-${value}-tab`}
        type="button" role="tab" className="btn" aria-selected={tab === value}
        aria-controls={`members-${value}-panel`} onClick={() => selectTab(value)}>
        {value === 'pending' ? 'Pending' : 'Approved'}
      </button>)}
    </div>
    {status && <p ref={statusRef} className="panel panel--notice" role="status" tabIndex={-1}>{status}</p>}
    {members.error && <ErrorPanel error={members.error} onRetry={members.reload} />}
    {action.error && <ErrorPanel error={action.error} />}
    {!members.data && members.loading ? <Loading label="Loading members…" /> : null}
    <section id={`members-${tab}-panel`} role="tabpanel" aria-labelledby={`members-${tab}-tab`}>
      {members.data && tab === 'pending' && pending.length === 0 && <p className="panel muted">No one is waiting for access.</p>}
      {members.data && tab === 'approved' && approved.length === 0 && <p className="panel muted">No approved accounts yet.</p>}
      {tab === 'pending' && pending.length > 0 && <div className="table-wrap members-table-wrap">
        <table className="table table--stack members-table">
          <caption className="visually-hidden">Accounts waiting for access, oldest first</caption>
          <thead><tr><th>Login</th><th>Name</th><th>Attempts</th><th>First seen</th><th>Last seen</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>{pending.map((entry) => <tr key={entry.github_user_id}>
            <th scope="row" data-label="Login">{entry.login}{entry.previously_approved && <span className="muted"> previously approved</span>}</th>
            <td data-label="Name">{entry.name ?? <span className="muted">Not provided</span>}</td>
            <td data-label="Attempts">{entry.attempts}</td>
            <td data-label="First seen"><DateTime iso={entry.first_seen_at} now={now} /></td>
            <td data-label="Last seen"><DateTime iso={entry.last_seen_at} now={now} /></td>
            <td className="cell-action" data-label="Action"><ConfirmButton label="Approve" confirmLabel="Approve"
              pendingLabel="Approving…" description={`Give ${entry.login} Member access.`}
              completionFocusRef={statusRef} disabled={action.busy} onConfirm={() => approve(entry)} /></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {tab === 'approved' && approved.length > 0 && <div className="table-wrap members-table-wrap">
        <table className="table table--stack members-table">
          <caption className="visually-hidden">Approved accounts</caption>
          <thead><tr><th>Login</th><th>Name</th><th>Level</th><th>Registered</th><th>Approved</th><th>Approver</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>{approved.map((member) => {
            const protectedRow = member.protected || member.tenant_id === me.tenant.id
            const next = member.access_level === 'member' ? 'admin' : 'member'
            return <tr key={member.tenant_id}>
              <th scope="row" data-label="Login">{member.login}</th>
              <td data-label="Name">{member.name ?? <span className="muted">Not provided</span>}</td>
              <td data-label="Level">{member.access_level === 'admin' ? 'Admin' : 'Member'}</td>
              <td data-label="Registered"><DateTime iso={member.registered_at} now={now} /></td>
              <td data-label="Approved">{member.approved_at ? <DateTime iso={member.approved_at} now={now} /> : <span className="muted">Not recorded</span>}</td>
              <td data-label="Approver">{member.approved_by_login ?? <span className="muted">Not recorded</span>}</td>
              <td className="cell-action" data-label="Actions">{protectedRow ? <span className="muted">No actions</span> : <div className="members-actions">
                <ConfirmButton label={`Make ${next}`} confirmLabel={`Make ${next}`}
                  description={`${member.login} will have ${next} access.`} completionFocusRef={statusRef}
                  disabled={action.busy} onConfirm={() => changeLevel(member)} />
                <ConfirmButton label="Revoke" confirmLabel="Revoke" pendingLabel="Revoking…" danger
                  description={`${member.login} will lose access and their grants in other owners' projects.`}
                  completionFocusRef={statusRef} disabled={action.busy} onConfirm={() => revoke(member)} />
              </div>}</td>
            </tr>
          })}</tbody>
        </table>
      </div>}
    </section>
  </>
}
