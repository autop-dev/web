import { useCallback, useEffect, useRef } from 'react'

const ACCESS_REFRESH_MS = 15_000

/** Run one membership refresh at a time while the signed-in session exists. */
export function useWorkspaceAccess(
  enabled: boolean,
  refresh: (conceal: boolean) => Promise<void>,
  conceal: () => void,
): (conceal?: boolean) => Promise<void> {
  const refreshRef = useRef(refresh)
  const concealRef = useRef(conceal)
  const inFlight = useRef<Promise<void> | null>(null)
  const pendingConceal = useRef(false)
  const enabledRef = useRef(enabled)
  useEffect(() => {
    refreshRef.current = refresh
    concealRef.current = conceal
    enabledRef.current = enabled
  })

  const run = useCallback(
    (conceal = false) => {
      if (!enabled) return Promise.resolve()
      if (inFlight.current) {
        if (conceal) {
          concealRef.current()
          pendingConceal.current = true
        }
        return inFlight.current
      }
      const request = (async () => {
        let hide = conceal
        do {
          pendingConceal.current = false
          await refreshRef.current(hide)
          hide = pendingConceal.current
        } while (hide && enabledRef.current)
      })().finally(() => {
        if (inFlight.current === request) inFlight.current = null
      })
      inFlight.current = request
      return request
    },
    [enabled],
  )

  useEffect(() => {
    if (!enabled) return
    let blurred = false
    const onBlur = () => {
      blurred = true
    }
    const onFocus = () => {
      if (!blurred) return
      blurred = false
      void run()
    }
    const onVisibility = () => {
      // Returning to the browser tab must preserve mounted pages and drafts.
      // Confirmed revocation and failed validation still conceal via SessionProvider.
      if (document.visibilityState === 'visible') void run()
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void run()
    }, ACCESS_REFRESH_MS)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, run])

  return run
}
