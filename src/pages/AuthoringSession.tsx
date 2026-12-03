// A conversation's page (spec 042 US8): the transcript, the composer and the
// live turn. "New conversation" lands here with the composer focused and the
// empty-state hint (F042-10). The explicit model picker supersedes the
// project's default authoring route. The page polls every
// 3 seconds only while a turn is live or the issues are being filed; the
// draft lives in component state. A proposal shows as its card above the
// composer area while proposed, filing and filed; a discard leaves only the
// plane's note (US9).

import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'

import { ApiError } from '../api/client'
import { endpoints } from '../api/endpoints'
import type { ChatModel, AuthoringLiveTurn, AuthoringMessage, AuthoringRouteView, AuthoringSession, AuthoringState, Repo, SetupFacts } from '../api/types'
import { ActionButton } from '../components/ActionButton'
import { Link } from '../components/Link'
import { choicesOf, defaultChoice, ModelPicker } from '../components/ChatControls'
import { OutcomeText } from '../components/OutcomeText'
import { OverflowMenu } from '../components/OverflowMenu'
import { ProposalCard, ValidationReasons } from '../components/ProposalCard'
import { SetupChecklist } from '../components/SetupChecklist'
import { WritePlanCard, WriteValidationReasons } from '../components/WritePlanCard'
import { Badge, Empty, ErrorPanel, FormError, GitHubLink, Loading, PageHeader, stateLabel, Time } from '../components/ui'
import { orgBoardUrl, targetLabel, targetUrl } from '../lib/format'
import { navigate } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useAction } from '../lib/useAction'
import { useResource } from '../lib/useResource'
import { NewConversation } from './ProjectAuthoring'
import '../styles/authoring.css'

const LIVE = new Set(['turn_queued', 'turn_running'])
const LABEL = { person: 'You', assistant: 'Autop', plane: 'Note' }
const CARD = new Set(['proposed', 'filing', 'filed'])
const DELETABLE = new Set(['open', 'failed', 'proposed', 'filed', 'closed'])

type TranscriptProps = { messages: AuthoringMessage[]; onChoice?: (text: string) => void; refused?: string[]; setup?: boolean }

function Transcript({ messages, onChoice, refused = [], setup = false }: TranscriptProps) {
  const transcript = useRef<HTMLOListElement>(null)
  const last = useRef<HTMLLIElement>(null)
  const following = useRef(true)
  const [unseen, setUnseen] = useState(false)
  useEffect(() => {
    const scroller = transcript.current?.closest('.chat-scroll')
    if (!scroller) return
    const track = () => { following.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 100 }
    scroller.addEventListener('scroll', track, { passive: true })
    return () => scroller.removeEventListener('scroll', track)
  }, [])
  // A block body: Chromium's scrollIntoView returns a promise, never a cleanup.
  useEffect(() => {
    if (following.current) last.current?.scrollIntoView({ block: 'end' })
    else setUnseen(true)
  }, [messages.length])
  // Choices belong to the newest assistant message until the person answers;
  // a plane note after it (S8.4, FR-051) leaves them in place.
  const asked = messages.findLastIndex((m) => m.role !== 'plane')
  // The refusal note follows the reply of the refused proposal (S3.5); a later
  // note (a cancellation, a failure) or a later reply never takes its reasons
  // (S9.6).
  const refusal = messages.findLastIndex((m, i) => m.role === 'plane' && messages[i - 1]?.role === 'assistant')
  return (
    <>
    <ol ref={transcript} className="transcript" aria-label="Transcript">
      {messages.map((m, i) => (
        <li key={m.seq} ref={i === messages.length - 1 ? last : undefined} className={`message message--${m.role}`}>
          <p className="message__meta small muted">
            {LABEL[m.role]} · <Time iso={m.created_at} />
          </p>
          {m.role === 'plane' ? <p className="message__note">{m.content}</p> : <OutcomeText text={m.content} />}
          {i === refusal && refused.length > 0 && (setup ? <WriteValidationReasons reasons={refused} /> : <ValidationReasons reasons={refused} />)}
          {onChoice && i === asked && m.role === 'assistant' && m.choices && m.choices.length > 0 && (
            <div className="message__choices">
              {m.choices.map((choice, n) => (
                <ActionButton key={n} onClick={() => onChoice(choice)}>
                  {choice}
                </ActionButton>
              ))}
            </div>
          )}
        </li>
      ))}
    </ol>
    {unseen && <ActionButton className="chat-jump" onClick={() => { last.current?.scrollIntoView({ block: 'end' }); setUnseen(false); following.current = true }}>↓ Latest message</ActionButton>}
    </>
  )
}

function StatusLine({ turn, cancelling }: { turn: AuthoringLiveTurn | null; cancelling: boolean }) {
  if (cancelling) return <>Cancelling…</>
  if (turn?.state === 'running') return <>Thinking{turn.runner && ` on ${turn.runner.name}`}…</>
  if (turn && !turn.runner_available)
    return (
      <>
        Waiting for a runner. <Link to="/runners">Runners</Link>
      </>
    )
  return <>Starting a turn…</>
}

function DeleteConversation({
  busy,
  blocked,
  onDelete,
}: {
  busy: boolean
  blocked: string | null
  onDelete: () => Promise<boolean>
}) {
  const [confirming, setConfirming] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (confirming) confirm.current?.focus()
  }, [confirming])
  function cancel() {
    setConfirming(false)
    window.requestAnimationFrame(() => trigger.current?.focus())
  }
  if (blocked) {
    return (
      <div className="authoring-delete">
        <ActionButton variant="danger" emphasis="outline" disabled aria-describedby="delete-conversation-blocked">
          Delete conversation
        </ActionButton>
        <p id="delete-conversation-blocked" className="muted">{blocked}</p>
      </div>
    )
  }
  if (!confirming) {
    return (
      <ActionButton ref={trigger} variant="danger" emphasis="outline" disabled={busy} onClick={() => setConfirming(true)}>
        Delete conversation
      </ActionButton>
    )
  }
  return (
    <div className="authoring-delete">
      <p id="delete-conversation-warning">
        This permanently deletes the transcript. Filed GitHub issues, branches and commits remain.
      </p>
      <span className="confirm">
        <ActionButton
          ref={confirm}
          variant="danger"
          pending={busy}
          pendingLabel="Deleting conversation…"
          aria-describedby="delete-conversation-warning"
          onClick={async () => {
            if (await onDelete()) setConfirming(false)
          }}
        >
          Permanently delete conversation
        </ActionButton>
        <ActionButton disabled={busy} onClick={cancel}>
          Keep conversation
        </ActionButton>
      </span>
    </div>
  )
}

/** The line that replaces the composer once the conversation takes no message (S8.7). */
function Closed({ projectId, session, route }: { projectId: string; session: AuthoringSession; route: AuthoringRouteView }) {
  const refs = [...new Set([session.filed?.epic, ...(session.filed?.issues ?? [])].filter((r): r is string => !!r))]
  return (
    <div className="panel authoring-closed">
      {session.state === 'filing' && <p>Autop is {session.kind === 'setup' ? 'writing the files' : 'filing the issues'}; this conversation takes no new messages.</p>}
      {session.state === 'proposed' && <p>Autop proposed the {session.kind === 'setup' ? 'write plan' : 'work'}; this conversation waits for a decision.</p>}
      {session.state === 'filed' && refs.length === 0 && <p>{session.kind === 'setup' ? 'The pull requests are ready.' : 'The issues are filed.'}</p>}
      {session.state === 'filed' && refs.length > 0 && (
        <p>
          Filed as{' '}
          {refs.map((ref, i) => (
            <span key={ref}>
              {i > 0 && ', '}
              <GitHubLink href={targetUrl(ref)}>{targetLabel(ref)}</GitHubLink>
            </span>
          ))}
          .
        </p>
      )}
      {session.state === 'closed' && (
        <>
          <p>This conversation is closed.</p>
          <NewConversation projectId={projectId} route={route} kind={session.kind} label="Start a new conversation" />
        </>
      )}
    </div>
  )
}

export default function AuthoringSessionPage({ id, sid }: { id: string; sid: string }) {
  const { workspaceId, canManage, canManageProject } = useWorkspace()
  const [polling, setPolling] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [text, setText] = useState('')
  // Set by a discard here; the next message clears it.
  const [discarded, setDiscarded] = useState(false)
  const [chosenModel, setModel] = useState<ChatModel | null>(null)
  const action = useAction()
  const deleteAction = useAction()
  const deleting = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  // Polls while a turn is live or the issues are being filed.
  const res = useResource(() => endpoints.authoringSession(workspaceId, id, sid), [workspaceId, id, sid], polling ? 3000 : undefined)
  // The route view comes with the project's list, read once.
  const list = useResource(() => endpoints.authoringSessions(workspaceId, id), [workspaceId, id])
  const s = res.data
  const setup = useResource<SetupFacts | null>(
    () => s?.kind === 'setup' ? endpoints.setupFacts(workspaceId, id) : Promise.resolve(null),
    [workspaceId, id, s?.kind, s?.state],
  )
  // The project, for the board link, once the proposal is filed.
  const project = useResource(() => endpoints.project(workspaceId, id), [workspaceId, id])
  const orgId = project.data?.org.id
  const repositories = useResource(
    () => s?.kind === 'setup' && orgId ? endpoints.orgRepos(workspaceId, orgId) : Promise.resolve([] as Repo[]),
    [workspaceId, orgId, s?.kind],
  )
  const route = list.data?.route
  const choices = choicesOf(route)
  const started = s?.messages.some((message) => message.role === 'person') ?? false
  const model = chosenModel ?? s?.model ?? (started ? '' : defaultChoice(choices))
  const nowLive = s !== undefined && LIVE.has(s.state)
  const polled = nowLive || s?.state === 'filing'
  if (polled !== polling) setPolling(polled)
  if (cancelling && !nowLive) setCancelling(false)
  const writable = s !== undefined && (s.state === 'open' || s.state === 'failed') && !!route
  const busy = action.busy || deleteAction.busy
  const deleteBlocked = nowLive
    ? 'Wait for the active turn to finish or stop before deleting this conversation.'
    : s?.state === 'filing'
      ? s.kind === 'setup'
        ? 'Wait for setup writes to finish before deleting this conversation.'
        : 'Wait for issue filing to finish before deleting this conversation.'
      : null
  const proposal = s?.proposal
  const plan = s?.plan
  const hint =
    s?.messages.length === 0
      ? 'Describe the problem, the outcome you want and which repositories it touches; Autop asks what it cannot infer.'
      : discarded && writable
        ? 'Say what should change and Autop proposes again.'
        : null
  const refused = s?.state === 'open'
    ? s.kind === 'setup' && plan && !plan.discarded ? plan.validation : proposal && !proposal.discarded ? proposal.validation : []
    : []
  const board = project.data ? orgBoardUrl(project.data.org.login, project.data.board.number) : null
  const projectChatsPath = `/projects/${encodeURIComponent(id)}/authoring`
  // When the session first loads (after the route moved focus to the
  // heading), and when a turn this page sent settles; never for a reader.
  const focus = useRef<boolean | null>(null)
  useEffect(() => {
    if (s && route && focus.current === null) focus.current = writable
    if (writable && focus.current) input.current?.focus()
    if (writable) focus.current = false
  }, [s, route, writable])

  async function send(content: string, draft = false) {
    content = content.trim()
    if (!s || !content || !writable || busy) return
    const seq = (s.messages[s.messages.length - 1]?.seq ?? 0) + 1
    const message: AuthoringMessage = { seq, role: 'person', content, choices: null, created_at: new Date().toISOString() }
    // Shown at once and the state kept until the plane answers, so no poll
    // starts first; restored when refused. A choice leaves the draft alone.
    const shown = { ...s, title: s.title || content.slice(0, 80), messages: [...s.messages, message] }
    res.setData(shown)
    if (draft) setText('')
    setDiscarded(false)
    const sent = await action.run(() => endpoints.postAuthoringMessage(workspaceId, id, sid, content, model || undefined))
    if (sent) focus.current = true
    res.setData(sent ? { ...shown, state: 'turn_queued' } : s)
    if (!sent && draft) {
      setText(content)
      requestAnimationFrame(() => input.current?.focus())
    }
    res.reload()
  }
  // Retry: the queued state shows at once, so it cannot repeat.
  async function act(call: (w: string, p: string, s: string) => Promise<unknown>, state: AuthoringState) {
    if (s && !busy && (await action.run(() => call(workspaceId, id, sid)))) {
      focus.current = state === 'turn_queued'
      if (state === 'turn_queued') setModel(null)
      res.setData({ ...s, state })
      res.reload()
    }
  }
  // Confirm and discard answer with the session: shown at once, then re-read.
  async function decide(call: typeof endpoints.confirmAuthoring, discard: boolean) {
    if (!s || busy) return false
    const next = await action.run(() => call(workspaceId, id, sid))
    if (next) {
      // After a discard the composer takes the next message, with a hint.
      focus.current = discard
      setDiscarded(discard)
      res.setData({ ...s, ...next })
    }
    res.reload()
    return !!next
  }
  async function remove(): Promise<boolean> {
    if (!s || busy || deleting.current) return false
    deleting.current = true
    const deleted = await deleteAction.run(async () => {
      await endpoints.deleteAuthoring(workspaceId, id, sid)
      return true
    })
    deleting.current = false
    if (!deleted) return false
    navigate(canManage ? `/chat?project=${encodeURIComponent(id)}` : projectChatsPath)
    return true
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    void send(text, true)
  }
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
  }

  const notFound = !s && res.error instanceof ApiError && res.error.status === 404
  return (
    <>
      <PageHeader
        title={!s ? 'Conversation' : s.title || 'Untitled conversation'}
        subtitle={<>{project.data && <Link to={`/projects/${encodeURIComponent(id)}`}>{project.data.name}</Link>}{s && <> · <Badge value={s.state} label={stateLabel(s.state, s.kind, s.live_turn)} /></>}</>}
        back={canManage ? { to: '/chat', label: 'Chat' } : { to: projectChatsPath, label: 'Chats' }}
        actions={canManageProject && s && (DELETABLE.has(s.state) || deleteBlocked) && (
          <OverflowMenu label="Conversation actions">
            <DeleteConversation busy={busy} blocked={deleteBlocked} onDelete={remove} />
          </OverflowMenu>
        )}
      />
      <FormError error={deleteAction.error} />
      {notFound ? (
        <Empty title="Conversation not found">
          <p className="muted">It is not among this project's conversations.</p>
        </Empty>
      ) : res.error && !s ? (
        <ErrorPanel error={res.error} onRetry={res.reload} />
      ) : !s || !list.data ? (
        list.error ? <ErrorPanel error={list.error} onRetry={list.reload} /> : <Loading />
      ) : (
        <div className="authoring-session">
          <div className="chat-scroll" tabIndex={0} role="region" aria-label="Conversation">
          {s.kind === 'setup' && <SetupChecklist facts={setup.data ?? undefined} error={setup.error} onRetry={setup.reload} />}
          <Transcript messages={s.messages} onChoice={writable ? (c) => void send(c) : undefined} refused={refused} setup={s.kind === 'setup'} />
          {!!res.error && <ErrorPanel error={res.error} onRetry={res.reload} />}
          {CARD.has(s.state) && s.kind === 'authoring' && s.proposal && (
            <ProposalCard
              session={s}
              board={board}
              busy={busy}
              error={action.error}
              onConfirm={() => decide(endpoints.confirmAuthoring, false)}
              onDiscard={() => decide(endpoints.discardAuthoring, true)}
            />
          )}
          {CARD.has(s.state) && s.kind === 'setup' && s.plan && !s.plan.discarded && (
            <WritePlanCard
              session={s}
              facts={setup.data ?? undefined}
              factsError={setup.error}
              repositories={repositories.data}
              controlRepositoryId={project.data?.control_repo_id}
              busy={action.busy}
              error={action.error}
              onConfirm={() => decide(endpoints.confirmAuthoring, false)}
              onDiscard={() => decide(endpoints.discardAuthoring, true)}
            />
          )}
          {!writable && !nowLive && <Closed projectId={id} session={s} route={list.data.route} />}
          </div>
          {nowLive && <div className="chat-thinking" role="status"><span className="typing-dots" aria-hidden="true"><i /><i /><i /></span><StatusLine turn={s.live_turn} cancelling={cancelling} /></div>}
          {(writable || nowLive) && (
            <form className="composer" onSubmit={submit}>
              {hint && (
                <p id="authoring-hint" className="muted">
                  {hint}
                </p>
              )}
              {s.state === 'failed' && (
                <p className="composer__status">
                  The last turn failed.{' '}
                  <ActionButton disabled={busy} onClick={() => void act(endpoints.retryAuthoring, 'turn_queued')}>
                    Retry last message
                  </ActionButton>
                </p>
              )}
              <div className="composer__input">
                <label htmlFor="authoring-message" className="visually-hidden">Message</label>
                <textarea
                  ref={input}
                  id="authoring-message"
                  rows={2}
                  value={text}
                  disabled={!writable || busy}
                  placeholder="Message Autop…"
                  aria-describedby={hint ? 'authoring-hint' : undefined}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={onKey}
                />
                {!started && writable && choices.length > 0 && <div className="composer__actions">
                  <ModelPicker value={model} choices={choices} onChange={setModel} disabled={!writable || busy} />
                </div>}
                {nowLive ? <ActionButton className="chat-stop" disabled={cancelling || busy} onClick={async () => {
                  const cancel = await action.run(() => endpoints.cancelAuthoring(workspaceId, id, sid))
                  if (cancel) setCancelling(true)
                  res.reload()
                }} aria-label="Stop response"><span aria-hidden="true">■</span></ActionButton> : <ActionButton htmlType="submit" variant="primary" className="chat-send" aria-label="Send" disabled={!writable || busy || !text.trim()}>
                  <span aria-hidden="true">↑</span>
                </ActionButton>}
              </div>
              <FormError error={action.error} />
            </form>
          )}
        </div>
      )}
    </>
  )
}
