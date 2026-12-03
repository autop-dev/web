import { GITHUB_WEB } from '../config'

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never'
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return 'unknown'
  const seconds = Math.round((now - then) / 1000)
  const abs = Math.abs(seconds)
  const suffix = seconds >= 0 ? 'ago' : 'from now'
  if (abs < 10) return 'just now'
  if (abs < 60) return `${abs}s ${suffix}`
  if (abs < 3600) return `${Math.round(abs / 60)}m ${suffix}`
  if (abs < 86400) return `${Math.round(abs / 3600)}h ${suffix}`
  return `${Math.round(abs / 86400)}d ${suffix}`
}

export function absoluteTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString()
}

const DATE_TIME = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** A full date and time in the viewer's locale, such as `2 Oct 2026, 12:01`. */
export function dateTime(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : DATE_TIME.format(date)
}

const UNITS: [string, number][] = [
  ['d', 86400],
  ['h', 3600],
  ['m', 60],
  ['s', 1],
]

/** Whole seconds as their two largest units: `45s`, `1m 5s`, `2h 3m`, `1d 4h`. */
export function duration(seconds: number): string {
  let rest = Math.max(0, Math.floor(seconds))
  const parts = UNITS.map(([unit, size]) => {
    const count = Math.floor(rest / size)
    rest -= count * size
    return [count, unit] as const
  })
  const first = parts.findIndex(([count]) => count > 0)
  if (first === -1) return '0s'
  return parts
    .slice(first, first + 2)
    .filter(([count]) => count > 0)
    .map(([count, unit]) => `${count}${unit}`)
    .join(' ')
}

/** At most one decimal, a trailing `.0` dropped: `45`, `12.3`. */
const oneDecimal = (n: number) => String(Math.round(n * 10) / 10)

/** Bytes as decimal gigabytes (10⁹), without the unit: `0.3`, `184`. */
export const gb = (bytes: number) => oneDecimal(bytes / 1e9)

/** A 0–1 ratio as a percentage, without the unit: `45`, `76.9`. */
export const percent = (x: number) => oneDecimal(x * 100)

const SEGMENT = /^[A-Za-z0-9._-]+$/

/** Only GitHub web URLs are ever rendered as links; anything else (including
 * `javascript:` or another host) is shown as text by the caller. */
export function safeGithubUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const base = new URL(GITHUB_WEB)
    if (url.protocol !== 'https:' || url.host !== base.host) return null
    return url.toString()
  } catch {
    return null
  }
}

export function repoUrl(fullName: string): string | null {
  const [owner, name, ...rest] = fullName.split('/')
  const segment = (part: string | undefined) => !!part && SEGMENT.test(part) && !/^\.+$/.test(part)
  if (rest.length || !segment(owner) || !segment(name)) return null
  return `${GITHUB_WEB}/${owner}/${name}`
}

/** `acme/api#12`, or the plane's escalation scopes `issue:acme/api#12` and
 * `pr:acme/api#57` (atc `_record_escalation`); anything else is null. */
export function parseTarget(target: string): { repo: string; number: string; kind: 'issue' | 'pr' } | null {
  const m = /^(?:(issue|pr):)?([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)#(\d+)$/.exec(target)
  if (!m || !repoUrl(m[2])) return null
  return { repo: m[2], number: m[3], kind: m[1] === 'pr' ? 'pr' : 'issue' }
}

/** The issue or pull request page by the target's `issue:`/`pr:` scope; a
 * bare reference uses /issues/N, which GitHub redirects to /pull/N. */
export function targetUrl(target: string): string | null {
  // A runner target (`runner:<id>/runtime:<rt>`) has no GitHub page.
  if (target.startsWith('runner:')) return null
  const t = parseTarget(target)
  if (!t) return null
  return `${repoUrl(t.repo)}/${t.kind === 'pr' ? 'pull' : 'issues'}/${t.number}`
}

/** The bare `owner/repo#N` reference, or the target unchanged as text. */
export function targetLabel(target: string): string {
  const t = parseTarget(target)
  return t ? `${t.repo}#${t.number}` : target
}

/** A job target's GitHub page: an issue or pull request, else a bare
 * `owner/repo` repository; `retro:project`, `noop:marker` and anything
 * malformed get no link. */
export function jobTargetUrl(target: string): string | null {
  return targetUrl(target) ?? repoUrl(target)
}

export function orgBoardUrl(org: string, number: number): string | null {
  if (!SEGMENT.test(org) || !Number.isInteger(number) || number <= 0) return null
  return `${GITHUB_WEB}/orgs/${org}/projects/${number}`
}

/** An organisation's settings page for one App installation, where the
 * customer chooses which repositories that App may reach. */
export function installationSettingsUrl(org: string, installationId: number): string | null {
  if (!SEGMENT.test(org) || !Number.isInteger(installationId) || installationId <= 0) return null
  return `${GITHUB_WEB}/organizations/${org}/settings/installations/${installationId}`
}

export function orgBoardsUrl(org: string): string | null {
  return SEGMENT.test(org) ? `${GITHUB_WEB}/orgs/${org}/projects` : null
}

/** Decision D41: the project's control repository is `<project>-autopilot`
 * in its organisation, created by Autop ATC on request when the installation
 * may (spec 032) or by the customer from a prefilled GitHub form. */
export function controlRepoName(slug: string): string {
  return `${slug}-autopilot`
}

export function newControlRepoUrl(org: string, slug: string): string {
  const params = new URLSearchParams({
    owner: org,
    name: controlRepoName(slug),
    visibility: 'private',
    description: 'Autop control repository: specs, decisions and playbook',
  })
  return `${GITHUB_WEB}/new?${params.toString()}`
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
}

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/

// Terminal control sequences and other non-printing characters are dropped
// before a log line is shown: logs are data, never markup or terminal input.
// eslint-disable-next-line no-control-regex
const CONTROL = /\u001b\[[0-9;?]*[ -/]*[@-~]|[\u0000-\u0008\u000b-\u001f\u007f]/g

export function cleanLogText(value: string): string {
  return value.replace(CONTROL, '')
}

export function eventText(detail: Record<string, unknown>): string {
  for (const key of ['line', 'message', 'headline', 'summary', 'reason']) {
    const value = detail[key]
    if (typeof value === 'string' && value !== '') return cleanLogText(value)
  }
  const keys = Object.keys(detail)
  if (keys.length === 0) return ''
  return cleanLogText(JSON.stringify(detail))
}

const isCount = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0
const isAmount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
const isText = (value: unknown) => typeof value === 'string'

// The run telemetry a runtime reports while it works, and what a valid value
// of each field looks like.
const RUN_TELEMETRY: Record<string, (value: unknown) => boolean> = {
  num_turns: isCount,
  input_tokens: isCount,
  output_tokens: isCount,
  cache_read_tokens: isCount,
  cache_creation_tokens: isCount,
  usage_reported: (value) => typeof value === 'boolean',
  duration_ms: isAmount,
  cost_usd: isAmount,
  model: isText,
  session_id: isText,
}

/** A `detail` event that is nothing but valid run telemetry — usage counters,
 * model name and session id — says nothing an operator can read, so the log
 * leaves it out. Anything else stays visible: an unknown key, a malformed
 * value, an empty payload or another kind. */
export function isRunTelemetry(event: { kind: unknown; detail: unknown }): boolean {
  const { kind, detail } = event
  if (kind !== 'detail' || typeof detail !== 'object' || detail === null || Array.isArray(detail)) return false
  const entries = Object.entries(detail)
  return (
    entries.length > 0 &&
    entries.every(([key, value]) => Object.hasOwn(RUN_TELEMETRY, key) && RUN_TELEMETRY[key](value))
  )
}

const PAUSED_REASONS: Record<string, string> = {
  control_repo_uncovered: 'waiting for App access to the control repository',
  ownership_lost: 'ownership of the organisation lost',
}

/** A project's paused reason as a reader-facing phrase. */
export function pausedReasonText(reason: string | null): string | null {
  if (!reason) return null
  return Object.hasOwn(PAUSED_REASONS, reason) ? PAUSED_REASONS[reason] : reason.replace(/_/g, ' ')
}
