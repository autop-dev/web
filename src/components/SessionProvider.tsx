import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { ApiError, onApiFailure, onApiRecovery, setCsrfToken } from '../api/client'
import { endpoints } from '../api/endpoints'
import { navigateUnblocked } from '../lib/router'
import {
  type Banner,
  canManageProject,
  canManageWorkspace,
  SessionContext,
  type SessionState,
  type SessionValue,
  signInPath,
} from '../lib/session'
import { useWorkspaceAccess } from '../lib/useWorkspaceAccess'

function currentPath(): string {
  return window.location.pathname + window.location.search
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const [banner, setBanner] = useState<Banner | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const generation = useRef(0)
  const signingOut = useRef(false)
  const selectedId = useRef<string | null>(null)
  const stateRef = useRef(state)

  const updateState = useCallback((next: SessionState) => {
    stateRef.current = next
    setState(next)
  }, [])

  const accept = useCallback(
    (me: Awaited<ReturnType<typeof endpoints.me>>, hadSelection: boolean) => {
      setCsrfToken(me.csrf_token)
      const retained = me.workspaces.find((workspace) => workspace.id === selectedId.current)
      const workspace =
        retained ?? me.workspaces.find((item) => item.is_default && canManageWorkspace(item)) ?? me.workspaces[0]
      if (!workspace) {
        selectedId.current = null
        updateState({ status: 'no_workspaces', me, accessRemoved: hadSelection })
        navigateUnblocked('/', { replace: true })
        return
      }
      if (hadSelection && !retained) {
        setBanner({ kind: 'access', message: 'Access to the selected workspace was removed.' })
        navigateUnblocked('/', { replace: true })
      }
      selectedId.current = workspace.id
      updateState({ status: 'signed_in', me, workspace })
    },
    [updateState],
  )

  useEffect(() => {
    let live = true
    const mine = ++generation.current
    endpoints
      .me()
      .then((me) => {
        if (!live || generation.current !== mine) return
        accept(me, false)
      })
      .catch((error: unknown) => {
        if (!live || generation.current !== mine) return
        if (error instanceof ApiError && error.kind === 'unauthorized') {
          setCsrfToken(null)
          updateState({ status: 'signed_out' })
        } else {
          updateState({ status: 'error', error })
        }
      })
    return () => {
      live = false
    }
  }, [accept, attempt, updateState])

  const refresh = useCallback(
    async (conceal: boolean) => {
      if (signingOut.current) return
      const current = stateRef.current
      if (!('me' in current)) return
      const mine = ++generation.current
      const hadSelection = selectedId.current !== null
      if (conceal) updateState({ status: 'access_checking', me: current.me })
      try {
        const me = await endpoints.me()
        if (generation.current === mine) accept(me, hadSelection)
      } catch (error: unknown) {
        if (generation.current !== mine) return
        if (error instanceof ApiError && error.kind === 'unauthorized') {
          setCsrfToken(null)
          selectedId.current = null
          updateState({ status: 'signed_out' })
          navigateUnblocked(signInPath(currentPath()), { replace: true })
        } else {
          updateState({ status: 'access_unavailable', me: current.me, error })
        }
      }
    },
    [accept, updateState],
  )
  const concealAccess = useCallback(() => {
    if (signingOut.current) return
    const current = stateRef.current
    if ('me' in current) {
      ++generation.current
      if (current.status !== 'access_checking') updateState({ status: 'access_checking', me: current.me })
    }
  }, [updateState])
  const refreshAccess = useWorkspaceAccess('me' in state && !isSigningOut, refresh, concealAccess)

  useEffect(
    () =>
      onApiFailure((error) => {
        if (error.kind === 'unauthorized') {
          // Parallel reads can finish after the first 401 has redirected us.
          // Keep that first request's return path instead of replacing it.
          if (stateRef.current.status === 'signed_out') return
          ++generation.current
          setCsrfToken(null)
          selectedId.current = null
          updateState({ status: 'signed_out' })
          navigateUnblocked(signInPath(currentPath()), { replace: true })
        } else if (error.kind === 'github') {
          setBanner({ kind: 'github', message: 'GitHub is not answering as expected.' })
        } else if (error.kind === 'unavailable') {
          setBanner({ kind: 'unavailable', message: 'Autop is temporarily unavailable.' })
        } else if (error.kind === 'network') {
          setBanner({ kind: 'network', message: error.message })
        }
      }),
    [updateState],
  )

  // An outage banner names a condition of the whole plane (the proxy or the
  // state store answered for every route), so the next answer that gets
  // through ends it. A GitHub banner is one route's news and an access
  // banner is a decision; both stay until dismissed.
  useEffect(
    () =>
      onApiRecovery(() => {
        setBanner((current) =>
          current && (current.kind === 'unavailable' || current.kind === 'network') ? null : current,
        )
      }),
    [],
  )

  async function signOut() {
    if (signingOut.current) return
    signingOut.current = true
    setIsSigningOut(true)
    ++generation.current
    try {
      await endpoints.logout()
    } finally {
      // A focus/poll callback already queued when logout began may have started
      // another membership read. Invalidate it after the server-side session
      // is gone as well as before the logout request.
      ++generation.current
      setCsrfToken(null)
      selectedId.current = null
      updateState({ status: 'signed_out' })
      navigateUnblocked('/signin?signed_out=1', { replace: true })
    }
  }

  const value: SessionValue = {
    state,
    canManage: state.status === 'signed_in' && canManageWorkspace(state.workspace),
    canManageProject: state.status === 'signed_in' && canManageProject(state.workspace),
    platformAdmin: 'me' in state && (state.me.platform_admin ?? false),
    banner,
    dismissBanner: () => setBanner(null),
    selectWorkspace: (workspaceId) => {
      if (state.status !== 'signed_in') return
      const workspace = state.me.workspaces.find((item) => item.id === workspaceId)
      if (!workspace || workspace.id === state.workspace.id) return
      selectedId.current = workspace.id
      updateState({ ...state, workspace })
      navigateUnblocked('/')
    },
    refreshAccess,
    signOut,
    retry: () => {
      if ('me' in state) {
        void refreshAccess(true)
        return
      }
      setState({ status: 'loading' })
      setAttempt((n) => n + 1)
    },
  }
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

