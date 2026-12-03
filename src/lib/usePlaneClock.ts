import { useEffect, useState } from 'react'

/** The plane's clock in epoch milliseconds, re-read every second: `asOf` (a
 * response's `timing.as_of`) plus the monotonic time since it arrived, so a
 * wrong browser clock cannot skew durations. Without `asOf` (an older plane)
 * it runs from the browser clock at mount. */
export function usePlaneClock(asOf: string | null | undefined): number {
  const [mounted] = useState(() => Date.now())
  const [elapsed, setElapsed] = useState({ asOf, ms: 0 })
  useEffect(() => {
    const at = performance.now()
    const timer = window.setInterval(() => setElapsed({ asOf, ms: performance.now() - at }), 1000)
    return () => window.clearInterval(timer)
  }, [asOf])
  const plane = asOf ? Date.parse(asOf) : Number.NaN
  return (Number.isNaN(plane) ? mounted : plane) + (elapsed.asOf === asOf ? elapsed.ms : 0)
}
