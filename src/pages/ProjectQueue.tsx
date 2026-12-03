// The project's pending queue (core c81652d): everything waiting to start, in
// the plane's start order, with what each item waits on. Every string here is
// plane or GitHub text and is rendered as text; targets link only to GitHub.

import type { ReactNode } from 'react'

import { endpoints } from '../api/endpoints'
import type { QueueItem } from '../api/types'
import { ErrorPanel, GitHubLink, Loading, Time } from '../components/ui'
import { Link } from '../components/Link'
import { targetUrl } from '../lib/format'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import '../styles/projects.css'

// Where an item comes from, in the words the console uses elsewhere.
const SOURCE: Record<QueueItem['source'], string> = {
  request: 'queued request',
  board: 'board card',
  job: 'queued job',
  held: 'held review',
}

function Priority({ value }: { value: string }) {
  return <span className={`priority priority--${value.toLowerCase()}`}>{value}</span>
}

function Row({ item }: { item: QueueItem }) {
  const kind = item.kind.replace(/_/g, ' ')
  return (
    <tr className={item.source === 'held' ? 'queue-row--held' : undefined}>
      <td>{item.position}</td>
      <th scope="row">
        {item.job_id ? <Link to={`/jobs/${item.job_id}`}>{kind}</Link> : kind}
        <div className="muted small">{SOURCE[item.source] ?? item.source}</div>
      </th>
      <td className="cell-wrap">
        <GitHubLink href={targetUrl(item.target)}>{item.target}</GitHubLink>
        {/* The priority column is hidden on narrow screens; show it here instead. */}
        {item.priority && (
          <span className="queue-priority--inline">
            {' '}
            <span className="visually-hidden">priority </span>
            <Priority value={item.priority} />
          </span>
        )}
      </td>
      <td className="hide-narrow">{item.priority && <Priority value={item.priority} />}</td>
      <td className="cell-wrap queue-waiting">{item.waiting_on}</td>
    </tr>
  )
}

export function QueuePanel({ projectId, actions }: { projectId: string; actions?: ReactNode }) {
  const { workspaceId } = useWorkspace()
  const queue = useResource(() => endpoints.queue(workspaceId, projectId), [workspaceId, projectId], 10000)
  const q = queue.data
  return (
    <section className="panel" aria-labelledby="queue">
      <div className="panel__header">
        <h2 id="queue">{q ? `Queue (${q.items.length}${q.truncated ? '+' : ''})` : 'Queue'}</h2>
        {actions && <div className="panel__actions">{actions}</div>}
      </div>
      {queue.error ? (
        <ErrorPanel error={queue.error} onRetry={queue.reload} />
      ) : !q ? (
        <Loading />
      ) : (
        <>
          <p className="muted small">
            Agents {q.agents.running} of {q.agents.cap} in use ·{' '}
            {q.board.swept_at ? (
              <>
                board as of the sweep <Time iso={q.board.swept_at} />
              </>
            ) : (
              'no board sweep yet'
            )}
            {q.board.note && q.board.swept_at && <> · {q.board.note}</>}
          </p>
          {q.holds.length > 0 && (
            <p className="panel panel--notice queue-holds" role="status">
              On hold: {q.holds.join('; ')}.
            </p>
          )}
          {q.items.length === 0 ? (
            <p className="muted">Nothing is waiting to start.</p>
          ) : (
            <div className="table-wrap">
              <table className="table table--queue">
                <caption className="visually-hidden">Work waiting to start, in start order</caption>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Work</th>
                    <th scope="col">Target</th>
                    <th scope="col" className="hide-narrow">
                      Priority
                    </th>
                    <th scope="col">Waiting on</th>
                  </tr>
                </thead>
                <tbody>
                  {q.items.map((item) => (
                    <Row key={`${item.source}-${item.kind}-${item.target}-${item.job_id ?? ''}`} item={item} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
