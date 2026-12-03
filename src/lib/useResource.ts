import { type DependencyList, useCallback, useEffect, useRef, useState } from 'react'

export type Resource<T> = {
  data: T | undefined
  error: unknown
  loading: boolean
  reload: () => void
  setData: (value: T | undefined | ((current: T | undefined) => T | undefined)) => void
}

/** Load `fetcher()` when `deps` change; optionally refresh every
 * `intervalMs` while the tab is visible. A failed refresh keeps the last good
 * data and reports the error. State lives in the component (and the API), never
 * in browser storage. */
export function useResource<T>(
  fetcher: () => Promise<T>,
  deps: DependencyList,
  intervalMs?: number,
): Resource<T> {
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const generation = useRef(0)
  // The latest fetcher, without making it a dependency of the effect.
  const fetchRef = useRef(fetcher)
  useEffect(() => {
    fetchRef.current = fetcher
  })

  useEffect(() => {
    const mine = ++generation.current
    setLoading(true)
    fetchRef
      .current()
      .then((value) => {
        if (generation.current !== mine) return
        setData(value)
        setError(null)
      })
      .catch((cause: unknown) => {
        if (generation.current !== mine) return
        setError(cause)
      })
      .finally(() => {
        if (generation.current === mine) setLoading(false)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])

  useEffect(() => {
    if (!intervalMs) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setTick((n) => n + 1)
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { data, error, loading, reload, setData }
}
