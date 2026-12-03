// Live job log (FR-040). Server-Sent Events from
// `…/jobs/{id}/events/stream`, resumable from a cursor. The server closes each
// stream after a bounded window; the console then reconnects itself with
// `?after=<last cursor>` rather than relying on the browser's automatic
// Last-Event-ID retry (a custom header on a cross-origin request, which costs
// a CORS preflight per reconnect). Events are de-duplicated by cursor, so a
// resume can never show a line twice. Run telemetry — usage counters, model and
// session id — advances the cursor like any event but is not shown (see
// isRunTelemetry). Three failed
// connections in a row stop the stream and ask the JSON endpoint why (which
// routes a 401 to sign-in).
//
// Log text is data: it is rendered as text nodes with terminal control
// sequences stripped, never as HTML (FR-041).

import { memo, useCallback, useEffect, useRef, useState } from 'react'

import { ApiError, describeError } from '../api/client'
import { endpoints } from '../api/endpoints'
import type { JobEvent } from '../api/types'
import { API_URL } from '../config'
import { dateTime, eventText, isRunTelemetry, relativeTime } from '../lib/format'
import { useSession } from '../lib/session'
import { usePlaneClock } from '../lib/usePlaneClock'

const MAX_LINES = 5000
const MAX_FAILURES = 3

type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'paused' | 'ended' | 'revoked' | 'error'

function useJobStream(workspaceId: string, jobId: string, onEnd: () => void, refreshAccess: () => void) {
  const [events, setEvents] = useState<JobEvent[]>([])
  const [status, setStatus] = useState<StreamStatus>('connecting')
  const [error, setError] = useState<string | null>(null)
  const [dropped, setDropped] = useState(0)
  const cursor = useRef<string | undefined>(undefined)
  const seen = useRef(new Set<string>())
  const buffer = useRef<JobEvent[]>([])
  const source = useRef<EventSource | null>(null)
  const retry = useRef<number | undefined>(undefined)
  const failures = useRef(0)
  const generation = useRef(0)
  const openRef = useRef<() => void>(() => undefined)
  const onEndRef = useRef(onEnd)
  const refreshAccessRef = useRef(refreshAccess)
  useEffect(() => {
    onEndRef.current = onEnd
    refreshAccessRef.current = refreshAccess
  })

  const close = useCallback(() => {
    // Invalidate queued stream events and JSON fallback callbacks on disposal.
    generation.current += 1
    window.clearTimeout(retry.current)
    retry.current = undefined
    source.current?.close()
    source.current = null
  }, [])

  const clearForAccessCheck = useCallback((nextStatus: 'revoked' | 'error') => {
    close()
    buffer.current = []
    seen.current.clear()
    cursor.current = undefined
    setEvents([])
    setDropped(0)
    setStatus(nextStatus)
    refreshAccessRef.current()
  }, [close])

  const open = useCallback(() => {
    close()
    const mine = generation.current
    const url = `${API_URL}${endpoints.jobStreamPath(workspaceId, jobId, cursor.current)}`
    const es = new EventSource(url, { withCredentials: true })
    source.current = es
    es.onopen = () => {
      if (generation.current !== mine) return
      failures.current = 0
      setStatus('live')
    }
    es.addEventListener('job-event', (message) => {
      if (generation.current !== mine) return
      let event: JobEvent
      try {
        event = JSON.parse((message as MessageEvent<string>).data) as JobEvent
      } catch {
        return
      }
      if (typeof event.cursor !== 'string' || seen.current.has(event.cursor)) return
      seen.current.add(event.cursor)
      cursor.current = event.cursor
      // Received and remembered, so a resume starts after it; never a row, so
      // it cannot push a useful line out of the buffer.
      if (isRunTelemetry(event)) return
      buffer.current.push(event)
      if (buffer.current.length > MAX_LINES) {
        const extra = buffer.current.length - MAX_LINES
        buffer.current.splice(0, extra)
        setDropped((n) => n + extra)
      }
      setEvents([...buffer.current])
    })
    es.addEventListener('end', (message) => {
      if (generation.current !== mine) return
      es.close()
      source.current = null
      try {
        const body = JSON.parse((message as MessageEvent<string>).data) as { state?: unknown }
        if (body.state === 'access_revoked') {
          clearForAccessCheck('revoked')
          return
        }
      } catch {
        // A malformed terminal notice retains the established end behavior.
      }
      setStatus('ended')
      onEndRef.current()
    })
    es.onerror = () => {
      if (generation.current !== mine) return
      // The window ended or the connection failed: never let the browser
      // retry on its own; resume from our cursor.
      es.close()
      source.current = null
      failures.current += es.readyState === EventSource.CLOSED ? 1 : 0
      if (failures.current >= MAX_FAILURES) {
        setStatus('error')
        endpoints
          .jobEvents(workspaceId, jobId, cursor.current)
          .then(() => {
            if (generation.current !== mine) return
            setError('The live connection keeps dropping.')
          })
          .catch((cause: unknown) => {
            if (generation.current !== mine) return
            if (cause instanceof ApiError && cause.kind === 'not_found') {
              clearForAccessCheck('error')
            }
            setError(describeError(cause))
          })
        return
      }
      setStatus('reconnecting')
      retry.current = window.setTimeout(() => {
        if (generation.current === mine) openRef.current()
      }, 500 + 1000 * failures.current)
    }
  }, [clearForAccessCheck, close, jobId, workspaceId])
  useEffect(() => {
    openRef.current = open
  })

  useEffect(() => {
    open()
    return close
  }, [open, close])

  return {
    events,
    status,
    error,
    dropped,
    pause: () => {
      close()
      setStatus('paused')
    },
    resume: () => {
      failures.current = 0
      setError(null)
      setStatus('reconnecting')
      open()
    },
  }
}

const STATUS_TEXT: Record<StreamStatus, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
  paused: 'Paused',
  ended: 'Job finished',
  revoked: 'Access removed',
  error: 'Disconnected',
}

/** One row, stamped with its date, time and `age`; re-rendered only when its
 * age text changes, not on every clock tick. */
const LogLine = memo(function LogLine({ event: e, age }: { event: JobEvent; age: string }) {
  const shown = dateTime(e.occurred_at)
  return (
    <li className={`log__line log__line--${e.kind}`}>
      <span className="log__meta">
        {shown ? (
          <time dateTime={e.occurred_at}>
            {shown} ({age})
          </time>
        ) : (
          'unavailable'
        )}{' '}
        #{e.attempt}.{e.sequence}
      </span>
      <span className="log__kind">{e.kind}</span>
      <span className="log__text">{eventText(e.detail)}</span>
    </li>
  )
})

export function LogStream({
  workspaceId,
  jobId,
  asOf,
  onEnd,
}: {
  workspaceId: string
  jobId: string
  /** The job response's `timing.as_of`, so ages follow the plane's clock. */
  asOf: string | null | undefined
  onEnd: () => void
}) {
  const { refreshAccess } = useSession()
  const stream = useJobStream(workspaceId, jobId, onEnd, () => void refreshAccess(true))
  const now = usePlaneClock(asOf)
  const [follow, setFollow] = useState(true)
  const box = useRef<HTMLOListElement>(null)

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [stream.events, follow])

  const canResume = stream.status === 'paused' || stream.status === 'error'
  return (
    <section className="panel" aria-labelledby="log-title">
      <div className="panel__header">
        <h2 id="log-title">Log</h2>
        <div className="panel__actions">
          <span className={`stream-status stream-status--${stream.status}`} role="status" aria-live="polite">
            {STATUS_TEXT[stream.status]}
          </span>
          <label className="choice choice--inline">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
            <span>Follow</span>
          </label>
          {stream.status === 'live' || stream.status === 'reconnecting' || stream.status === 'connecting' ? (
            <button type="button" className="btn btn--small" onClick={stream.pause}>
              Pause
            </button>
          ) : canResume ? (
            <button type="button" className="btn btn--small" onClick={stream.resume}>
              {stream.status === 'error' ? 'Reconnect' : 'Resume'}
            </button>
          ) : null}
        </div>
      </div>
      {stream.error && (
        <p className="form-error" role="alert">
          {stream.error}
        </p>
      )}
      {stream.dropped > 0 && (
        <p className="muted small">{stream.dropped} earlier lines are not shown.</p>
      )}
      {stream.events.length === 0 ? (
        <p className="muted">{stream.status === 'ended' ? 'This job logged nothing.' : 'No output yet.'}</p>
      ) : (
        <ol className="log" ref={box} tabIndex={0} aria-label="Job log" data-testid="job-log">
          {stream.events.map((e) => (
            <LogLine key={e.cursor} event={e} age={relativeTime(e.occurred_at, now)} />
          ))}
        </ol>
      )}
    </section>
  )
}
