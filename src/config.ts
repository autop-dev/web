// The console talks to exactly one origin: the ATC API. It is injected at build
// time (VITE_API_URL) so the same bundle can target a local plane in
// development and api.autop.dev in production; nothing else is configurable
// from the browser.
const raw = import.meta.env.VITE_API_URL as string | undefined

export const API_URL = (raw && raw.trim() !== '' ? raw : 'http://127.0.0.1:8000').replace(
  /\/+$/,
  '',
)

// Links out to GitHub are built from this host only; anything the API hands us
// that does not start with it is not rendered as a link.
export const GITHUB_WEB = 'https://github.com'

// The three vendor Apps (decision D18/D19). Used only for the empty-state
// install links before any organisation is linked; once one is, the API's
// per-organisation install URLs are used instead.
export const APP_SLUGS = {
  atc: 'autop-atc',
  coder: 'autop-coder',
  reviewer: 'autop-reviewer',
} as const

export type AppKey = keyof typeof APP_SLUGS

export const APP_LABELS: Record<AppKey, string> = {
  atc: 'Autop ATC',
  coder: 'Autop Coder',
  reviewer: 'Autop Reviewer',
}

export const APP_KEYS: AppKey[] = ['atc', 'coder', 'reviewer']

// Runtimes the plane accepts in a runner policy (atc/store/runners.py RUNTIMES).
export const RUNTIMES = ['claude', 'codex', 'gemini', 'kimi'] as const // D32

/** The sign-in hand-off: the API starts GitHub OAuth and redirects back to
 * `return_to` (a console path) on success, or to /signin?error=… on failure. */
export function signInUrl(returnTo = '/'): string {
  const params = new URLSearchParams({ return_to: returnTo })
  return `${API_URL}/auth/github/start?${params.toString()}`
}

export const SIGN_IN_URL = `${API_URL}/auth/github/start`
