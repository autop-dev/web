// A deliberately small history router: the console has a dozen routes and
// needs nothing a router library would add except weight. Firebase Hosting
// rewrites every path to index.html, so deep links and the API's
// `return_to` redirects land here.

import { useEffect, useRef, useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
let currentHref = window.location.pathname + window.location.search

function historyHref(): string {
  return window.location.pathname + window.location.search + window.location.hash
}

let currentHistoryHref = historyHref()
let hashChangeFromPopState: string | null = null

const historyPositionKey = '__autopRouterPosition'

function historyPosition(): number | null {
  const value = (window.history.state as Record<string, unknown> | null)?.[historyPositionKey]
  return typeof value === 'number' ? value : null
}

function stateAt(position: number): Record<string, unknown> {
  const state = window.history.state
  const current = state && typeof state === 'object' && !Array.isArray(state) ? state : {}
  return { ...current, [historyPositionKey]: position }
}

let currentPosition = historyPosition() ?? 0
if (historyPosition() === null) window.history.replaceState(stateAt(currentPosition), '')

type PendingTraversal = {
  destination: string
  destinationPosition: number
  delta: number
  restored: boolean
  proceedAfterRestore: boolean
  commitAfterRestore: { to: string; replace: boolean } | null
}
let pendingTraversal: PendingTraversal | null = null
let allowedTraversal: Pick<PendingTraversal, 'destination' | 'destinationPosition'> | null = null
let boundaryRedirect: string | null = null
let navigationGeneration = 0

export type NavigationAttempt = { to: string; proceed: () => void }
type NavigationBlocker = (attempt: NavigationAttempt) => void
let blocker: { block: NavigationBlocker; purge: () => void } | null = null

function notify(): void {
  listeners.forEach((listener) => listener())
}

function commit(to: string, replace = false): void {
  const nextPosition = replace ? currentPosition : currentPosition + 1
  if (replace) window.history.replaceState(stateAt(nextPosition), '', to)
  else window.history.pushState(stateAt(nextPosition), '', to)
  currentPosition = nextPosition
  currentHref = snapshot()
  currentHistoryHref = historyHref()
  notify()
}

function commitWhenRestored(to: string, replace = false): void {
  if (pendingTraversal) {
    pendingTraversal.commitAfterRestore ??= { to, replace }
    return
  }
  commit(to, replace)
}

function offerNavigation(to: string, proceed: () => void): boolean {
  if (!blocker) return false
  let available = true
  const generation = navigationGeneration
  blocker.block({
    to,
    proceed: () => {
      if (!available || generation !== navigationGeneration) return
      available = false
      proceed()
    },
  })
  return true
}

function onPopState(): void {
  const destination = snapshot()
  const destinationHistoryHref = historyHref()
  hashChangeFromPopState = destinationHistoryHref
  const storedPosition = historyPosition()
  const destinationPosition = storedPosition ?? (
    destination === currentHref ? currentPosition + 1 : currentPosition - 1
  )
  if (storedPosition === null) {
    window.history.replaceState(stateAt(destinationPosition), '')
  }

  if (boundaryRedirect !== null) {
    const redirect = boundaryRedirect
    boundaryRedirect = null
    currentPosition = destinationPosition
    commit(redirect, true)
    return
  }

  if (
    pendingTraversal &&
    destination === currentHref &&
    destinationPosition === currentPosition
  ) {
    const traversal = pendingTraversal
    pendingTraversal = null
    traversal.restored = true
    currentHistoryHref = destinationHistoryHref
    if (traversal.proceedAfterRestore) {
      allowedTraversal = traversal
      window.history.go(traversal.delta)
    } else if (traversal.commitAfterRestore) {
      commit(traversal.commitAfterRestore.to, traversal.commitAfterRestore.replace)
    }
    return
  }
  if (pendingTraversal) {
    const restoreDelta = currentPosition - destinationPosition
    if (restoreDelta !== 0) window.history.go(restoreDelta)
    return
  }

  if (
    allowedTraversal &&
    destination === allowedTraversal.destination &&
    destinationPosition === allowedTraversal.destinationPosition
  ) {
    allowedTraversal = null
    currentHref = destination
    currentPosition = destinationPosition
    currentHistoryHref = destinationHistoryHref
    notify()
    return
  }
  if (allowedTraversal) {
    const allowedDelta = allowedTraversal.destinationPosition - destinationPosition
    if (allowedDelta !== 0) window.history.go(allowedDelta)
    return
  }

  if (destination === currentHref) {
    currentPosition = destinationPosition
    currentHistoryHref = destinationHistoryHref
    return
  }
  const delta = destinationPosition - currentPosition
  const traversal: PendingTraversal = {
    destination,
    destinationPosition,
    delta,
    restored: false,
    proceedAfterRestore: false,
    commitAfterRestore: null,
  }
  if (offerNavigation(destination, () => {
    if (traversal.restored) {
      allowedTraversal = traversal
      window.history.go(delta)
    } else {
      traversal.proceedAfterRestore = true
    }
  })) {
    pendingTraversal = traversal
    window.history.go(-delta)
    return
  }
  currentPosition = destinationPosition
  currentHref = destination
  currentHistoryHref = destinationHistoryHref
  notify()
}

function onHashChange(): void {
  const destination = historyHref()
  if (destination === hashChangeFromPopState) {
    hashChangeFromPopState = null
    return
  }
  hashChangeFromPopState = null
  if (destination === currentHistoryHref) return

  // Native fragment navigation creates a history entry without going through
  // commit(), inheriting the prior entry's state. Give that entry its own
  // position so a later multi-entry traversal can be restored exactly.
  currentPosition += 1
  window.history.replaceState(stateAt(currentPosition), '')
  currentHistoryHref = destination
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('popstate', onPopState)
    window.addEventListener('hashchange', onHashChange)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('popstate', onPopState)
      window.removeEventListener('hashchange', onHashChange)
    }
  }
}

function snapshot(): string {
  return window.location.pathname + window.location.search
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (to === currentHref) return
  if (offerNavigation(to, () => commitWhenRestored(to, options.replace))) return
  commitWhenRestored(to, options.replace)
}

/** Session/access transitions must never wait behind a private draft. */
export function navigateUnblocked(to: string, options: { replace?: boolean } = {}): void {
  navigationGeneration += 1
  const queuedTraversal = pendingTraversal !== null || allowedTraversal !== null || boundaryRedirect !== null
  const browserPosition = pendingTraversal?.destinationPosition ?? currentPosition
  pendingTraversal = null
  allowedTraversal = null
  const active = blocker
  blocker = null
  active?.purge()
  if (queuedTraversal) {
    boundaryRedirect = to
    currentPosition = browserPosition
    commit(to, true)
    return
  }
  if (to !== snapshot()) commit(to, options.replace)
}

/** Registers the one active, memory-only route blocker. */
export function registerNavigationBlocker(next: NavigationBlocker, purge: () => void): () => void {
  const registration = { block: next, purge }
  blocker = registration
  return () => {
    if (blocker === registration) blocker = null
  }
}

export type Location = { pathname: string; search: URLSearchParams; href: string }

export function useLocation(): Location {
  const href = useSyncExternalStore(subscribe, snapshot, snapshot)
  const url = new URL(href, window.location.origin)
  return { pathname: url.pathname, search: url.searchParams, href }
}

/** `/projects/:id` against `/projects/abc` → `{ id: 'abc' }`, else null. */
export function match(pattern: string, pathname: string): Record<string, string> | null {
  const want = pattern.split('/').filter(Boolean)
  const have = pathname.replace(/\/+$/, '').split('/').filter(Boolean)
  if (want.length !== have.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(':')) {
      try {
        params[want[i].slice(1)] = decodeURIComponent(have[i])
      } catch {
        return null
      }
    } else if (want[i] !== have[i]) {
      return null
    }
  }
  return params
}

/** Move focus to the page heading after a route change, so keyboard and
 * screen-reader users land on the new content, and reset scroll. */
export function useRouteFocus(key: string): void {
  const previousKey = useRef(key)
  useEffect(() => {
    const navigated = previousKey.current !== key
    previousKey.current = key
    window.scrollTo(0, 0)
    document.querySelector('main')?.scrollTo(0, 0)
    const focusHeading = () => {
      const heading = document.querySelector<HTMLElement>('main h1')
      if (!heading) return false
      heading.focus({ preventScroll: true })
      return true
    }
    if (focusHeading() || !navigated) return
    // Resource-backed routes mount their heading after the request resolves.
    const observer = new MutationObserver(() => {
      if (focusHeading()) observer.disconnect()
    })
    observer.observe(document.querySelector('main') ?? document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [key])
}
