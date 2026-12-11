// Typed wrappers over /api/v1. Every workspace-nested path goes through `ws()`
// so ids are always URL-encoded.

import { api, ApiError } from './client'
import type {
  AuthoringList,
  AuthoringKind,
  ChatModel,
  AuthoringSession,
  AuthoringSessionSummary,
  Board,
  BoardCreate,
  BoardCreated,
  BoardHealth,
  BoardRepair,
  ControlAction,
  ControlMode,
  Escalation,
  EventsPage,
  Job,
  JobCreate,
  JobDetail,
  LoadSeries,
  MemberApproval,
  MembersList,
  Me,
  Org,
  OrgCandidate,
  OrgCandidateInstallations,
  Project,
  ProjectMember,
  ProjectMembers,
  ProjectCreate,
  ProjectPatch,
  Pulls,
  Queue,
  Repo,
  Routing,
  Runner,
  RunnerCreate,
  RunnerEnrollment,
  ServingRunner,
  SetupFacts,
  SweepHistoryEntry,
  WorkspaceAuthoringList,
} from './types'

const enc = encodeURIComponent

export function ws(workspaceId: string, path = ''): string {
  return `/api/v1/workspaces/${enc(workspaceId)}${path}`
}

const authoringPath = (projectId: string, sessionId: string) =>
  `/projects/${enc(projectId)}/authoring/${enc(sessionId)}`

// Before spec 044 the API omitted kind and ignored the list filter.
const withAuthoringKind = <T extends AuthoringSessionSummary>(session: T): T =>
  ({ ...session, kind: session.kind ?? 'authoring' })

export const endpoints = {
  me: () => api.get<Me>('/api/v1/me', { quiet: true }),
  logout: () => api.post<void>('/api/v1/session/logout'),
  adminMembers: () => api.get<MembersList>('/api/v1/admin/members', { local: true }),
  approveMember: (githubUserId: number) =>
    api.post<MemberApproval>(`/api/v1/admin/members/pending/${enc(String(githubUserId))}/approve`, undefined, { local: true }),
  setMemberLevel: (tenantId: string, accessLevel: 'member' | 'admin') =>
    api.put<{ access_level: 'member' | 'admin'; changed: boolean }>(`/api/v1/admin/members/${enc(tenantId)}/level`, { access_level: accessLevel }, { local: true }),
  revokeMember: (tenantId: string) =>
    api.post<{ changed: boolean }>(`/api/v1/admin/members/${enc(tenantId)}/revoke`, undefined, { local: true }),

  orgs: (w: string) => api.get<Org[]>(ws(w, '/orgs')),
  orgCandidates: (w: string) => api.get<OrgCandidate[]>(ws(w, '/org-candidates')),
  candidateInstallations: (w: string, id: number) =>
    api.get<OrgCandidateInstallations>(ws(w, `/org-candidates/${id}/installations`)),
  linkOrg: (w: string, id: number) => api.post<Org>(ws(w, `/orgs/${id}/link`)),
  org: (w: string, id: number) => api.get<Org>(ws(w, `/orgs/${id}`)),
  orgRepos: (w: string, id: number) => api.get<Repo[]>(ws(w, `/orgs/${id}/repos`)),
  verifyOrg: (w: string, id: number) => api.post<Org>(ws(w, `/orgs/${id}/verify`)),
  createControlRepo: (w: string, orgId: number, body: { slug: string }) =>
    api.post<Repo>(ws(w, `/orgs/${orgId}/control-repo`), body),
  unlinkOrg: (w: string, id: number) => api.delete(ws(w, `/orgs/${id}`)),
  createBoard: (w: string, orgId: number, body: BoardCreate) =>
    api.post<BoardCreated>(ws(w, `/orgs/${orgId}/boards`), body),

  projects: (w: string) => api.get<Project[]>(ws(w, '/projects')),
  project: (w: string, id: string) => api.get<Project>(ws(w, `/projects/${enc(id)}`)),
  createProject: (w: string, body: ProjectCreate) => api.post<Project>(ws(w, '/projects'), body),
  patchProject: (w: string, id: string, body: ProjectPatch) =>
    api.patch<Project>(ws(w, `/projects/${enc(id)}`), body),
  deleteProject: (w: string, id: string) => api.delete(ws(w, `/projects/${enc(id)}`)),
  projectMembers: (w: string, id: string) =>
    api.get<ProjectMembers>(ws(w, `/projects/${enc(id)}/members`), { local: true }),
  addProjectMember: (w: string, id: string, login: string) =>
    api.post<ProjectMember>(ws(w, `/projects/${enc(id)}/members`), { login }, { local: true }),
  removeProjectMember: (w: string, id: string, tenantId: string) =>
    api.delete<void>(ws(w, `/projects/${enc(id)}/members/${enc(tenantId)}`)),
  projectRunners: (w: string, id: string) =>
    api.get<ServingRunner[]>(ws(w, `/projects/${enc(id)}/runners`), { local: true }),
  attachProjectRunner: (w: string, id: string, body: { workspace_id: string; runner_id: string }) =>
    api.post<ServingRunner>(ws(w, `/projects/${enc(id)}/runners`), body, { local: true }),
  setProjectRunnerLimit: (w: string, id: string, runnerId: string, maxJobs: number | null) =>
    api.patch<ServingRunner>(ws(w, `/projects/${enc(id)}/runners/${enc(runnerId)}`), { project_max_jobs: maxJobs }),
  detachProjectRunner: (w: string, id: string, runnerId: string) =>
    api.delete<void>(ws(w, `/projects/${enc(id)}/runners/${enc(runnerId)}`)),
  routing: (w: string, id: string) => api.get<Routing>(ws(w, `/projects/${enc(id)}/routing`)),
  sweepNow: (w: string, id: string) =>
    api.post<{ requested: boolean }>(ws(w, `/projects/${enc(id)}/sweep`)),
  board: (w: string, id: string) => api.get<Board>(ws(w, `/projects/${enc(id)}/board`)),
  // The settings Board panel shows its own refusals (S5.4), so these do not
  // raise the shell's banner.
  boardHealth: (w: string, id: string) =>
    api.get<BoardHealth>(ws(w, `/projects/${enc(id)}/board/health`), { local: true }),
  repairBoard: (w: string, id: string) =>
    api.post<BoardRepair>(ws(w, `/projects/${enc(id)}/board/repair`), undefined, { local: true }),
  queue: (w: string, id: string) => api.get<Queue>(ws(w, `/projects/${enc(id)}/queue`)),
  pulls: (w: string, id: string) => api.get<Pulls>(ws(w, `/projects/${enc(id)}/pulls`)),
  // The complete active-workspace conversation history, across projects.
  workspaceAuthoringSessions: (w: string) =>
    api.get<WorkspaceAuthoringList>(ws(w, '/authoring')),
  // Spec 042: the project's conversations; creating one queues no turn.
  authoringSessions: async (w: string, projectId: string) => {
    const path = ws(w, `/projects/${enc(projectId)}/authoring`)
    const [authoring, setup] = await Promise.all([
      api.get<AuthoringList>(`${path}?kind=authoring`),
      api.get<AuthoringList>(`${path}?kind=setup`),
    ])
    return {
      route: authoring.route,
      sessions: [...new Map([...authoring.sessions, ...setup.sessions].map((session) =>
        [session.id, withAuthoringKind(session)],
      )).values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    }
  },
  createAuthoringSession: async (w: string, projectId: string, body: { kind: AuthoringKind }) => {
    const session = await api.post<AuthoringSessionSummary>(ws(w, `/projects/${enc(projectId)}/authoring`), body)
    // An older plane can ignore the requested kind. Never open its issue
    // composer as though it were setup, where confirmation means other writes.
    if (body.kind === 'setup' && session.kind !== 'setup') {
      throw new ApiError(409, 'Setup conversations need an API upgrade. An empty planning conversation was created; no setup work has started.')
    }
    return withAuthoringKind(session)
  },
  authoringSession: (w: string, projectId: string, sessionId: string) =>
    api.get<AuthoringSession>(ws(w, authoringPath(projectId, sessionId))).then(withAuthoringKind),
  setupFacts: (w: string, projectId: string) =>
    api.get<SetupFacts>(ws(w, `/projects/${enc(projectId)}/setup-facts`)),
  // Queues the session's next turn; the plane answers with the turn's job.
  postAuthoringMessage: (w: string, projectId: string, sessionId: string, content: string, model?: ChatModel) =>
    api.post<{ job_id: string }>(ws(w, `${authoringPath(projectId, sessionId)}/messages`), { content, ...(model ? { model } : {}) }),
  // Retry re-queues the last person message of a `failed` session; cancel
  // requests the live turn's job cancel; close ends an open or failed one.
  retryAuthoring: (w: string, projectId: string, sessionId: string) =>
    api.post<{ job_id: string }>(ws(w, `${authoringPath(projectId, sessionId)}/retry`)),
  cancelAuthoring: (w: string, projectId: string, sessionId: string) =>
    api.post<Record<string, never>>(ws(w, `${authoringPath(projectId, sessionId)}/cancel`)),
  closeAuthoring: (w: string, projectId: string, sessionId: string) =>
    api.post<AuthoringSessionSummary>(ws(w, `${authoringPath(projectId, sessionId)}/close`)),
  deleteAuthoring: (w: string, projectId: string, sessionId: string) =>
    api.delete<void>(ws(w, authoringPath(projectId, sessionId))),
  // Confirm files the proposal's items that have no issue yet (also the
  // retry after errors); discard drops a proposal the person did not take.
  confirmAuthoring: (w: string, projectId: string, sessionId: string) =>
    api.post<AuthoringSession>(ws(w, `${authoringPath(projectId, sessionId)}/confirm`)),
  discardAuthoring: (w: string, projectId: string, sessionId: string) =>
    api.post<AuthoringSession>(ws(w, `${authoringPath(projectId, sessionId)}/discard`)),
  createJob: (w: string, projectId: string, body: JobCreate) =>
    api.post<Job>(ws(w, `/projects/${enc(projectId)}/jobs`), body),

  runners: (w: string) => api.get<Runner[]>(ws(w, '/runners')),
  createRunner: (w: string, body: RunnerCreate) =>
    api.post<RunnerEnrollment>(ws(w, '/runners'), body),
  runner: (w: string, id: string) => api.get<Runner>(ws(w, `/runners/${enc(id)}`)),
  updateRunner: (w: string, id: string, body: Partial<RunnerCreate>) =>
    api.patch<Runner>(ws(w, `/runners/${enc(id)}`), body),
  reenroll: (w: string, id: string) =>
    api.post<RunnerEnrollment>(ws(w, `/runners/${enc(id)}/enrollment`)),
  drain: (w: string, id: string, drain: boolean) =>
    api.post<Runner>(ws(w, `/runners/${enc(id)}/drain`), { drain }),
  revoke: (w: string, id: string) => api.delete(ws(w, `/runners/${enc(id)}`)),
  control: (w: string, id: string, body: { action: ControlAction; mode: ControlMode }) =>
    api.post<Runner>(ws(w, `/runners/${enc(id)}/control`), body),
  dismissControl: (w: string, id: string) => api.delete(ws(w, `/runners/${enc(id)}/control`)),
  runnerLoad: (w: string, id: string, hours = 1) =>
    api.get<LoadSeries>(ws(w, `/runners/${enc(id)}/load?hours=${hours}`), { quiet: true }),

  jobs: (
    w: string,
    query: { project_id?: string; state?: string[]; kind?: string; exclude_kind?: string[]; limit?: number },
  ) => {
    const params = new URLSearchParams()
    if (query.project_id) params.set('project_id', query.project_id)
    for (const s of query.state ?? []) params.append('state', s)
    if (query.kind) params.set('kind', query.kind)
    for (const k of query.exclude_kind ?? []) params.append('exclude_kind', k)
    if (query.limit) params.set('limit', String(query.limit))
    const qs = params.toString()
    return api.get<Job[]>(ws(w, `/jobs${qs ? `?${qs}` : ''}`))
  },
  sweeps: (w: string, query: { project_id?: string; limit: number }) => {
    const params = new URLSearchParams({ limit: String(query.limit) })
    if (query.project_id) params.set('project_id', query.project_id)
    return api.get<SweepHistoryEntry[]>(ws(w, `/sweeps?${params}`))
  },
  job: (w: string, id: string) => api.get<JobDetail>(ws(w, `/jobs/${enc(id)}`)),
  jobEvents: (w: string, id: string, after?: string) =>
    api.get<EventsPage>(
      ws(w, `/jobs/${enc(id)}/events${after ? `?after=${enc(after)}` : ''}`),
    ),
  jobStreamPath: (w: string, id: string, after?: string) =>
    ws(w, `/jobs/${enc(id)}/events/stream${after ? `?after=${enc(after)}` : ''}`),
  cancelJob: (w: string, id: string) => api.post<Job>(ws(w, `/jobs/${enc(id)}/cancel`)),
  rerunJob: (w: string, id: string) => api.post<Job>(ws(w, `/jobs/${enc(id)}/rerun`)),

  escalations: (w: string, projectId?: string) =>
    api.get<Escalation[]>(
      ws(w, `/escalations${projectId ? `?project_id=${enc(projectId)}` : ''}`),
    ),
}
