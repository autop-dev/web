// The plane's last merge decision for each of the project's pull requests
// (spec 037 US4), newest first: why a green, approved PR is not merging. Every
// string here is plane or GitHub text and is rendered as text; the only link
// is the PR's GitHub web URL, through GitHubLink.

import { endpoints } from '../api/endpoints'
import type { PullSnapshot } from '../api/types'
import { ErrorPanel, GitHubLink, Loading } from '../components/ui'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import '../styles/projects.css'

// The decisions the merge pass records; only these name a tone class.
const DECISIONS = new Set(['merge', 'wait', 'merge-failed', 'disabled'])

function Row({ pull }: { pull: PullSnapshot }) {
  return (
    <tr>
      <th scope="row" className="cell-wrap">
        <GitHubLink href={pull.url}>{`${pull.repo}#${pull.number}`}</GitHubLink>
        <div className="muted small">{pull.title}</div>
      </th>
      <td>
        <span className="pull-head">{pull.head ? pull.head.slice(0, 7) : '—'}</span>
      </td>
      <td>
        <span className={DECISIONS.has(pull.decision) ? `badge badge--${pull.decision}` : 'badge'}>{pull.decision}</span>
      </td>
      <td className="cell-wrap">{pull.reasons.length > 0 ? pull.reasons.join('; ') : '—'}</td>
    </tr>
  )
}

export function PullsPanel({ projectId }: { projectId: string }) {
  const { workspaceId } = useWorkspace()
  // The Queue panel's ten-second cadence; no other request.
  const pulls = useResource(() => endpoints.pulls(workspaceId, projectId), [workspaceId, projectId], 10000)
  const p = pulls.data
  return (
    <section className="panel" aria-labelledby="pulls">
      <h2 id="pulls">{p ? `Pull requests (${p.pulls.length}${p.truncated ? '+' : ''})` : 'Pull requests'}</h2>
      {pulls.error ? (
        <ErrorPanel error={pulls.error} onRetry={pulls.reload} />
      ) : !p ? (
        <Loading />
      ) : p.pulls.length === 0 ? (
        <p className="muted">No pull request has been evaluated yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="table table--pulls">
            <caption className="visually-hidden">Pull requests and the plane's merge decision, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Pull request</th>
                <th scope="col">Head</th>
                <th scope="col">Decision</th>
                <th scope="col">Waiting on</th>
              </tr>
            </thead>
            <tbody>
              {p.pulls.map((pull) => (
                <Row key={`${pull.repo}#${pull.number}`} pull={pull} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
