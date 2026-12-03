import { useRef, useState } from 'react'

import { ApiError } from '../api/client'
import { endpoints } from '../api/endpoints'
import type { WaitlistEntry } from '../api/types'
import { ActionButton } from '../components/ActionButton'
import { ConfirmButton, DateTime, ErrorPanel, Loading, PageHeader } from '../components/ui'
import { useAction } from '../lib/useAction'
import { usePlaneClock } from '../lib/usePlaneClock'
import { useResource } from '../lib/useResource'
import '../styles/admin.css'

type GrantResult = { outcome: 'granted' | 'missing'; login: string }

export default function AdminWaitlistPage() {
  const removedEntryIds = useRef(new Set<number>())
  const waitlist = useResource(async () => {
    const entries = await endpoints.adminWaitlist()
    return entries.filter((entry) => !removedEntryIds.current.has(entry.github_user_id))
  }, [])
  const action = useAction()
  const [status, setStatus] = useState('')
  const statusRef = useRef<HTMLParagraphElement>(null)
  const now = usePlaneClock(undefined)

  async function grant(entry: WaitlistEntry) {
    const result = await action.run<GrantResult>(async () => {
      try {
        const admitted = await endpoints.grantWaitlist(entry.github_user_id)
        return { outcome: 'granted', login: admitted.login }
      } catch (error) {
        if (error instanceof ApiError && error.kind === 'not_found') {
          return { outcome: 'missing', login: entry.login }
        }
        throw error
      }
    })
    if (!result) return
    removedEntryIds.current.add(entry.github_user_id)
    waitlist.setData((current) => current?.filter((item) => item.github_user_id !== entry.github_user_id))
    setStatus(result.outcome === 'granted'
      ? `${result.login} now has access and can be added to projects.`
      : `${result.login} is no longer waiting. They may have signed in or been admitted already.`)
  }

  const entries = waitlist.data ?? []
  return (
    <>
      <PageHeader
        title="Waitlist"
        subtitle="Admit an account so it becomes available as a candidate in project Settings."
        actions={waitlist.data ? (
          <ActionButton pending={waitlist.loading} pendingLabel="Refreshing…" onClick={waitlist.reload}>
            Refresh
          </ActionButton>
        ) : undefined}
      />
      {status && <p ref={statusRef} className="panel panel--notice" role="status" tabIndex={-1}>{status}</p>}
      {waitlist.error && <ErrorPanel error={waitlist.error} onRetry={waitlist.reload} />}
      {action.error && <ErrorPanel error={action.error} />}
      {!waitlist.data && waitlist.loading ? <Loading label="Loading waitlist…" /> : null}
      {waitlist.data && entries.length === 0 ? (
        <p className="panel muted">No one is waiting for access.</p>
      ) : null}
      {entries.length > 0 ? (
        <div className="table-wrap waitlist-table-wrap">
          <table className="table table--stack waitlist-table">
            <caption className="visually-hidden">Accounts waiting for access, oldest first</caption>
            <thead>
              <tr>
                <th scope="col">Login</th>
                <th scope="col">Name</th>
                <th scope="col">Attempts</th>
                <th scope="col">First seen</th>
                <th scope="col">Last seen</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.github_user_id}>
                  <th scope="row" data-label="Login">{entry.login}</th>
                  <td data-label="Name">{entry.name ?? <span className="muted">Not provided</span>}</td>
                  <td data-label="Attempts">{entry.attempts}</td>
                  <td data-label="First seen"><DateTime iso={entry.first_seen_at} now={now} /></td>
                  <td data-label="Last seen"><DateTime iso={entry.last_seen_at} now={now} /></td>
                  <td className="cell-action" data-label="Action">
                    <ConfirmButton
                      label="Grant access"
                      confirmLabel="Grant access"
                      pendingLabel="Granting access…"
                      description={`Admit ${entry.login}. They will be available to add in project Settings.`}
                      completionFocusRef={statusRef}
                      disabled={action.busy}
                      onConfirm={() => grant(entry)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  )
}
