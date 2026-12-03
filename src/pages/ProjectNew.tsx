// Create-project wizard. It enforces on the client what the API enforces on
// the server (decision D-B): one organisation the tenant owns with all three
// Apps active; only repositories all three Apps cover; the organisation's own
// board; a control repository in the same organisation. Decision D41: the
// control repository is `<project>-autopilot`, created by Autop ATC on request
// when its installation may (spec 032), or by the customer from a prefilled
// GitHub link. It may be chosen before every App covers it: the project then
// starts paused until they do.

import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { BoardCreated, Org, Repo } from '../api/types'
import { ActionButton } from '../components/ActionButton'
import { NativeSelectField } from '../components/NativeSelectField'
import {
  Badge,
  ErrorPanel,
  FormError,
  GitHubLink,
  Loading,
  PageHeader,
} from '../components/ui'
import { useAction } from '../lib/useAction'
import { APP_KEYS, APP_LABELS } from '../config'
import {
  controlRepoName,
  installationSettingsUrl,
  newControlRepoUrl,
  orgBoardsUrl,
  orgBoardUrl,
  SLUG_PATTERN,
  slugify,
} from '../lib/format'
import { missingApps, orgReady, uncoveredApps } from '../lib/orgs'
import { parsePositiveInteger, POSITIVE_INTEGER_ERROR } from '../lib/positiveInteger'
import { navigate, type NavigationAttempt, registerNavigationBlocker } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import { MissingOrgHelp } from './Orgs'

function orgBlocker(org: Org): string | null {
  if (org.role !== 'admin') return 'you are not an owner'
  const missing = missingApps(org)
  if (missing.length) {
    return `missing ${missing.map((a) => APP_LABELS[a as keyof typeof APP_LABELS]).join(', ')}`
  }
  return null
}

function uncoveredBy(repo: Repo): string {
  return APP_KEYS.filter((a) => !repo.coverage[a])
    .map((a) => APP_LABELS[a])
    .join(', ')
}

const PROJECT_STEPS = ['Organisation', 'Identity', 'Control', 'Repositories', 'Board', 'Review'] as const
const EDIT_STEP_COUNT = PROJECT_STEPS.length - 1

export default function ProjectNewPage() {
  const { workspaceId } = useWorkspace()
  const orgs = useResource(() => endpoints.orgs(workspaceId), [workspaceId])
  const [chosenOrg, setOrgId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [chosenControl, setControlId] = useState<number | null>(null)
  const [repoIds, setRepoIds] = useState<number[]>([])
  const [board, setBoard] = useState('')
  const [boardMode, setBoardMode] = useState<'create' | 'existing'>('create')
  const [createdBoard, setCreatedBoard] = useState<BoardCreated | null>(null)
  const [step, setStep] = useState(0)
  const [stepError, setStepError] = useState<string | null>(null)
  const [navigationWarning, setNavigationWarning] = useState(false)
  const [departureNotice, setDepartureNotice] = useState<string | null>(null)
  const activeStep = useRef<HTMLFieldSetElement>(null)
  const stepErrorSummary = useRef<HTMLParagraphElement>(null)
  const submitErrorSummary = useRef<HTMLDivElement>(null)
  const blockedAttempt = useRef<NavigationAttempt | null>(null)
  const navigationFocus = useRef<HTMLButtonElement>(null)
  const creating = useRef(false)
  const completed = useRef(false)
  const mounted = useRef(true)
  const action = useAction()
  const boardAction = useAction()
  const createRepo = useAction()

  const readyOrgs = useMemo(() => (orgs.data ?? []).filter(orgReady), [orgs.data])
  // With exactly one usable organisation it is the choice until another is picked.
  const orgId = chosenOrg ?? (readyOrgs.length === 1 ? readyOrgs[0].id : null)

  const org = orgs.data?.find((o) => o.id === orgId) ?? null
  const repos = useResource(
    () => (orgId === null ? Promise.resolve([] as Repo[]) : endpoints.orgRepos(workspaceId, orgId)),
    [workspaceId, orgId],
  )
  const controlChoices = (repos.data ?? []).filter((r) => !r.archived)
  const wantedControl = org && slug ? `${org.login}/${controlRepoName(slug)}` : null
  const controlCandidate = (repos.data ?? []).find((r) => r.full_name === wantedControl) ?? null

  // The D41 control repository is preselected once it exists, covered or not.
  const controlId = chosenControl ?? (controlCandidate && !controlCandidate.archived ? controlCandidate.id : null)
  const control = controlChoices.find((r) => r.id === controlId) ?? null
  // The Apps still lacking it, each with its installation's settings page.
  const controlGaps = org && control
    ? uncoveredApps(control).flatMap((app) => {
        const inst = org.installations[app]
        return inst ? [{ app, url: installationSettingsUrl(org.login, inst.installation_id) }] : []
      })
    : []

  const slugValid = SLUG_PATTERN.test(slug)
  const boardNumber = parsePositiveInteger(board)
  const boardValid = boardNumber !== null
  const canSubmit =
    org !== null &&
    orgReady(org) &&
    name.trim() !== '' &&
    slugValid &&
    controlId !== null &&
    repoIds.length > 0 &&
    boardValid &&
    !action.busy &&
    // A control repository being created replaces the selection when it lands.
    !createRepo.busy
  const stepBusy = action.busy || boardAction.busy || createRepo.busy
  const formLocked = stepBusy || navigationWarning
  const dirty =
    chosenOrg !== null || name !== '' || slugTouched || chosenControl !== null || repoIds.length > 0 ||
    board !== '' || boardMode !== 'create' || createdBoard !== null

  useEffect(() => {
    activeStep.current?.focus()
  }, [step, orgs.data])
  useEffect(() => { if (stepError) stepErrorSummary.current?.focus() }, [stepError])
  useEffect(() => { if (action.error) submitErrorSummary.current?.focus() }, [action.error])
  useEffect(() => () => { mounted.current = false }, [])
  useEffect(() => { if (navigationWarning) navigationFocus.current?.focus() }, [navigationWarning])
  useEffect(() => {
    if (!dirty && !stepBusy) return
    return registerNavigationBlocker(
      (attempt) => {
        if (completed.current) {
          attempt.proceed()
        } else if (stepBusy) {
          setDepartureNotice('A project action is still running. Wait for it to finish before leaving.')
        } else if (!blockedAttempt.current) {
          blockedAttempt.current = attempt
          setDepartureNotice(null)
          setNavigationWarning(true)
        }
      },
      () => {
        blockedAttempt.current = null
        setNavigationWarning(false)
        setDepartureNotice(null)
      },
    )
  }, [dirty, stepBusy])
  useEffect(() => {
    if (!dirty && !stepBusy) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [dirty, stepBusy])

  function continueToNextStep() {
    const error = [
      org && orgReady(org) ? null : 'Choose an organisation you own with all three Apps installed.',
      name.trim() && slugValid ? null : 'Enter a project name and a valid short name.',
      controlId !== null ? null : 'Choose a control repository.',
      repoIds.length > 0 ? null : 'Choose at least one repository covered by all three Apps.',
      boardValid ? null : 'Create a board or enter a valid organisation board number.',
    ][step]
    if (error) {
      setStepError(error)
      window.requestAnimationFrame(() => stepErrorSummary.current?.focus())
      return
    }
    setStepError(null)
    setStep((current) => Math.min(current + 1, PROJECT_STEPS.length - 1))
  }

  function back() {
    setStepError(null)
    setStep((current) => Math.max(current - 1, 0))
  }

  function onName(value: string) {
    setName(value)
    if (slugTouched) return
    setSlug(slugify(value))
    setControlId(null)
  }

  async function createControl() {
    if (org === null || createRepo.busy) return
    const created = await createRepo.run(() => endpoints.createControlRepo(workspaceId, org.id, { slug }))
    if (!created) return
    // Known at once, so the offer cannot be posted twice while the list reloads.
    repos.setData([...(repos.data ?? []).filter((r) => r.id !== created.id), created])
    repos.reload()
    setControlId(created.id)
  }

  function chooseBoardMode(mode: 'create' | 'existing') {
    setBoardMode(mode)
    // Create mode never submits a number typed by hand, only the created one.
    if (mode === 'create') setBoard(createdBoard ? String(createdBoard.number) : '')
  }

  async function createBoard() {
    if (org === null || name.trim() === '') return
    const created = await boardAction.run(() =>
      endpoints.createBoard(workspaceId, org.id, { title: name.trim() }),
    )
    if (created) {
      setCreatedBoard(created)
      setBoard(String(created.number))
    }
  }

  function toggleRepo(id: number) {
    setRepoIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (creating.current || step !== PROJECT_STEPS.length - 1 || !canSubmit || org === null || controlId === null || boardNumber === null) {
      return
    }
    creating.current = true
    const created = await action.run(() =>
      endpoints.createProject(workspaceId, {
        name: name.trim(),
        slug,
        org_id: org.id,
        board_number: boardNumber,
        control_repo_id: controlId,
        repo_ids: repoIds,
        config: {},
      }),
    )
    creating.current = false
    if (!mounted.current) return
    if (created) {
      completed.current = true
      navigate(`/projects/${created.id}`)
    }
  }

  function stay() {
    if (stepBusy || creating.current) return
    blockedAttempt.current = null
    setNavigationWarning(false)
    activeStep.current?.focus()
  }

  function discardAndLeave() {
    if (stepBusy || creating.current) return
    const attempt = blockedAttempt.current
    blockedAttempt.current = null
    setNavigationWarning(false)
    attempt?.proceed()
  }

  if (orgs.error) return <ErrorPanel error={orgs.error} onRetry={orgs.reload} />
  if (!orgs.data) return <Loading />

  return (
    <>
      <PageHeader title="New project" back={{ to: '/projects', label: 'Projects' }} />
      {departureNotice && <p role="status" className="panel panel--notice">{departureNotice}</p>}
      {navigationWarning && (
        <section className="panel panel--notice" role="alert" aria-labelledby="leave-project-warning">
          <h2 id="leave-project-warning">Discard new project draft?</h2>
          <p>Your project choices will be lost if you leave this page.</p>
          <div className="form__actions">
            <ActionButton ref={navigationFocus} size="large" disabled={stepBusy} onClick={stay}>Stay</ActionButton>
            <ActionButton size="large" variant="primary" disabled={stepBusy} onClick={discardAndLeave}>
              Discard and leave
            </ActionButton>
          </div>
        </section>
      )}
      {orgs.data.length === 0 ? (
        <MissingOrgHelp />
      ) : (
        <form className="form project-wizard project-task-form" onSubmit={submit} noValidate>
          <nav className="project-wizard__progress" aria-label="Project creation progress">
            <p aria-live="polite">
              {step < EDIT_STEP_COUNT ? <>Step {step + 1} of {EDIT_STEP_COUNT}: </> : null}
              <strong>{PROJECT_STEPS[step]}</strong>
            </p>
            <ol>
              {PROJECT_STEPS.map((label, index) => (
                <li key={label} aria-current={index === step ? 'step' : undefined}>{label}</li>
              ))}
            </ol>
          </nav>

          <fieldset
            ref={step === 0 ? activeStep : undefined}
            className="panel project-wizard__step"
            disabled={formLocked}
            hidden={step !== 0}
            tabIndex={-1}
            aria-describedby={stepError ? 'project-step-error' : undefined}
          >
            <legend>1. Organisation</legend>
            <p className="muted">
              A project lives in exactly one organisation you own. Its board, repositories and control
              repository all belong to it.
            </p>
            <div className="choices">
              {orgs.data.map((o) => {
                const blocker = orgBlocker(o)
                return (
                  <label key={o.id} className={`choice${blocker ? ' choice--disabled' : ''}`}>
                    <input
                      type="radio"
                      name="org"
                      value={o.id}
                      checked={orgId === o.id}
                      disabled={blocker !== null || boardAction.busy}
                      onChange={() => {
                        setOrgId(o.id)
                        setControlId(null)
                        setRepoIds([])
                        createRepo.clear()
                        // A board created for another organisation does not apply here.
                        boardAction.clear()
                        if (createdBoard) {
                          setCreatedBoard(null)
                          setBoard('')
                        }
                      }}
                    />
                    <span>{o.login}</span>
                    {blocker && <span className="muted"> — {blocker}</span>}
                  </label>
                )
              })}
            </div>
          </fieldset>

          <fieldset
            ref={step === 1 ? activeStep : undefined}
            className="panel project-wizard__step"
            disabled={org === null || formLocked}
            hidden={step !== 1}
            tabIndex={-1}
            aria-describedby={stepError ? 'project-step-error' : undefined}
          >
            <legend>2. Identity</legend>
            <div className="field">
              <label htmlFor="project-name">Project name</label>
              <input
                id="project-name"
                value={name}
                maxLength={100}
                required
                aria-describedby={stepError ? 'project-step-error' : undefined}
                aria-invalid={stepError ? name.trim() === '' : undefined}
                onChange={(e) => onName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="project-slug">Short name</label>
              <input
                id="project-slug"
                value={slug}
                maxLength={63}
                aria-describedby={stepError && !slugValid ? 'slug-help project-step-error' : 'slug-help'}
                aria-invalid={!slugValid && (slug !== '' || stepError !== null)}
                onChange={(e) => {
                  setSlugTouched(true)
                  setSlug(e.target.value)
                  setControlId(null)
                  createRepo.clear()
                }}
              />
              <p id="slug-help" className="help">
                Lowercase letters, digits and dashes. It names the control repository.
              </p>
            </div>
          </fieldset>

          <fieldset
            ref={step === 2 ? activeStep : undefined}
            className="panel project-wizard__step"
            disabled={org === null || !slugValid || formLocked}
            hidden={step !== 2}
            tabIndex={-1}
            aria-describedby={stepError ? 'project-step-error' : undefined}
          >
            <legend>3. Control repository</legend>
            <p>
              Your project's specs, decisions and playbook live in a repository you own named{' '}
              <code>{wantedControl ?? '<organisation>/<name>-autopilot'}</code>.
            </p>
            {org && slugValid && (
              <ol className="steps">
                <li>
                  {org.can_create_control_repo && !controlCandidate && !repos.loading && !repos.error ? (
                    <>
                      <button
                        type="button"
                        className="btn btn--primary"
                        disabled={createRepo.busy}
                        onClick={() => void createControl()}
                      >
                        {createRepo.busy ? 'Creating…' : `Create ${controlRepoName(slug)} for me`}
                      </button>{' '}
                      or{' '}
                      <GitHubLink href={newControlRepoUrl(org.login, slug)}>
                        create it on GitHub yourself
                      </GitHubLink>{' '}
                      (the form opens prefilled; keep it private).
                    </>
                  ) : (
                    <>
                      <GitHubLink href={newControlRepoUrl(org.login, slug)}>
                        Create {controlRepoName(slug)} on GitHub
                      </GitHubLink>{' '}
                      (the form opens prefilled; keep it private).
                    </>
                  )}
                  {org.can_create_control_repo === false && !controlCandidate && org.installations.atc && (
                    <p className="help">
                      Autop can create it for you once {org.login}{' '}
                      <GitHubLink href={installationSettingsUrl(org.login, org.installations.atc.installation_id)}>
                        accepts Autop ATC's updated permissions
                      </GitHubLink>
                      .
                    </p>
                  )}
                  <FormError error={createRepo.error} />
                </li>
                <li>
                  Add it to each App's repository access:{' '}
                  {APP_KEYS.map((app, i) => (
                    <span key={app}>
                      {i > 0 && ', '}
                      <GitHubLink href={org.install_urls[app]}>{APP_LABELS[app]}</GitHubLink>
                    </span>
                  ))}
                  .
                </li>
                <li>
                  <button type="button" className="btn btn--small" onClick={repos.reload}>
                    Refresh repositories
                  </button>{' '}
                  {controlCandidate ? (
                    controlCandidate.covered ? (
                      <Badge value="covered" label="found and covered" />
                    ) : (
                      <span className="muted">
                        Found, not yet covered by {uncoveredBy(controlCandidate)}.
                      </span>
                    )
                  ) : (
                    <span className="muted">Not found yet.</span>
                  )}
                </li>
              </ol>
            )}
            {repos.error ? <ErrorPanel error={repos.error} onRetry={repos.reload} /> : null}
            <NativeSelectField id="control-repo" label="Control repository" fieldClassName="field"
              value={controlId ?? ''}
              onChange={(e) => setControlId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Choose a repository…</option>
              {controlChoices.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.covered ? r.full_name : `${r.full_name} — not yet covered by ${uncoveredBy(r)}`}
                </option>
              ))}
            </NativeSelectField>
            {control && !control.covered && controlGaps.length > 0 && (
              <p className="panel panel--notice" role="status">
                {control.full_name} is not yet reachable by{' '}
                {controlGaps.map(({ app, url }, i) => (
                  <span key={app}>
                    {i > 0 && ', '}
                    <GitHubLink href={url}>{APP_LABELS[app]}</GitHubLink>
                  </span>
                ))}
                . The project will start paused until they cover it.
              </p>
            )}
          </fieldset>

          <fieldset
            ref={step === 3 ? activeStep : undefined}
            className="panel project-wizard__step"
            disabled={org === null || formLocked}
            hidden={step !== 3}
            tabIndex={-1}
            aria-describedby={stepError ? 'project-step-error' : undefined}
          >
            <legend>4. Repositories</legend>
            <p className="muted">Only repositories all three Apps cover can be chosen.</p>
            {repos.error ? (
              <ErrorPanel error={repos.error} onRetry={repos.reload} />
            ) : repos.loading && !repos.data ? (
              <Loading />
            ) : (repos.data ?? []).length === 0 ? (
              <p className="muted">No repositories are shared with Autop on this organisation yet.</p>
            ) : (
              <div className="choices">
                {(repos.data ?? []).map((r) => (
                  <label key={r.id} className={`choice${r.covered && !r.archived ? '' : ' choice--disabled'}`}>
                    <input
                      type="checkbox"
                      checked={repoIds.includes(r.id)}
                      disabled={!r.covered || r.archived}
                      onChange={() => toggleRepo(r.id)}
                    />
                    <span>{r.full_name}</span>
                    {!r.covered && <span className="muted"> — not covered by {uncoveredBy(r)}</span>}
                    {r.archived && <span className="muted"> — archived</span>}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <fieldset
            ref={step === 4 ? activeStep : undefined}
            className="panel project-wizard__step"
            disabled={org === null || formLocked}
            hidden={step !== 4}
            tabIndex={-1}
            aria-describedby={stepError ? 'project-step-error' : undefined}
          >
            <legend>5. Board</legend>
            <div className="choices">
              <label className="choice">
                <input
                  type="radio"
                  name="board-mode"
                  checked={boardMode === 'create'}
                  disabled={boardAction.busy}
                  onChange={() => chooseBoardMode('create')}
                />
                <span>Create a board for me (recommended)</span>
              </label>
              <label className="choice">
                <input
                  type="radio"
                  name="board-mode"
                  checked={boardMode === 'existing'}
                  disabled={boardAction.busy}
                  onChange={() => chooseBoardMode('existing')}
                />
                <span>Use an existing board number</span>
              </label>
            </div>
            {boardMode === 'create' ? (
              <>
                {!createdBoard && (
                  <p>
                    A board named <strong>{name.trim() || 'after the project'}</strong> with Autop's Status and
                    Priority fields will be created on <strong>{org?.login ?? 'the organisation'}</strong>.
                  </p>
                )}
                <button
                  type="button"
                  className="btn"
                  disabled={org === null || name.trim() === '' || boardAction.busy || createdBoard !== null}
                  onClick={createBoard}
                >
                  {boardAction.busy ? 'Creating board…' : 'Create board'}
                </button>
                {createdBoard && org && (
                  <>
                    <p role="status" className="ok-text">
                      Created{' '}
                      <GitHubLink href={orgBoardUrl(org.login, createdBoard.number)}>
                        {createdBoard.title}
                      </GitHubLink>{' '}
                      (board #{createdBoard.number}).
                    </p>
                    {createdBoard.error && (
                      <p className="muted">Its fields are not complete yet: {createdBoard.error}</p>
                    )}
                  </>
                )}
                <FormError error={boardAction.error} />
              </>
            ) : (
              <div className="field">
                <label htmlFor="board-number">Organisation board number</label>
                <input
                  id="board-number"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={board}
                  aria-describedby={boardValid ? 'board-help' : 'board-help board-number-error'}
                  aria-invalid={!boardValid}
                  onChange={(e) => setBoard(e.target.value)}
                />
                <p id="board-help" className="help">
                  The number in the board's address, <code>github.com/orgs/{org?.login ?? 'org'}/projects/N</code>.
                  It must be a Projects board of this organisation with Status and Priority fields.{' '}
                  {org && <GitHubLink href={orgBoardsUrl(org.login)}>See {org.login}'s boards</GitHubLink>}
                </p>
                {!boardValid && (
                  <p id="board-number-error" className="form-error">
                    {POSITIVE_INTEGER_ERROR}
                  </p>
                )}
              </div>
            )}
          </fieldset>

          <fieldset
            ref={step === EDIT_STEP_COUNT ? activeStep : undefined}
            className="panel project-wizard__step project-wizard__review"
            disabled={formLocked}
            hidden={step !== EDIT_STEP_COUNT}
            tabIndex={-1}
          >
            <legend>Review project</legend>
            <dl className="facts facts--compact">
              <div className="facts__row"><dt>Organisation</dt><dd>{org?.login}</dd></div>
              <div className="facts__row"><dt>Name</dt><dd>{name.trim()}</dd></div>
              <div className="facts__row"><dt>Short name</dt><dd>{slug}</dd></div>
              <div className="facts__row"><dt>Control repository</dt><dd>{control?.full_name ?? `Repository ${controlId}`}</dd></div>
              <div className="facts__row">
                <dt>Repositories</dt>
                <dd>{repoIds.map((id) => (repos.data ?? []).find((repo) => repo.id === id)?.full_name ?? `Repository ${id}`).join(', ')}</dd>
              </div>
              <div className="facts__row">
                <dt>Board</dt>
                <dd>{boardMode === 'create' && createdBoard
                  ? `${createdBoard.title} (#${boardNumber})`
                  : `Existing board #${boardNumber}`}</dd>
              </div>
            </dl>
            {control && !control.covered && (
              <p className="panel panel--notice" role="status">
                This project will start paused until every Autop App can reach {control.full_name}.
              </p>
            )}
          </fieldset>

          {stepError && (
            <p ref={stepErrorSummary} id="project-step-error" className="form-error task-form__summary"
              role="alert" tabIndex={-1}>
              <strong>Check this step:</strong> {stepError}
            </p>
          )}
          {step === PROJECT_STEPS.length - 1 && Boolean(action.error) && (
            <div ref={submitErrorSummary} className="task-form__summary" tabIndex={-1}
              aria-label="Project creation errors">
              <FormError error={action.error} />
            </div>
          )}
          <div className="form__actions project-wizard__actions">
            {step > 0 && (
              <ActionButton disabled={formLocked} onClick={back}>Back</ActionButton>
            )}
            <ActionButton disabled={formLocked} onClick={() => navigate('/projects')}>Cancel</ActionButton>
            {step < EDIT_STEP_COUNT - 1 ? (
              <ActionButton key="continue" variant="primary" disabled={formLocked} onClick={continueToNextStep}>
                Continue
              </ActionButton>
            ) : step === EDIT_STEP_COUNT - 1 ? (
              <ActionButton key="review" variant="primary" disabled={!canSubmit || navigationWarning} onClick={continueToNextStep}>
                Review
              </ActionButton>
            ) : (
              <ActionButton key="create" htmlType="submit" variant="primary"
                disabled={!canSubmit || navigationWarning} pending={action.busy} pendingLabel="Creating…">
                Create project
              </ActionButton>
            )}
          </div>
        </form>
      )}
    </>
  )
}
