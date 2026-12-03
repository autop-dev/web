import { useEffect, useRef } from 'react'
import { endpoints } from '../api/endpoints'
import { useLocation } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import { Link } from './Link'
import { ResourceState } from './ResourceState'

function Conversations({ onNavigate }: { onNavigate: () => void }) {
  const { workspaceId } = useWorkspace()
  const { pathname } = useLocation()
  const list = useResource(() => endpoints.workspaceAuthoringSessions(workspaceId), [workspaceId], 10000)
  return <div className="chat-history">
    <div className="chat-history__header">
      <h2>Chats</h2>
    </div>
    {!list.data && !list.error ? <p className="chat-history__empty">Loading Chat history…</p> : <ResourceState
      sourceName="Chat history"
      dataPresent={Boolean(list.data)}
      error={list.error}
      onRetry={list.reload}
      empty={list.data?.sessions.length === 0}
      emptyTitle="No conversations yet"
      emptyDescription="Your conversations will appear here."
    >
      {list.data && <>
        <ul>{list.data.sessions.map((session) => {
          const path = `/projects/${encodeURIComponent(session.project_id)}/authoring/${encodeURIComponent(session.id)}`
          return <li key={`${session.project_id}/${session.id}`}><Link to={path} title={session.title || 'New conversation'} aria-current={pathname === path ? 'true' : undefined} onClick={onNavigate}><span className="chat-history__title">{session.title || 'New conversation'}</span><span className="chat-history__project" title={session.project_name}>{session.project_name}</span></Link></li>
        })}</ul>
      </>}
    </ResourceState>}
  </div>
}

export function ChatHistory() {
  const panel = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const media = window.matchMedia('(min-width: 64rem)')
    const update = () => { if (panel.current) panel.current.open = media.matches }
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const closeOnPhone = () => { if (panel.current && !window.matchMedia('(min-width: 64rem)').matches) panel.current.open = false }
  const { workspaceId } = useWorkspace()
  const { pathname } = useLocation()
  return <aside className="chat-panel" aria-label="Chat history">
    <details ref={panel}>
      <summary>Chats</summary>
      <Conversations key={`${workspaceId}/${pathname}`} onNavigate={closeOnPhone} />
    </details>
  </aside>
}
