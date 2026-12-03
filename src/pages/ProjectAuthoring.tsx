// The project's conversations (spec 042 US7): every authoring session, newest
// first, with its state, who started it and when it last changed. Titles are
// person text and are rendered as text; a filed row links only to GitHub.

import { endpoints } from '../api/endpoints'
import type { AuthoringKind, AuthoringRouteView, AuthoringSessionSummary } from '../api/types'
import { ActionButton } from '../components/ActionButton'
import { ResourceState } from '../components/ResourceState'
import { Badge, stateLabel, FormError, GitHubLink, Time } from '../components/ui'
import { Link } from '../components/Link'
import { targetLabel, targetUrl } from '../lib/format'
import { navigate } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useAction } from '../lib/useAction'
import { useResource } from '../lib/useResource'
import '../styles/authoring.css'

function sessionPath(projectId: string, sessionId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/authoring/${encodeURIComponent(sessionId)}`
}

export function SessionTitle({ projectId, session }: { projectId: string; session: AuthoringSessionSummary }) {
  return (
    <Link to={sessionPath(projectId, session.id)} className={session.title ? undefined : 'muted'}>
      {session.title || 'Untitled conversation'}
    </Link>
  )
}

/** What a filed session produced: its epic, else its first issue. */
export function FiledLink({ session }: { session: AuthoringSessionSummary }) {
  const ref = session.filed?.epic || session.filed?.issues[0]
  if (session.state !== 'filed' || !ref) return null
  return (
    <span className="authoring-filed small">
      filed as <GitHubLink href={targetUrl(ref)}>{targetLabel(ref)}</GitHubLink>
    </span>
  )
}

/** Why the project cannot hold a conversation, and a way to its settings. */
export function RouteReason({ projectId, route }: { projectId: string; route: AuthoringRouteView }) {
  return (
    <p className="panel panel--notice authoring-route" role="status">
      Conversations are unavailable: {(route.reason || 'the issue authoring route is not configured').replace(/\.$/, '')}.{' '}
      <Link to={`/projects/${encodeURIComponent(projectId)}/advanced`}>Advanced configuration</Link>
    </p>
  )
}

/** "New conversation", or the route reason and a way to project settings
 * when the project cannot hold one (S7.3). */
export function NewConversation({
  projectId,
  route,
  label = 'New conversation',
  kind = 'authoring',
}: {
  projectId: string
  route: AuthoringRouteView
  label?: string
  kind?: AuthoringKind
}) {
  const { workspaceId } = useWorkspace()
  const action = useAction()
  if (!route.ok) return <RouteReason projectId={projectId} route={route} />
  async function start() {
    const session = await action.run(() => endpoints.createAuthoringSession(workspaceId, projectId, { kind }))
    if (session) navigate(sessionPath(projectId, session.id))
  }
  return (
    <div className="authoring-new">
      <ActionButton variant="primary" pending={action.busy} pendingLabel="Starting conversation…" onClick={() => void start()}>
        {label}
      </ActionButton>
      <FormError error={action.error} />
    </div>
  )
}

export function ConversationActions({ projectId, route }: { projectId: string; route: AuthoringRouteView }) {
  if (!route.ok) return <RouteReason projectId={projectId} route={route} />
  return <div className="authoring-actions"><NewConversation projectId={projectId} route={route} /><NewConversation projectId={projectId} route={route} kind="setup" label="Set up" /></div>
}

export function KindBadge({ kind }: { kind: AuthoringKind }) {
  return <span className="authoring-kind"><Badge value={kind} /></span>
}

/** ATC sends `created_by: null` once the starter's account is gone. */
const starter = (session: AuthoringSessionSummary) => session.created_by?.login ?? 'a removed account'

function Row({ projectId, session }: { projectId: string; session: AuthoringSessionSummary }) {
  return (
    <tr>
      <th scope="row" className="cell-wrap">
        <SessionTitle projectId={projectId} session={session} />
        <FiledLink session={session} />
        <KindBadge kind={session.kind} />
        {/* The starter column is hidden on narrow screens; show it here instead. */}
        <span className="authoring-starter--inline muted small">started by {starter(session)}</span>
      </th>
      <td>
        <Badge value={session.state} label={stateLabel(session.state, session.kind)} />
      </td>
      <td className="cell-wrap hide-narrow">{starter(session)}</td>
      <td>
        <Time iso={session.updated_at} />
      </td>
    </tr>
  )
}

export default function ProjectAuthoringPage({ id }: { id: string }) {
  const { workspaceId } = useWorkspace()
  const list = useResource(() => endpoints.authoringSessions(workspaceId, id), [workspaceId, id], 10000)
  const l = list.data
  return (
    <>
      <p>Plan work with Autop: talk a problem through, then file it as issues.</p>
      {l?.route.ok && <ConversationActions projectId={id} route={l.route} />}
      {l && l.sessions.length > 0 && <div className="resource-summary">Showing {l.sessions.length} conversation{l.sessions.length === 1 ? '' : 's'} returned for this project.</div>}
      <ResourceState
        sourceName="Conversations"
        dataPresent={Boolean(l)}
        loading={!l && !list.error}
        error={list.error}
        onRetry={list.reload}
        empty={l?.sessions.length === 0}
        emptyTitle="No conversations yet"
        emptyDescription={l?.route.ok
          ? 'Start one to describe work and let Autop turn it into issues.'
          : l ? <RouteReason projectId={id} route={l.route} /> : undefined}
      >
        {l && l.sessions.length > 0 && <>
          {!l.route.ok && <RouteReason projectId={id} route={l.route} />}
            <section className="panel" aria-labelledby="conversations">
              <h2 id="conversations">Project conversations</h2>
              <div className="table-wrap">
                <table className="table table--authoring">
                  <caption className="visually-hidden">The project's conversations, newest first</caption>
                  <thead>
                    <tr>
                      <th scope="col">Conversation</th>
                      <th scope="col">State</th>
                      <th scope="col" className="hide-narrow">
                        Started by
                      </th>
                      <th scope="col">Last change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {l.sessions.map((s) => (
                      <Row key={s.id} projectId={id} session={s} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
        </>}
      </ResourceState>
    </>
  )
}
