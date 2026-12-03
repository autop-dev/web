// Session bootstrap (decision D24): `GET /api/v1/me` tells us who is signed in
// and hands over the CSRF token, which is kept in memory only (client.ts).
// A 401 anywhere sends the user to /signin with a return path.

import { createContext, useContext } from 'react'

import type { Me, Workspace } from '../api/types'

export type Banner = { kind: 'github' | 'unavailable' | 'network' | 'access'; message: string }

export type SessionState =
  | { status: 'loading' }
  | { status: 'signed_out' }
  | { status: 'error'; error: unknown }
  | { status: 'access_checking'; me: Me }
  | { status: 'access_unavailable'; me: Me; error: unknown }
  | { status: 'no_workspaces'; me: Me; accessRemoved: boolean }
  | { status: 'signed_in'; me: Me; workspace: Workspace }

export type SessionValue = {
  state: SessionState
  canManage: boolean
  canManageProject: boolean
  platformAdmin: boolean
  banner: Banner | null
  dismissBanner: () => void
  selectWorkspace: (workspaceId: string) => void
  refreshAccess: (conceal?: boolean) => Promise<void>
  signOut: () => Promise<void>
  retry: () => void
}

export const SessionContext = createContext<SessionValue | null>(null)

export function canManageWorkspace(workspace: Workspace): boolean {
  return workspace.role === 'owner'
}

export function canManageProject(workspace: Workspace): boolean {
  return workspace.role === 'owner' || workspace.role === 'member'
}

export function signInPath(returnTo: string): string {
  const safe = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/'
  if (safe === '/' || safe.startsWith('/signin')) return '/signin'
  return `/signin?${new URLSearchParams({ return_to: safe }).toString()}`
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession outside SessionProvider')
  return value
}

/** The selected accessible workspace; only valid under a signed-in shell. */
export function useWorkspace(): {
  workspaceId: string
  workspace: Workspace
  me: Me
  canManage: boolean
  canManageProject: boolean
} {
  const { state, canManage, canManageProject } = useSession()
  if (state.status !== 'signed_in') throw new Error('not signed in')
  return { workspaceId: state.workspace.id, workspace: state.workspace, me: state.me, canManage, canManageProject }
}
