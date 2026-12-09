import { type FormEvent, useEffect, useRef, useState } from 'react'

import { ApiError, describeError } from '../api/client'
import { endpoints } from '../api/endpoints'
import {
  AUDIT_SEVERITIES,
  type AuditOutcome,
  type JobDetail,
  type Project,
  type ProjectPatch,
  type Repo,
  TERMINAL_STATES,
} from '../api/types'
import { ExternalLink } from '../components/ExternalLink'
import { Link } from '../components/Link'
import { ActionButton } from '../components/ActionButton'
import { NativeSelectField } from '../components/NativeSelectField'
import { ProjectDanger } from '../components/ProjectDanger'
import { ProjectStatusPanel } from '../components/ProjectStatus'
import { Badge, DateTime, ErrorPanel, FormError, GitHubLink, Loading } from '../components/ui'
import { APP_SLUGS, GITHUB_WEB } from '../config'
import { orgBoardUrl } from '../lib/format'
import { parsePositiveInteger, POSITIVE_INTEGER_ERROR } from '../lib/positiveInteger'
import { navigate, type NavigationAttempt, registerNavigationBlocker } from '../lib/router'
import { useAction } from '../lib/useAction'
import { useWorkspace } from '../lib/session'
import { usePlaneClock } from '../lib/usePlaneClock'
import { useResource } from '../lib/useResource'
import { useProject } from '../lib/project'
import { ProjectFacts } from './ProjectFacts'

// The plane-owned keys of a projects.json schema-v2 entry (decision D43). The
// server validates strictly and answers 422 with every problem.
const CONFIG_KEYS = [
  'agents',
  'automerge',
  'review',
  'review_ci',
  'scheduler',
  'limits',
  'question_mentions',
  'issue_assignees',
  'obligatory_reviewers',
  'prompt_appends',
  'implement_timeout_seconds',
  'branches',
  'apply_suggestions',
  'source_of_truth',
  'git_identity',
  'audit',
  'read_repos',
  'runner_requires',
]

const AUDIT = 'project_audit'

function FocusedFormError({ error, label }: { error: unknown; label: string }) {
  const summary = useRef<HTMLDivElement>(null)
  useEffect(() => { if (error) summary.current?.focus() }, [error])
  if (!error) return null
  return (
    <div ref={summary} className="task-form__summary" tabIndex={-1} aria-label={label}>
      <FormError error={error} />
    </div>
  )
}

/** The severity counts of the audit's latest attempt, when it reported them. */
function auditCounts(job: JobDetail): AuditOutcome['counts'] | null {
  const counts = (job.attempts.at(-1)?.outcome as AuditOutcome | null | undefined)?.counts
  if (typeof counts !== 'object' || counts === null) return null
  return AUDIT_SEVERITIES.every((s) => Number.isInteger(counts[s]) && counts[s] >= 0) ? counts : null
}

/** The latest project audit and the action that runs another (spec 035 US7).
 * Filed findings are the job's completed `audit_file` actions: each one filed
 * an issue or found it already on file. */
function AuditPanel({ project, onProject }: { project: Project; onProject: (p: Project) => void }) {
  const { workspaceId } = useWorkspace()
  // Refresh every 10 seconds while the latest audit is live.
  const [polling, setPolling] = useState(false)
  const latest = useResource(
    async () => {
      const [job] = await endpoints.jobs(workspaceId, { project_id: project.id, kind: AUDIT, limit: 1 })
      return job ? endpoints.job(workspaceId, job.id) : null
    },
    [workspaceId, project.id],
    polling ? 10_000 : undefined,
  )
  const action = useAction()
  const job = latest.data ?? null
  const now = usePlaneClock(job?.timing?.as_of)
  const live = job !== null && !TERMINAL_STATES.includes(job.state)
  if (latest.data !== undefined && polling !== live) setPolling(live)
  const blocked = live
    ? 'An audit is running.'
    : project.status === 'paused'
      ? 'Resume the project to run an audit.'
      : null
  const counts = job ? auditCounts(job) : null
  const filed = job ? job.actions.filter((a) => a.kind === 'audit_file' && a.state === 'done').length : 0

  async function run() {
    const created = await action.run(() => endpoints.createJob(workspaceId, project.id, { kind: AUDIT }))
    if (created) navigate(`/jobs/${created.id}`)
    // Refused (an audit started elsewhere, the project paused): show why now.
    // The project is refetched quietly: a failure must not replace the page
    // (and its unsaved edits) with an error.
    else {
      latest.reload()
      endpoints.project(workspaceId, project.id).then(onProject, () => undefined)
    }
  }

  return (
    <section className="panel panel--form" aria-labelledby="audit">
      <div className="panel__header">
        <h2 id="audit">Project audit</h2>
        <button
          type="button"
          className="btn btn--primary"
          disabled={action.busy || latest.data === undefined || blocked !== null}
          aria-describedby={blocked ? 'audit-blocked' : undefined}
          onClick={run}
        >
          Run audit
        </button>
      </div>
      {latest.error && latest.data === undefined ? (
        <ErrorPanel error={latest.error} onRetry={latest.reload} />
      ) : latest.data === undefined ? (
        <Loading />
      ) : job === null ? (
        <p className="muted">No audit has run yet.</p>
      ) : (
        <dl className="facts facts--compact" data-testid="audit-latest">
          <div className="facts__row">
            <dt>State</dt>
            <dd>
              <Badge value={job.state} />
            </dd>
          </div>
          <div className="facts__row">
            <dt>Finished</dt>
            <dd>{live ? 'Not finished' : <DateTime iso={job.timing?.ended_at} now={now} />}</dd>
          </div>
          <div className="facts__row">
            <dt>Findings</dt>
            <dd data-testid="audit-counts">
              {counts ? (
                AUDIT_SEVERITIES.map((s) => `${s} ${counts[s]}`).join(' · ')
              ) : (
                <span className="muted">none reported</span>
              )}
            </dd>
          </div>
          <div className="facts__row">
            <dt>Issues</dt>
            <dd data-testid="audit-filed">
              {filed} {filed === 1 ? 'finding' : 'findings'} filed or already on file
            </dd>
          </div>
          <div className="facts__row">
            <dt>Job</dt>
            <dd>
              <Link to={`/jobs/${job.id}`}>Open the audit job</Link>
            </dd>
          </div>
        </dl>
      )}
      {blocked && (
        <p id="audit-blocked" className="muted">
          {blocked}
        </p>
      )}
      <FormError error={action.error} />
    </section>
  )
}

function DetailsForm({
  project,
  repos,
  onSaved,
  onDirtyChange,
}: {
  project: Project
  repos: Repo[]
  onSaved: (p: Project) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const { workspaceId } = useWorkspace()
  const [name, setName] = useState(project.name)
  const [board, setBoard] = useState(String(project.board.number))
  const [controlId, setControlId] = useState(project.control_repo_id)
  const [repoIds, setRepoIds] = useState<number[]>(project.repo_ids)
  const [saved, setSaved] = useState(false)
  const action = useAction()
  const covered = repos.filter((r) => r.covered && !r.archived)
  const boardNumber = parsePositiveInteger(board)
  const boardValid = boardNumber !== null
  const sortedRepoIds = [...repoIds].sort((a, b) => a - b)
  const sortedProjectRepoIds = [...project.repo_ids].sort((a, b) => a - b)
  const dirty =
    name !== project.name ||
    board !== String(project.board.number) ||
    controlId !== project.control_repo_id ||
    sortedRepoIds.join(',') !== sortedProjectRepoIds.join(',')

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    if (boardNumber === null) return
    const patch: ProjectPatch = {}
    if (name.trim() !== project.name) patch.name = name.trim()
    if (boardNumber !== project.board.number) patch.board_number = boardNumber
    if (controlId !== project.control_repo_id) patch.control_repo_id = controlId
    if (sortedRepoIds.join(',') !== sortedProjectRepoIds.join(',')) patch.repo_ids = sortedRepoIds
    if (Object.keys(patch).length === 0) return
    const updated = await action.run(() => endpoints.patchProject(workspaceId, project.id, patch))
    if (updated) {
      setName(updated.name)
      setBoard(String(updated.board.number))
      setControlId(updated.control_repo_id)
      setRepoIds(updated.repo_ids)
      onSaved(updated)
      setSaved(true)
    }
  }

  return (
    <form className="panel form project-task-form" onSubmit={submit} aria-labelledby="general">
      <h2 id="general">General</h2>
      <div className="field">
        <label htmlFor="s-name">Project name</label>
        <input id="s-name" value={name} maxLength={100} disabled={action.busy} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field field--narrow">
        <label htmlFor="s-board">Board number</label>
        <input
          id="s-board"
          disabled={action.busy}
          inputMode="numeric"
          value={board}
          aria-invalid={!boardValid}
          aria-describedby={boardValid ? 's-board-help' : 's-board-help s-board-error'}
          onChange={(e) => setBoard(e.target.value)}
        />
        <p id="s-board-help" className="help">The number in the organisation board URL.</p>
        {!boardValid && (
          <p id="s-board-error" className="form-error">
            {POSITIVE_INTEGER_ERROR}
          </p>
        )}
      </div>
      <NativeSelectField
        id="s-control"
        disabled={action.busy}
        label="Control repository"
        fieldClassName="field"
        value={controlId}
        onChange={(e) => setControlId(Number(e.target.value))}
      >
        {covered.map((r) => (
          <option key={r.id} value={r.id}>
            {r.full_name}
          </option>
        ))}
        {!covered.some((r) => r.id === controlId) && <option value={controlId}>repository {controlId}</option>}
      </NativeSelectField>
      <fieldset className="field" disabled={action.busy}>
        <legend>Repositories</legend>
        <div className="choices">
          {covered.map((r) => (
            <label key={r.id} className="choice">
              <input
                type="checkbox"
                checked={repoIds.includes(r.id)}
                onChange={() =>
                  setRepoIds((ids) => (ids.includes(r.id) ? ids.filter((x) => x !== r.id) : [...ids, r.id]))
                }
              />
              <span>{r.full_name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <FocusedFormError error={action.error} label="Project details errors" />
      {saved && (
        <p role="status" className="ok-text">
          Saved.
        </p>
      )}
      <div className="form__actions">
        <ActionButton htmlType="submit" variant="primary" pending={action.busy} pendingLabel="Saving details…"
          disabled={!boardValid || repoIds.length === 0}>
          Save details
        </ActionButton>
      </div>
    </form>
  )
}

// A refusal shown inside the Board panel with the server's own message: a 404
// is not a missing page and a 502/503 is not the shell's concern here (S5.4).
function BoardError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null
  const refusal = error instanceof ApiError && error.kind !== 'network' ? error : null
  return (
    <div className="form-error" role="alert">
      <p>{refusal ? refusal.message : describeError(error)}</p>
      {refusal && refusal.problems.length > 1 && (
        <ul>
          {refusal.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

// Whether the board has the Status options and the Priority field Autop needs,
// with a one-click repair that adds only what is missing.
function BoardPanel({ project }: { project: Project }) {
  const { workspaceId } = useWorkspace()
  const health = useResource(
    () => endpoints.boardHealth(workspaceId, project.id),
    [workspaceId, project.id, project.board.number],
  )
  const [done, setDone] = useState<string | null>(null)
  const action = useAction()
  const h = health.data
  const missing = h ? Object.entries(h.fields).filter(([, f]) => !f.present || f.missing.length > 0) : []

  async function repair() {
    setDone(null)
    const result = await action.run(() => endpoints.repairBoard(workspaceId, project.id))
    if (result) {
      setDone(result.added.length > 0 ? `Added: ${result.added.join('; ')}` : (result.note ?? 'Nothing to repair.'))
      health.reload()
    }
  }

  return (
    <section className="panel form panel--form" aria-labelledby="board-connection">
      <h2 id="board-connection">Board connection</h2>
      <p>
        <GitHubLink href={orgBoardUrl(project.org.login, project.board.number)}>
          {project.org.login} board #{project.board.number}
        </GitHubLink>
      </p>
      {health.error ? (
        <BoardError error={health.error} onRetry={health.reload} />
      ) : !h ? (
        <Loading />
      ) : h.ready && !h.closed ? (
        <p className="ok-text">Ready: every field Autop needs is present.</p>
      ) : (
        <>
          {h.closed && (
            <p className="form-error">The board is closed on GitHub; reopen it so Autop can use it.</p>
          )}
          {missing.length > 0 && (
            <ul>
              {missing.map(([name, f]) => (
                <li key={name}>
                  {f.present
                    ? `${name}: missing ${f.missing.join(', ')}`
                    : `${name}: field missing${f.missing.length > 0 ? ` (${f.missing.join(', ')})` : ''}`}
                </li>
              ))}
            </ul>
          )}
          {/* The API refuses to repair a closed board. */}
          {!h.closed && (
            <div className="form__actions">
              <button
                type="button"
                className="btn btn--primary"
                disabled={action.busy || health.loading}
                onClick={repair}
              >
                Repair board
              </button>
            </div>
          )}
        </>
      )}
      {done && (
        <p role="status" className="ok-text">
          {done}
        </p>
      )}
      <BoardError error={action.error} />
    </section>
  )
}

// The configured commit author, or null for the Autop Coder bot (decision F027-1).
function storedIdentity(config: Project['config']): { name: string; email: string } | null {
  const value = config?.git_identity as { name?: unknown; email?: unknown } | undefined
  return value && typeof value.name === 'string' && typeof value.email === 'string'
    ? { name: value.name, email: value.email }
    : null
}

type ConfigKind = 'identity' | 'config'

type PendingConfigSave = { kind: ConfigKind; save: () => Promise<Project | undefined> }

// Requests one whole-configuration save. The page coordinates dirty siblings
// and owns the single in-flight request.
type SaveConfig = (kind: ConfigKind, save: () => Promise<Project | undefined>) => void

interface ConfigPanelProps {
  project: Project
  locked: boolean
  editingLocked: boolean
  saveConfig: SaveConfig
  onDirtyChange: (dirty: boolean) => void
  savedMessage?: string
}

function IdentityForm({ project, locked, editingLocked, saveConfig, onDirtyChange, savedMessage }: ConfigPanelProps) {
  const { workspaceId } = useWorkspace()
  const stored = storedIdentity(project.config)
  const [custom, setCustom] = useState(stored !== null)
  const [name, setName] = useState(stored?.name ?? '')
  const [email, setEmail] = useState(stored?.email ?? '')
  const action = useAction()
  const blank = custom && (name.trim() === '' || email.trim() === '')

  function reportDirty(nextCustom: boolean, nextName = name, nextEmail = email) {
    onDirtyChange(
      nextCustom !== (stored !== null) ||
        (nextCustom && (nextName !== (stored?.name ?? '') || nextEmail !== (stored?.email ?? ''))),
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    // Only git_identity changes; every other key goes back as the server holds it.
    const config: Record<string, unknown> = { ...project.config }
    delete config.git_identity
    if (custom) config.git_identity = { name: name.trim(), email: email.trim() }
    saveConfig('identity', () =>
      action.run(() => endpoints.patchProject(workspaceId, project.id, { config })),
    )
  }

  return (
    <form className="panel form project-task-form" onSubmit={submit} aria-labelledby="identity-automation" noValidate>
      <h2 id="identity-automation">Commit identity and automation</h2>
      <p className="muted">
        Every commit Autop makes for this project is authored and committed as the identity chosen here; by
        default that is the Autop Coder bot,{' '}
        <ExternalLink href={`${GITHUB_WEB}/apps/${APP_SLUGS.coder}`}>
          <code>autop-coder[bot]</code>
        </ExternalLink>
        .
      </p>
      <fieldset className="field">
        <legend>Author</legend>
        <div className="choices">
          <label className="choice">
            <input
              type="radio"
              name="identity"
              checked={!custom}
              disabled={editingLocked}
              onChange={() => {
                setCustom(false)
                reportDirty(false)
              }}
            />
            <span>
              Autop Coder (default) <code className="muted">autop-coder[bot]</code>
            </span>
          </label>
          <label className="choice">
            <input
              type="radio"
              name="identity"
              checked={custom}
              disabled={editingLocked}
              onChange={() => {
                setCustom(true)
                reportDirty(true)
              }}
            />
            <span>Custom</span>
          </label>
        </div>
      </fieldset>
      {custom && (
        <>
          <div className="field">
            <label htmlFor="identity-name">Name</label>
            <input
              id="identity-name"
              value={name}
              maxLength={100}
              required
              disabled={editingLocked}
              onChange={(e) => {
                setName(e.target.value)
                reportDirty(custom, e.target.value)
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="identity-email">Email</label>
            <input
              id="identity-email"
              type="email"
              value={email}
              maxLength={200}
              required
              disabled={editingLocked}
              onChange={(e) => {
                setEmail(e.target.value)
                reportDirty(custom, name, e.target.value)
              }}
            />
          </div>
        </>
      )}
      <FocusedFormError error={action.error} label="Commit identity errors" />
      {savedMessage && (
        <p role="status" className="ok-text">
          {savedMessage}
        </p>
      )}
      <div className="form__actions">
        <ActionButton htmlType="submit" variant="primary" pending={action.busy} pendingLabel="Saving identity…"
          disabled={locked || blank}>
          Save commit identity
        </ActionButton>
      </div>
    </form>
  )
}

function ConfigForm({ project, locked, editingLocked, saveConfig, onDirtyChange, savedMessage }: ConfigPanelProps) {
  const { workspaceId } = useWorkspace()
  const initial = JSON.stringify(project.config ?? {}, null, 2)
  const [text, setText] = useState(initial)
  const [parseError, setParseError] = useState<string | null>(null)
  const [parseErrorAttempt, setParseErrorAttempt] = useState(0)
  const parseErrorSummary = useRef<HTMLParagraphElement>(null)
  const action = useAction()

  useEffect(() => { if (parseError) parseErrorSummary.current?.focus() }, [parseError, parseErrorAttempt])

  function reportParseError(message: string) {
    setParseError(message)
    setParseErrorAttempt((attempt) => attempt + 1)
  }

  function parse(): Record<string, unknown> | null {
    try {
      const value: unknown = JSON.parse(text)
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        reportParseError('The configuration must be a JSON object.')
        return null
      }
      setParseError(null)
      return value as Record<string, unknown>
    } catch (error) {
      reportParseError(`Not valid JSON: ${(error as Error).message}`)
      return null
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const config = parse()
    if (!config) return
    saveConfig('config', () =>
      action.run(() => endpoints.patchProject(workspaceId, project.id, { config })),
    )
  }

  function replaceText(value: string) {
    setText(value)
    onDirtyChange(value !== initial)
  }

  return (
    <form className="panel form project-task-form" onSubmit={submit} aria-labelledby="advanced-configuration">
      <h2 id="advanced-configuration">Advanced configuration</h2>
      <p id="config-json-help" className="muted">
        The project's agent routing, automerge, review and scheduler settings, in the
        <code> projects.json</code> schema-v2 shape. Version {project.config_version}. Allowed keys:{' '}
        {CONFIG_KEYS.map((k, i) => (
          <span key={k}>
            {i > 0 && ', '}
            <code>{k}</code>
          </span>
        ))}
        . Keys starting with <code>_</code> are notes. Never put credentials here.
      </p>
      <div className="field">
        <label htmlFor="config-json">Configuration (JSON)</label>
        <textarea
          id="config-json"
          className="code-input"
          spellCheck={false}
          rows={16}
          value={text}
          aria-invalid={parseError !== null}
          aria-describedby={parseError ? 'config-json-help config-parse-error' : 'config-json-help'}
          disabled={editingLocked}
          onChange={(e) => replaceText(e.target.value)}
        />
      </div>
      {parseError && (
        <p ref={parseErrorSummary} id="config-parse-error" className="form-error task-form__summary"
          role="alert" tabIndex={-1}>
          {parseError}
        </p>
      )}
      <FocusedFormError error={action.error} label="Configuration errors" />
      {savedMessage && (
        <p role="status" className="ok-text">
          {savedMessage}
        </p>
      )}
      <div className="form__actions">
        <ActionButton
          disabled={editingLocked}
          onClick={() => {
            const parsed = parse()
            if (parsed) replaceText(JSON.stringify(parsed, null, 2))
          }}
        >
          Format
        </ActionButton>
        <ActionButton disabled={editingLocked} onClick={() => replaceText(initial)}>
          Revert
        </ActionButton>
        <ActionButton htmlType="submit" variant="primary" pending={action.busy}
          pendingLabel="Saving configuration…" disabled={locked}>
          Save configuration
        </ActionButton>
      </div>
    </form>
  )
}

type SettingsSection = 'settings' | 'advanced'

function ProjectSettingsResource({ id, section }: { id: string; section: SettingsSection }) {
  const { workspaceId } = useWorkspace()
  const project = useProject()
  const [remounts, setRemounts] = useState({ identity: 0, config: 0 })
  const [dirty, setDirty] = useState({ identity: false, config: false })
  const [detailsDirty, setDetailsDirty] = useState(false)
  const dirtyRef = useRef(dirty)
  const pendingSave = useRef<PendingConfigSave | null>(null)
  const [siblingWarning, setSiblingWarning] = useState<PendingConfigSave | null>(null)
  const [serverVersion, setServerVersion] = useState<number | null>(null)
  const serverVersionRef = useRef<number | null>(null)
  const configVersionFence = useRef(0)
  const [reloadArmed, setReloadArmed] = useState(false)
  const [saved, setSaved] = useState<{ kind: ConfigKind; message: string } | null>(null)
  const warningFocus = useRef<HTMLButtonElement>(null)
  const reloadFocus = useRef<HTMLButtonElement>(null)
  const configSaving = useRef(false)
  const [configLocked, setConfigLocked] = useState(false)
  const reloadAction = useAction()
  const blockedAttempt = useRef<NavigationAttempt | null>(null)
  const [navigationWarning, setNavigationWarning] = useState(false)
  const [departureNotice, setDepartureNotice] = useState<string | null>(null)
  const navigationFocus = useRef<HTMLButtonElement>(null)

  useEffect(() => { configVersionFence.current = 0 }, [workspaceId, id])
  useEffect(() => {
    if (project.data?.id === id) {
      configVersionFence.current = Math.max(configVersionFence.current, project.data.config_version)
    }
  }, [id, project.data])

  useEffect(() => { dirtyRef.current = dirty }, [dirty])
  useEffect(() => { if (siblingWarning) warningFocus.current?.focus() }, [siblingWarning])
  useEffect(() => { if (serverVersion !== null) reloadFocus.current?.focus() }, [serverVersion, reloadArmed])
  useEffect(() => { if (navigationWarning) navigationFocus.current?.focus() }, [navigationWarning])
  useEffect(() => {
    if (!detailsDirty && !dirty.identity && !dirty.config && !configLocked) return
    return registerNavigationBlocker(
      (attempt) => {
        // These sibling tabs share mounted drafts; moving between them loses nothing.
        const destination = new URL(attempt.to, window.location.origin).pathname
        const root = `/projects/${encodeURIComponent(id)}`
        if (destination === `${root}/settings` || destination === `${root}/advanced`) {
          blockedAttempt.current = null
          setNavigationWarning(false)
          setDepartureNotice(null)
          attempt.proceed()
          return
        }
        if (configSaving.current) {
          setDepartureNotice('Saving settings. Wait for the save to finish before leaving this page.')
          return
        }
        if (blockedAttempt.current) return
        blockedAttempt.current = attempt
        setDepartureNotice(null)
        setNavigationWarning(true)
      },
      () => {
        blockedAttempt.current = null
        setDetailsDirty(false)
        dirtyRef.current = { identity: false, config: false }
        setDirty({ identity: false, config: false })
        setRemounts((current) => ({ identity: current.identity + 1, config: current.config + 1 }))
        setNavigationWarning(false)
        setDepartureNotice(null)
      },
    )
  }, [id, configLocked, detailsDirty, dirty.config, dirty.identity])
  useEffect(() => {
    if (!detailsDirty && !dirty.identity && !dirty.config && !configLocked) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [configLocked, detailsDirty, dirty.config, dirty.identity])

  function clearPendingSave() {
    pendingSave.current = null
    setSiblingWarning(null)
  }

  function setPanelDirty(kind: ConfigKind, value: boolean) {
    clearPendingSave()
    setSaved(null)
    setDirty((current) => {
      if (current[kind] === value) return current
      const next = { ...current, [kind]: value }
      dirtyRef.current = next
      return next
    })
  }

  function acceptProject(updated: Project, message?: { kind: ConfigKind; discarded: ConfigKind | null }): boolean {
    const responseFence = Math.max(configVersionFence.current, serverVersionRef.current ?? 0)
    if (updated.config_version < responseFence) return false
    configVersionFence.current = updated.config_version
    clearPendingSave()
    project.setData(updated)
    dirtyRef.current = { identity: false, config: false }
    setDirty({ identity: false, config: false })
    setRemounts((current) => ({ identity: current.identity + 1, config: current.config + 1 }))
    serverVersionRef.current = null
    setServerVersion(null)
    setReloadArmed(false)
    if (message) {
      const discarded = message.discarded === 'identity' ? 'commit identity' : 'Configuration'
      const prefix = message.discarded ? `Discarded unsaved ${discarded} edits. ` : ''
      setSaved({
        kind: message.kind,
        message:
          message.kind === 'identity'
            ? `${prefix}Saved.`
            : `${prefix}Saved as version ${updated.config_version}.`,
      })
    }
    return true
  }

  function receiveProject(updated: Project) {
    const current = project.data
    if (updated.config_version < configVersionFence.current) return
    configVersionFence.current = updated.config_version
    if (current && updated.config_version > current.config_version && (dirtyRef.current.identity || dirtyRef.current.config)) {
      clearPendingSave()
      serverVersionRef.current = Math.max(serverVersionRef.current ?? 0, updated.config_version)
      setServerVersion(serverVersionRef.current)
      setSaved(null)
      return
    }
    const configChanged = current?.config_version !== updated.config_version
    project.setData(updated)
    if (configChanged) {
      dirtyRef.current = { identity: false, config: false }
      setDirty({ identity: false, config: false })
      setRemounts((value) => ({ identity: value.identity + 1, config: value.config + 1 }))
    }
  }

  async function runConfigSave(request: PendingConfigSave, discarded: ConfigKind | null) {
    if (configSaving.current) return undefined
    clearPendingSave()
    configSaving.current = true
    setConfigLocked(true)
    try {
      const updated = await request.save()
      if (updated) acceptProject(updated, { kind: request.kind, discarded })
      return updated
    } finally {
      configSaving.current = false
      setConfigLocked(false)
      setDepartureNotice(null)
    }
  }

  const saveConfig: SaveConfig = (kind, save) => {
    if (configSaving.current || serverVersion !== null) return
    const sibling: ConfigKind = kind === 'identity' ? 'config' : 'identity'
    const request = { kind, save }
    if (dirtyRef.current[sibling]) {
      pendingSave.current = request
      setSiblingWarning(request)
      return
    }
    void runConfigSave(request, null)
  }

  function stayWithSiblingDraft() {
    clearPendingSave()
  }

  function discardSiblingAndSave() {
    const request = pendingSave.current
    if (!request) return
    const sibling: ConfigKind = request.kind === 'identity' ? 'config' : 'identity'
    clearPendingSave()
    void runConfigSave(request, sibling)
  }

  async function discardDraftsAndReload() {
    const updated = await reloadAction.run(() => endpoints.project(workspaceId, id))
    if (updated && acceptProject(updated)) {
      setSaved({ kind: 'config', message: 'Discarded unsaved configuration drafts and loaded current settings.' })
    }
  }

  function stayOnSettings() {
    blockedAttempt.current = null
    setNavigationWarning(false)
  }

  function discardDraftsAndLeave() {
    if (configSaving.current) {
      setDepartureNotice('Saving settings. Wait for the save to finish before leaving this page.')
      return
    }
    const attempt = blockedAttempt.current
    blockedAttempt.current = null
    setNavigationWarning(false)
    attempt?.proceed()
  }
  const orgId = project.data?.org.id
  const repos = useResource(
    () => (orgId ? endpoints.orgRepos(workspaceId, orgId) : Promise.resolve([] as Repo[])),
    [workspaceId, orgId],
  )
  if (project.error) return <ErrorPanel error={project.error} onRetry={project.reload} />
  if (!project.data) return <Loading />
  return (
    <>
      {departureNotice && <p role="status" className="panel panel--notice">{departureNotice}</p>}
      {navigationWarning && (
        <section className="panel panel--notice" role="alert" aria-labelledby="leave-settings-warning">
          <h2 id="leave-settings-warning">Discard unsaved settings?</h2>
          <p>Your local settings drafts will be lost if you leave this page.</p>
          <div className="form__actions">
            <ActionButton ref={navigationFocus} size="large" onClick={stayOnSettings}>
              Stay
            </ActionButton>
            <ActionButton size="large" variant="primary" onClick={discardDraftsAndLeave}>
              Discard and leave
            </ActionButton>
          </div>
        </section>
      )}
      <div className="project-settings-group" hidden={section !== 'settings'}>
        {section === 'settings' && <ProjectFacts project={project.data} repos={repos.data ?? []} />}
        {repos.data ? (
          <DetailsForm
            project={project.data}
            repos={repos.data}
            onSaved={receiveProject}
            onDirtyChange={setDetailsDirty}
          />
        ) : repos.error ? (
          <ErrorPanel error={repos.error} onRetry={repos.reload} />
        ) : (
          <Loading />
        )}
        <AuditPanel project={project.data} onProject={receiveProject} />
        <BoardPanel key={project.data.board.number} project={project.data} />
      </div>
      {serverVersion !== null && (
        <section className="panel panel--notice" role="alert" aria-labelledby="config-version-warning">
          <h2 id="config-version-warning">Configuration changed on the server</h2>
          <p>
            Version {serverVersion} is available. Your unsaved {dirty.identity && dirty.config ? 'commit identity and configuration drafts are' : dirty.identity ? 'commit identity draft is' : 'configuration draft is'} still here, but cannot be saved over newer settings.
          </p>
          {reloadArmed ? (
            <>
              <p>Discard both local drafts and refetch the current project?</p>
              <div className="form__actions">
                <ActionButton ref={reloadFocus} size="large" disabled={reloadAction.busy} onClick={() => setReloadArmed(false)}>
                  Stay
                </ActionButton>
                <ActionButton size="large" variant="primary" pending={reloadAction.busy}
                  pendingLabel="Reloading settings…" onClick={() => void discardDraftsAndReload()}>
                  Discard drafts and reload
                </ActionButton>
              </div>
            </>
          ) : (
            <div className="form__actions">
              <ActionButton ref={reloadFocus} size="large"
                onClick={() => setSaved({ kind: 'config', message: 'Kept local drafts. Reload current settings before saving.' })}>
                Stay
              </ActionButton>
              <ActionButton size="large" variant="primary" onClick={() => setReloadArmed(true)}>
                Reload current settings
              </ActionButton>
            </div>
          )}
          <FormError error={reloadAction.error} />
        </section>
      )}
      {siblingWarning && (
        <section className="panel panel--notice" role="alert" aria-labelledby="dirty-sibling-warning">
          <h2 id="dirty-sibling-warning">
            {siblingWarning.kind === 'identity' ? 'Configuration' : 'Commit identity'} has unsaved edits
          </h2>
          <p>
            Saving {siblingWarning.kind === 'identity' ? 'commit identity' : 'Configuration'} would replace those edits
            with the saved server response.
          </p>
          <div className="form__actions">
            <ActionButton ref={warningFocus} size="large" onClick={stayWithSiblingDraft}>
              Stay
            </ActionButton>
            <ActionButton size="large" variant="primary" onClick={discardSiblingAndSave}>
              Discard {siblingWarning.kind === 'identity' ? 'Configuration' : 'commit identity'} edits and save
            </ActionButton>
          </div>
        </section>
      )}
      <div className="project-settings-group" hidden={section !== 'settings'}>
        <IdentityForm
          key={`identity-${remounts.identity}`}
          project={project.data}
          locked={configLocked || serverVersion !== null}
          editingLocked={configLocked || reloadAction.busy}
          saveConfig={saveConfig}
          onDirtyChange={(value) => setPanelDirty('identity', value)}
          savedMessage={saved?.kind === 'identity' ? saved.message : undefined}
        />
      </div>
      <div className="project-settings-group" hidden={section !== 'advanced'}>
        <ConfigForm
          key={`config-${remounts.config}`}
          project={project.data}
          locked={configLocked || serverVersion !== null}
          editingLocked={configLocked || reloadAction.busy}
          saveConfig={saveConfig}
          onDirtyChange={(value) => setPanelDirty('config', value)}
          savedMessage={saved?.kind === 'config' ? saved.message : undefined}
        />
        <ProjectDanger project={project.data} />
      </div>
      <div className="project-settings-group" hidden={section !== 'settings'}>
        <ProjectStatusPanel project={project.data} onChange={project.setData} />
      </div>
    </>
  )
}

export default function ProjectSettingsPage({ id, section = 'settings' }: { id: string; section?: SettingsSection }) {
  const { workspaceId } = useWorkspace()
  return <ProjectSettingsResource key={`${workspaceId}:${id}`} id={id} section={section} />
}
