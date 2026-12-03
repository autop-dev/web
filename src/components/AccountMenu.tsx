import { useEffect, useId, useRef, useState } from 'react'

import { useSession } from '../lib/session'
import { ActionButton } from './ActionButton'
import { WorkspaceSelector } from './WorkspaceSelector'

// One footer avatar opens profile details, workspace selection and Sign out.
export function AccountMenu() {
  const { state, signOut } = useSession()
  const rootRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const me = 'me' in state ? state.me : null
  const workspaceId = state.status === 'signed_in' ? state.workspace.id : null
  const [open, setOpen] = useState(false)
  // A workspace change or revocation moves the console on, so the account
  // panel closes; it never reopens
  // on its own, and it opens without a workspace too, so Sign out is always
  // reachable.
  const seenWorkspace = useRef(workspaceId)
  if (seenWorkspace.current !== workspaceId) {
    seenWorkspace.current = workspaceId
    if (open) setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    rootRef.current?.querySelector<HTMLElement>('.account-menu__panel select, .account-menu__panel button')?.focus()
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      setOpen(false)
      toggleRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  if (!me) return null
  const login = me.tenant.login
  return (
    <div className="account-menu" ref={rootRef}>
      <button
        ref={toggleRef}
        type="button"
        className="account-menu__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Account: ${login}`}
        title={`Profile and workspace: ${login}${state.status === 'signed_in' ? ` · ${state.workspace.name}` : ''}`}
        aria-description="Profile and workspace"
        onClick={() => setOpen(!open)}
      >
        <span className="account__avatar" aria-hidden="true">{login.slice(0, 1).toUpperCase()}</span>
      </button>
      <div id={panelId} className="account-menu__panel" role="group" aria-label="Account" hidden={!open}>
        <p className="account-menu__who">
          <strong>{login}</strong>
          <span className="muted">Signed in with GitHub</span>
        </p>
        <WorkspaceSelector />
        <ActionButton size="small" className="btn--ghost" onClick={() => void signOut()}>
          Sign out
        </ActionButton>
      </div>
    </div>
  )
}
