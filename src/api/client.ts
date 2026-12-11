// The one place the console talks to the API.
//
// * Every request is credentialed (`credentials: 'include'`): the session is an
//   HttpOnly cookie on the API host that the browser carries for us; the
//   console never sees it.
// * Every mutation carries `X-CSRF-Token`, taken from `GET /api/v1/me` and
//   held in this module's memory only — never in web storage,
//   so a reload re-fetches it (decision D24). The browser adds the Origin.
// * Failures become typed `ApiError`s. 401 and 502/503 are also broadcast so
//   the shell can send the user to sign-in or show a banner without every
//   page handling them.

import { API_URL } from '../config'

export type ErrorKind =
  | 'unauthorized' // 401: not signed in / session expired
  | 'forbidden' // 403: CSRF or Origin refused
  | 'not_found' // 404: unknown or foreign id (the API never says which)
  | 'invalid' // 422: validation / rule refused, message is user-facing
  | 'conflict' // 409
  | 'github' // 502: GitHub failed or is unavailable
  | 'unavailable' // 503: the plane's state store is down
  | 'network' // no response at all
  | 'other'

export class ApiError extends Error {
  readonly status: number
  readonly kind: ErrorKind
  readonly problems: string[]

  constructor(status: number, message: string, problems: string[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.problems = problems
    this.kind = kindOf(status)
  }
}

function kindOf(status: number): ErrorKind {
  switch (status) {
    case 0:
      return 'network'
    case 401:
      return 'unauthorized'
    case 403:
      return 'forbidden'
    case 404:
      return 'not_found'
    case 409:
      return 'conflict'
    case 422:
      return 'invalid'
    case 502:
      return 'github'
    case 503:
      return 'unavailable'
    default:
      return 'other'
  }
}

let csrfToken: string | null = null

export function setCsrfToken(token: string | null): void {
  csrfToken = token
}

type Listener = (error: ApiError) => void
const listeners = new Set<Listener>()

/** Subscribe to 401 / 502 / 503 / network failures (the shell's banners and
 * sign-in redirect). Returns an unsubscribe function. */
export function onApiFailure(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

type Recovery = () => void
const recoveries = new Set<Recovery>()
// Set by a broadcast 502 / 503 / network failure, cleared by the next 2xx:
// the pages keep polling through an outage, so the first answer that comes
// back is the recovery signal and the shell's banner needs no click.
let outage = false

/** Subscribe to the first successful response after a broadcast failure.
 * Returns an unsubscribe function. */
export function onApiRecovery(listener: Recovery): () => void {
  recoveries.add(listener)
  return () => recoveries.delete(listener)
}

const SAFE = new Set(['GET', 'HEAD'])

type PydanticIssue = { loc?: unknown[]; msg?: string }

/** FastAPI answers `{"detail": "…"}` for rule refusals and
 * `{"detail": [{loc, msg}, …]}` for request validation. */
async function readError(response: Response): Promise<ApiError> {
  let message = response.statusText || `HTTP ${response.status}`
  let problems: string[] = []
  try {
    const body = (await response.json()) as { detail?: unknown; reason?: unknown }
    if (typeof body.detail === 'string') {
      message = body.detail
    } else if (Array.isArray(body.detail)) {
      problems = (body.detail as PydanticIssue[]).map((issue) => {
        const where = Array.isArray(issue.loc)
          ? issue.loc.filter((part) => part !== 'body').join('.')
          : ''
        return where ? `${where}: ${issue.msg ?? 'invalid'}` : (issue.msg ?? 'invalid')
      })
      message = problems[0] ?? 'The request was not valid.'
    } else if (typeof body.reason === 'string' && body.reason) {
      // ATC's route refusal: `{"error": "route", "reason": "…"}`.
      message = body.reason
    }
  } catch {
    // Not JSON (a proxy error page): keep the status text.
  }
  return new ApiError(response.status, message, problems)
}

export type RequestOptions = {
  body?: unknown
  signal?: AbortSignal
  /** Do not broadcast a 401 (the session bootstrap handles its own). */
  quiet?: boolean
  /** Do not broadcast a 502/503: the caller shows the refusal in its own panel. */
  local?: boolean
}

export async function request<T>(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (!SAFE.has(method)) {
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken
  }
  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
    const error = new ApiError(0, `Autop API unreachable at ${API_URL}`)
    outage = true
    listeners.forEach((l) => l(error))
    throw error
  }
  if (!response.ok) {
    const error = await readError(response)
    const broadcast =
      (error.kind === 'unauthorized' && !options.quiet) ||
      ((error.kind === 'github' || error.kind === 'unavailable') && !options.local)
    if (broadcast) {
      if (error.kind !== 'unauthorized') outage = true
      listeners.forEach((l) => l(error))
    }
    throw error
  }
  if (outage) {
    outage = false
    recoveries.forEach((l) => l())
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body: unknown, options?: RequestOptions) =>
    request<T>('PUT', path, { ...options, body }),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, { body }),
  delete: <T = void>(path: string, body?: unknown) => request<T>('DELETE', path, { body }),
}

/** A user-facing sentence for any thrown value. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.kind) {
      case 'not_found':
        return 'Not found. It may have been deleted, or it is not part of your workspace.'
      case 'forbidden':
        return 'The request was refused (session check failed). Reload the page and try again.'
      case 'github':
        return 'GitHub did not answer as expected. Try again in a minute.'
      case 'unavailable':
        return 'Autop is temporarily unavailable. Try again in a minute.'
      default:
        return error.message
    }
  }
  if (error instanceof Error) return error.message
  return 'Something went wrong.'
}
