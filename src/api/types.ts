// Shapes of the /api/v1 responses the console consumes (atc/api/v1*.py).

import type { AppKey } from '../config'

export type Tenant = { id: string; login: string; name: string | null; avatar_url: string | null }
export type WorkspaceRole = 'owner' | 'member' | 'viewer'
export type Workspace = { id: string; name: string; is_default: boolean; role: WorkspaceRole }
export type Me = {
  tenant: Tenant
  workspaces: Workspace[]
  csrf_token: string
  platform_admin?: boolean
}

export type PendingMember = {
  github_user_id: number
  login: string
  name: string | null
  avatar_url: string | null
  attempts: number
  first_seen_at: string
  last_seen_at: string
  previously_approved: boolean
}

export type ApprovedMember = {
  tenant_id: string; github_user_id: number; login: string; name: string | null; avatar_url: string | null
  access_level: 'member' | 'admin'; registered_at: string; approved_at: string | null
  approved_by_login: string | null; protected: boolean
}
export type MembersList = { pending: PendingMember[]; approved: ApprovedMember[] }

export type MemberApproval = {
  tenant_id: string
  github_user_id: number
  login: string
  created: boolean
}

export type InstallationStatus = 'active' | 'suspended' | 'deleted' | 'rejected'
export type Installation = {
  installation_id: number
  status: InstallationStatus
  status_reason: string | null
  repository_selection: 'all' | 'selected'
}

export type Org = {
  id: number
  login: string
  role: 'admin' | 'member' | 'none'
  verified_at: string
  installations: Record<AppKey, Installation | null>
  install_urls: Record<AppKey, string>
  /** Autop ATC may create the control repository on this organisation. */
  can_create_control_repo: boolean
}

export type OrgCandidate = {
  id: number
  login: string
  role: 'admin' | 'member' | 'none'
  linked: boolean
}
export type OrgCandidateInstallations = Record<AppKey, Installation | null>

export type Repo = {
  id: number
  full_name: string
  private: boolean
  archived: boolean
  coverage: Record<AppKey, boolean>
  covered: boolean
}

export type Project = {
  id: string
  name: string
  slug: string
  org: { id: number; login: string }
  status: 'active' | 'paused'
  paused_reason: string | null
  board: { number: number; node_id: string }
  control_repo_id: number
  repo_ids: number[]
  config: Record<string, unknown>
  config_version: number
  scheduler?: { poll_minutes: number; max_agents: number }
  created_at: string
  updated_at: string
}

export type ProjectMember = {
  tenant_id: string
  github_user_id: number
  login: string
  name: string | null
  avatar_url: string | null
  granted_at: string
}

export type MemberCandidate = {
  tenant_id: string
  github_user_id: number
  login: string
  name: string | null
  avatar_url: string | null
  member: boolean
}

export type ProjectMembers = {
  members: ProjectMember[]
  candidates: MemberCandidate[]
}

export type ProjectCreate = {
  name: string
  slug: string
  org_id: number
  board_number: number
  control_repo_id: number
  repo_ids: number[]
  config?: Record<string, unknown>
}

export type BoardCreate = { title: string }

export type BoardCreated = {
  number: number
  node_id: string
  url: string
  title: string
  added: string[]
  error: string | null
}

/** The fields Autop needs on a board and the options each one lacks. */
export type BoardHealth = {
  number: number
  title: string
  url: string
  closed: boolean
  ready: boolean
  fields: Record<'Status' | 'Priority', { present: boolean; missing: string[] }>
}

export type BoardRepair = { added: string[]; note?: string }

export type ProjectPatch = Partial<{
  name: string
  board_number: number
  control_repo_id: number
  repo_ids: number[]
  config: Record<string, unknown>
  status: 'active' | 'paused'
  paused_reason: string | null
}>

export type FlowRoute = { route: Record<string, unknown> | null; reason?: string }
export type Routing = { flows: Record<string, FlowRoute>; open_circuits: unknown[] }

export type SweepRun = {
  id: string
  report: Record<string, unknown> | null
  started_at: string
  finished_at: string | null
}
/** One board sweep from the workspace history read (spec 024 US2). */
export type SweepHistoryEntry = SweepRun & { project_id: string }

export type RuntimeAuth = { state: 'ok' | 'failed' | 'inconclusive'; checked_at: string | null; detail: string; failed_since?: string | null }

export type RunnerStatus = 'pending' | 'online' | 'offline' | 'draining' | 'revoked' | 'upgrading' | 'restarting'
export type ServingRunner = {
  runner_id: string
  name: string
  status: RunnerStatus
  runtimes: string[]
  tools?: string[]
  last_seen_at: string | null
  attached: boolean
  mine: boolean
  owner: { login: string; avatar_url: string | null }
  project_max_jobs?: number | null
  runner_max_jobs?: number
}
export type ControlAction = 'upgrade' | 'restart'
export type ControlMode = 'safe' | 'force'
export type ControlState = 'requested' | 'waiting' | 'running' | 'succeeded' | 'failed' | 'cancelled'
/** An update or restart the console asked for (spec 028 US4). */
export type RunnerControl = {
  action: ControlAction
  mode: ControlMode
  state: ControlState
  target: string | null
  from_version: string | null
  to_version: string | null
  reason: string | null
  requested_at: string
  updated_at: string
}
export type Runner = {
  id: string
  name: string
  status: RunnerStatus
  attached?: { owner_login: string } | null
  policy: { repo_ids?: number[] | null; runtimes?: string[] | null }
  max_concurrent_jobs: number
  capabilities: {
    repos: string[]
    runtimes: string[]
    max_concurrent_jobs: number | null
    // Absent from a plane below protocol 18.
    runtime_auth?: Record<string, RuntimeAuth>
    // Absent from a plane below protocol 34 or a non-mobile runner.
    tools?: string[]
    tool_checks?: Record<string, 'ok' | 'missing'>
    tool_versions?: Record<string, string>
  }
  execution: 'container' | 'direct-host' | null
  // The installed and newest published versions; `helper` is the host helper.
  version: string | null
  latest_version: string | null
  update_available: boolean
  helper: boolean
  control: RunnerControl | null
  os: string | null
  arch: string | null
  protocol: number | null
  build_tag: string | null
  labels: string[]
  drain_requested: boolean
  enrollment_pending: boolean
  registered_at: string | null
  last_seen_at: string | null
  // The latest sample per source and the leases held; absent from a plane
  // below spec 028 US8.
  load?: { runner: LoadSample | null; host: LoadSample | null }
  active_jobs?: number
}

/** Bytes, as the runner and its host helper report them. */
export type DiskUsage = { total: number; free: number }

export type LoadSample = {
  at: string
  cpu: { load1: number; cores: number }
  mem: { total: number; available: number } | null
  disk: Record<string, DiskUsage>
  docker?: Record<string, { size: number; reclaimable: number }> | null
  hygiene?: { at: string; removed: number; freed: number; kept: string[] } | null
}

/** `GET …/runners/{id}/load`: both sources' samples, oldest first. */
export type LoadSeries = { samples: (LoadSample & { source: 'runner' | 'host' })[] }

export type RunnerEnrollment = Runner & {
  enrollment_token: string
  enrollment_expires_in: number
}

export type RunnerCreate = {
  name: string
  repo_ids: number[] | null
  runtimes: string[] | null
  max_concurrent_jobs: number
}

export type JobState =
  | 'queued'
  | 'leased'
  | 'reconciling'
  | 'succeeded'
  | 'failed'
  | 'exhausted'
  | 'cancelled'
  | 'needs_human'
  | 'skipped'

export const TERMINAL_STATES: JobState[] = [
  'succeeded',
  'failed',
  'exhausted',
  'cancelled',
  'needs_human',
  'skipped',
]

export type Job = {
  id: string
  project_id: string
  kind: string
  target: string
  priority: string
  state: JobState
  repo_id: number | null
  runtime: string | null
  mutating: boolean
  cancel_requested: boolean
  note: string | null
  created_at: string
  updated_at: string
  /** Absent from planes older than spec 024 US1. */
  runner?: JobRunner | null
}

/** The live lease's runner (`current`), the highest-ordinal attempt's
 * (`latest`) or no attempt yet (`none`); `name` is null when the runner
 * record is gone. */
export type JobRunner = { id: string | null; name: string | null; source: 'current' | 'latest' | 'none' }

export type JobEvent = {
  cursor: string
  attempt: number
  sequence: number
  kind: string
  detail: Record<string, unknown>
  occurred_at: string
}

export type Attempt = {
  id: string
  ordinal: number
  runner_id: string | null
  state: string
  protocol: number | null
  runner_tag: string | null
  outcome: Record<string, unknown> | null
  events: { sequence: number; kind: string; detail: Record<string, unknown>; occurred_at: string }[]
  // Attempt timing; absent from a plane that predates it. `runner_name` is
  // null once the runner is deleted, `ended_at` while the attempt is active.
  runner_name?: string | null
  started_at?: string
  ended_at?: string | null
  execution_seconds?: number
}

/** The plane's timing of a job, as of `as_of` (its own clock). */
export type JobTiming = {
  as_of: string
  queued_seconds: number
  first_started_at: string | null
  ended_at: string | null
  execution_seconds: number | null
  running: boolean
  heartbeat_at: string | null
  lease_expires_at: string | null
}

export type PlaneAction = {
  id: number
  kind: string
  number: number | null
  state: string
  attempts: number
  last_error: string | null
  created_at: string
  updated_at: string
}

export type JobDetail = Job & { attempts: Attempt[]; actions: PlaneAction[]; timing?: JobTiming }

export const AUDIT_SEVERITIES = ['S1', 'S2', 'S3', 'S4'] as const

/** What the console reads from a `project_audit` attempt's outcome (spec 035);
 * narrowed from `Attempt.outcome`, so every field is checked before use. */
export type AuditOutcome = {
  counts?: Record<(typeof AUDIT_SEVERITIES)[number], number>
  report?: string
  summary?: string
}

export type EventsPage = { events: JobEvent[]; next: string; state: JobState; done: boolean }

export type Escalation = {
  target: string
  policy_id: string
  status: string
  reason: string
  project_id: string | null
  created_at: string
  runner_name?: string | null
  runtime?: string | null
}

export type BoardCard = {
  id: string
  type: string
  title: string
  repo: string | null
  number: number | null
  state: string
  url: string | null
  status: string
  priority: string
}

export type Board = {
  number: number
  org: string
  title: string
  url: string | null
  closed: boolean
  total: number
  truncated: boolean
  cached: boolean
  cards: BoardCard[]
}

/** One item of a project's pending queue (core c81652d), in start order. */
export type QueueItem = {
  position: number
  source: 'request' | 'board' | 'job' | 'held'
  kind: string
  target: string
  priority: string
  epic: string | null
  job_id: string | null
  waiting_on: string
}

export type Queue = {
  agents: { running: number; cap: number }
  board: { swept_at: string | null; note: string }
  holds: string[]
  items: QueueItem[]
  truncated: boolean
}

/** The plane's last merge decision for one pull request (spec 037 US4). */
export type PullSnapshot = {
  repo: string
  number: number
  url: string | null
  title: string
  head: string | null
  base: string | null
  decision: string
  reasons: string[]
  captured_at: string
}

export type Pulls = { pulls: PullSnapshot[]; truncated: boolean }

/** An authoring session's state (spec 042 FR-004). */
export type AuthoringState =
  | 'open'
  | 'turn_queued'
  | 'turn_running'
  | 'proposed'
  | 'filing'
  | 'filed'
  | 'failed'
  | 'closed'

export type AuthoringKind = 'authoring' | 'setup'

export type AuthoringChoice = {
  id: string
  provider: string | null
  model: string | null
  reasoning: string | null
  default: boolean
}

/** The project's `issue_authoring` route: whether a conversation may start. */
export type AuthoringRouteView = {
  ok: boolean
  provider: string | null
  model: string | null
  reason: string | null
  choices?: AuthoringChoice[]
}

/** One conversation in the project's list (contracts/authoring-api.md). */
export type AuthoringSessionSummary = {
  id: string
  kind: AuthoringKind
  /** The first 80 characters of the first person message, or "". */
  title: string
  state: AuthoringState
  /** Null once the starter's account is gone. */
  created_by: { login: string } | null
  created_at: string
  updated_at: string
  /** `owner/repo#N` references once filed. */
  filed: { epic: string | null; issues: string[] } | null
}

/** Newest first, with the route view. */
export type AuthoringList = { sessions: AuthoringSessionSummary[]; route: AuthoringRouteView }

/** One conversation in the active workspace's project-labelled history. */
export type WorkspaceAuthoringSessionSummary = {
  id: string
  project_id: string
  project_name: string
  title: string
  state: AuthoringState
  created_at: string
  updated_at: string
}

/** Every active-workspace conversation, in the service's deterministic order. */
export type WorkspaceAuthoringList = { sessions: WorkspaceAuthoringSessionSummary[] }

/** One transcript entry; `content` is Markdown (person, assistant) or a plane note. */
export type AuthoringMessage = {
  seq: number
  role: 'person' | 'assistant' | 'plane'
  content: string
  choices: string[] | null
  created_at: string
}

/** The session's live turn: queued or running, the claiming runner, and
 * whether any online runner serves the project (FR-020). */
export type AuthoringLiveTurn = {
  state: 'queued' | 'running'
  job_id: string
  runner: { id: string; name: string } | null
  runner_available: boolean
}

/** One planned issue of a proposal (contracts/turn-result.md): an epic, a
 * story under an epic (`parent`) or a standalone issue. */
export type ProposalItem = {
  index: number
  kind: 'epic' | 'story' | 'standalone'
  repo: string
  title: string
  body: string
  priority: string
  spec_anchor?: string | null
  integration_branch?: string | null
  parent?: number | null
  /** Indices in the same proposal or `owner/repo#N` references. */
  blocked_by?: (number | string)[]
  size_upper_bound?: number | null
  verification_minutes?: number | null
  human?: boolean
  assignees?: string[]
  url?: string | null
}

/** The agent's proposal; `validation` lists the plane's refusals as `items[i]: rule`. */
export type AuthoringProposal = { items: ProposalItem[]; discarded: boolean; validation: string[] }

export type Verification = {
  name: string
  command: string
  exit_status: number | null
  seconds: number
  note: '' | 'timeout' | 'budget' | 'not_prepared'
}

type PlanPull = { title: string; body: string }
export type PlanWrite = { index: number; repo: string } & (
  | { kind: 'labels' }
  | {
      kind: 'file'
      path: string
      content: string
      replaces: boolean
      commands?: { name: string; command: string }[]
      verification?: Verification[]
      pr?: PlanPull
    }
  | { kind: 'control_bootstrap'; files: Record<string, string>; pr: PlanPull }
)

/** The setup agent's read-only plan; validation names `writes[i]: rule`. */
export type WritePlan = { plan: 1; writes: PlanWrite[]; discarded: boolean; validation: string[] }

/** Per-item filing progress keyed by item index: filed, failed, or absent
 * (pending). A filed item whose links failed keeps its issue beside the error. */
export type AuthoringFiling = {
  items: Record<string, {
    issue: string
    url?: string | null
    error?: string
    assignees?: string[]
    not_assigned?: string[]
    assign_error?: string
  } | { error: string }>
  merge: string | null
  confirmed_by: { login: string } | null
}

type SetupStep = 'done' | { error: string }
type SetupPull = { ref: string; url?: string | null } | { error: string }
export type SetupFiling = {
  repos: Record<string, { labels?: SetupStep; pr?: SetupPull | null }>
  confirmed_by: { login: string } | null
}

/** A conversation with its transcript (contracts/authoring-api.md). */
export type ChatModel = string

export type AuthoringSession = AuthoringSessionSummary & {
  model?: ChatModel | null
  messages: AuthoringMessage[]
  live_turn: AuthoringLiveTurn | null
  /** The pinned spec on the authoring branch, once proposed. */
  spec?: { repo: string; sha: string; path: string; url: string } | null
  authoring_branch?: string | null
  proposal?: AuthoringProposal | null
  plan?: WritePlan | null
  filing?: AuthoringFiling | SetupFiling | null
}

type SetupCoverage = Record<AppKey, boolean>
type SetupFiles = Record<string, boolean>

/** Read-time setup state; it is never stored or cached (spec 044 F044-5). */
export type SetupFacts = {
  facts: number
  read_at: string
  project: { id: string; name: string; slug: string; status: 'active' | 'paused'; paused_reason: string | null }
  org: { id: number; login: string; owner: boolean }
  installations: Record<AppKey, Pick<Installation, 'installation_id' | 'status' | 'repository_selection'> | null>
  board: {
    number: number
    title?: string
    url?: string
    closed?: boolean
    ready?: boolean
    fields?: Record<'Status' | 'Priority', { present: boolean; missing: string[] }>
    error?: 'unreadable' | 'closed' | 'not_found'
  }
  control_repo: {
    id: number
    full_name: string
    default_branch: string
    private: boolean
    coverage: SetupCoverage
    covered: boolean
    files: SetupFiles | null
    profiles: string[] | null
    error: 'unreadable' | 'not_found' | 'unavailable' | null
  }
  repos: Array<{
    id: number
    full_name: string
    default_branch: string
    private: boolean
    archived: boolean
    coverage: SetupCoverage
    covered: boolean
    files: SetupFiles | null
    labels: { missing: string[] | null; unchecked: boolean } | null
    profile: boolean
    error: 'unreadable' | 'not_found' | 'unavailable' | 'unchecked' | null
  }>
  labels_required: string[]
  runners: Array<{
    id: string
    name: string
    status: 'online' | 'offline' | 'draining' | 'pending'
    protocol: number
    runtimes: string[]
    login: Record<string, 'ok' | 'failed' | 'inconclusive' | 'unreported'>
    serves_project: boolean
  }>
  routes: Record<string, { ok: boolean; provider: string | null; model: string | null; reason: string | null }>
  scaffold: { ref: string; version: number }
}

export type JobCreate = {
  kind: string
  repo_id?: number
  issue?: number
  pr?: number
  priority?: string
}
