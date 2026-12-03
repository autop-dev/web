import { type FormEvent, useEffect, useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { ChatModel, Project } from '../api/types'
import { ActionButton } from '../components/ActionButton'
import { choicesOf, defaultChoice, ModelPicker } from '../components/ChatControls'
import { BrandMark } from '../components/BrandMark'
import { Link } from '../components/Link'
import { NativeSelectField } from '../components/NativeSelectField'
import { ResourceState } from '../components/ResourceState'
import { FormError } from '../components/ui'
import { navigate, useLocation } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useAction } from '../lib/useAction'
import { useResource } from '../lib/useResource'
import '../styles/chat.css'

const IDEAS = ['Plan a new feature', 'Fix a problem', 'Improve my project']

function ConversationHeading({ children }: { children: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  return <h1 ref={heading} tabIndex={-1}>{children}</h1>
}

function ProjectRecovery({ projects }: { projects: Project[] }) {
  return <div className="chat-welcome">
    <div className="chat-welcome__intro">
      <BrandMark />
      <ConversationHeading>Choose a project to start chatting</ConversationHeading>
    </div>
    <NativeSelectField id="chat-project-recovery" label="Project" fieldClassName="chat-project"
      error="That project isn’t available in this workspace. Choose an available project to continue."
      defaultValue="" onChange={(event) => {
        if (event.target.value) navigate(`/chat?project=${encodeURIComponent(event.target.value)}`)
      }}>
        <option value="" disabled>Choose a project</option>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
    </NativeSelectField>
  </div>
}

function NewChat({ project, projects }: { project: Project; projects: Project[] }) {
  const { workspaceId } = useWorkspace()
  const projectId = project.id
  const [text, setText] = useState('')
  const [chosenModel, setModel] = useState<ChatModel | null>(null)
  const session = useRef<string | null>(null)
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const input = useRef<HTMLTextAreaElement>(null)
  const action = useAction()
  const list = useResource(() => endpoints.authoringSessions(workspaceId, projectId), [workspaceId, projectId])
  const choices = choicesOf(list.data?.route)
  const model = chosenModel ?? defaultChoice(choices)
  async function send(event: FormEvent) {
    event.preventDefault()
    const content = text.trim()
    if (!content || action.busy || !list.data) return
    await action.run(async () => {
      // Reuse the empty conversation if sending fails after creation.
      session.current ??= (await endpoints.createAuthoringSession(workspaceId, projectId, { kind: 'authoring' })).id
      await endpoints.postAuthoringMessage(workspaceId, projectId, session.current, content, model || undefined)
      if (active.current) navigate(`/projects/${encodeURIComponent(projectId)}/authoring/${encodeURIComponent(session.current)}`)
    })
  }
  return <div className="chat-welcome">
    <div className="chat-welcome__intro">
      <BrandMark />
      <ConversationHeading>What do you want to build?</ConversationHeading>
      <p>Bring an idea or a problem. We’ll work out the details together.</p>
    </div>
    <ResourceState
      sourceName="Conversation settings"
      dataPresent={Boolean(list.data)}
      loading={!list.data && !list.error}
      error={list.error}
      onRetry={list.reload}
    >
      <form className="composer chat-welcome__composer" onSubmit={send}>
        <div className="composer__input">
          <label htmlFor="new-chat-message" className="visually-hidden">Message</label>
          <textarea id="new-chat-message" ref={input} rows={2} value={text} disabled={action.busy}
            placeholder="Ask Autop to help plan your next change…"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) void send(event) }} />
          <div className="composer__actions">
            <NativeSelectField id="chat-project" label="Project" fieldClassName="chat-project"
              value={projectId} disabled={action.busy} onChange={(event) => navigate(`/chat?project=${encodeURIComponent(event.target.value)}`)}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </NativeSelectField>
            {choices.length > 0 && <ModelPicker value={model} choices={choices} onChange={setModel} disabled={action.busy} />}
          </div>
          <ActionButton htmlType="submit" variant="primary" className="chat-send" disabled={!text.trim() || action.busy} aria-label="Send message"><span aria-hidden="true">↑</span></ActionButton>
        </div>
        {action.busy && <p role="status">Starting your conversation…</p>}
        <FormError error={action.error} />
      </form>
      <div className="chat-starters" aria-label="Conversation starters">
        {IDEAS.map((idea) => <ActionButton key={idea} disabled={action.busy} onClick={() => { setText(`${idea}: `); input.current?.focus() }}>{idea} <span aria-hidden="true">↗</span></ActionButton>)}
      </div>
    </ResourceState>
  </div>
}

export default function ChatPage() {
  const { workspaceId } = useWorkspace()
  const projects = useResource(() => endpoints.projects(workspaceId), [workspaceId])
  const { search } = useLocation()
  const available = projects.data ?? []
  const hasExplicitProject = search.has('project')
  const project = hasExplicitProject
    ? available.find((candidate) => candidate.id === search.get('project'))
    : available[0]
  return <>
    <ResourceState
      sourceName="Projects"
      dataPresent={Boolean(projects.data)}
      loading={!projects.data && !projects.error}
      error={projects.error}
      onRetry={projects.reload}
    >
      {project ? (
        <NewChat project={project} projects={available} key={`${workspaceId}/${project.id}/${search.get('new') ?? ''}`} />
      ) : available.length > 0 && hasExplicitProject ? <ProjectRecovery projects={available} /> : (
        <div className="chat-welcome"><div className="chat-welcome__intro">
          <ConversationHeading>Connect a project to start chatting</ConversationHeading>
          <p>Autop uses your project's repositories to help you plan.</p>
          <Link className="btn btn--primary" to="/projects/new">Connect a project</Link>
        </div></div>
      )}
    </ResourceState>
  </>
}
