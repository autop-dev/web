import { useEffect, useState } from 'react'

import { BrandMark } from '../components/BrandMark'
import { ExternalLink } from '../components/ExternalLink'
import { API_URL, GITHUB_WEB, signInUrl } from '../config'
import { Link } from '../components/Link'
import { useLocation } from '../lib/router'
import { useSession } from '../lib/session'
import { PageHeader } from '../components/ui'
import { OrgGuideLink } from './OrgGuide'

type Health = { status: string; version: string }

// Error codes the API's OAuth callback redirects with (atc/auth/oauth.py).
const ERRORS: Record<string, string> = {
  denied: 'GitHub sign-in was cancelled. Nothing was changed.',
  state:
    'That sign-in link expired or was opened in another browser. Start again from this page.',
  github: 'GitHub did not complete the sign-in. Try again in a minute.',
  unavailable: 'Autop is temporarily unavailable. Try again in a minute.',
}

const RETURN_ORIGIN = 'https://app.autop.invalid'

function safeReturnTo(value: string | null): string {
  if (!value?.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/'
  try {
    const parsed = new URL(value, RETURN_ORIGIN)
    const canonical = `${parsed.pathname}${parsed.search}${parsed.hash}`
    return parsed.origin === RETURN_ORIGIN
      && canonical.startsWith('/')
      && !canonical.startsWith('//')
      && !canonical.includes('\\')
      ? canonical
      : '/'
  } catch { return '/' }
}

export default function SignInPage() {
  const { search } = useLocation()
  const { state } = useSession()
  const current = state.status === 'signed_in' ? state.me.tenant.login : null
  const attempted = search.get('login')
  const [health, setHealth] = useState<Health | 'unreachable' | null>(null)
  const code = search.get('error')
  const safeReturn = safeReturnTo(search.get('return_to'))

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${API_URL}/healthz`, { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<Health>) : Promise.reject(new Error(String(r.status)))))
      .then(setHealth)
      .catch(() => {
        if (!controller.signal.aborted) setHealth('unreachable')
      })
    return () => controller.abort()
  }, [])

  return (
    <main className="signin" id="main">
      <PageHeader
        title={<><BrandMark />Autop</>}
        subtitle="Your projects, on autopilot."
      />

      {code && (
        <section className="panel panel--error signin__outcome" role="alert" data-testid="signin-error">
          <strong>Sign-in did not finish.</strong>
          <p>{ERRORS[code] ?? 'Sign-in failed. Try again.'}</p>
        </section>
      )}
      {search.get('waitlist') && (
        <section className="panel panel--notice signin__outcome" role="status" data-testid="signin-waitlist">
          {attempted ? (
            <p>
              <strong>
                GitHub signed you in as <code>{attempted}</code>, which has no Autop account.
              </strong>
            </p>
          ) : (
            <p>
              <strong>You&rsquo;re on the waitlist.</strong>
            </p>
          )}
          <p>
            Access is by invitation for now. We noted this
            GitHub account; sign in again once it has been invited.
          </p>
          <p data-testid="signin-other-account">
            Meant to use a different GitHub account
            {current ? (
              <>
                {' '}
                such as <code>{current}</code>
              </>
            ) : null}
            ? Sign out on{' '}
            <ExternalLink href={`${GITHUB_WEB}/logout`}>github.com</ExternalLink>
            , sign in there with that account, then sign in here again. Organisations are linked
            only for the GitHub account you sign in with, and only where it is an owner.
          </p>
          <p>
            Repositories on a personal account?{' '}
            <OrgGuideLink>Why Autop needs an organisation, and how to move them</OrgGuideLink>
          </p>
        </section>
      )}
      {current && (code || search.get('waitlist')) && (
        <section className="panel signin__outcome" role="status" data-testid="signin-still-signed-in">
          You are still signed in to Autop as <code>{current}</code>; nothing changed in your
          workspace. <Link to="/">Back to the console</Link>
        </section>
      )}
      {search.get('signed_out') && (
        <div className="panel panel--notice" role="status">
          You are signed out.
        </div>
      )}

      <section aria-labelledby="signin" className="panel">
        <h2 id="signin">Sign in</h2>
        <p>
          Sign in with your own GitHub account to open workspaces you own or have been invited
          to view. Owners connect organisations they own; Viewers do not need to own an
          organisation. Autop reads your identity and discards the GitHub token right after.
        </p>
        <p>
          During alpha, every Owner and Viewer must first be admitted, sign in separately, and
          then have Viewer access added by an operator when invited.
        </p>
        <p className="muted">
          Repositories on your personal account? <OrgGuideLink>See how to move them</OrgGuideLink>
          .
        </p>
        {safeReturn !== '/' && <p className="muted" data-testid="signin-return-summary">
          After GitHub, you will return to the requested page in this console.
        </p>}
        <a className="btn btn--primary btn--large" href={signInUrl(safeReturn)}>
          Sign in with GitHub
        </a>
      </section>

      <footer className="muted">
        <span data-testid="api-status">
          {health === null && 'Checking API…'}
          {health === 'unreachable' && `API unreachable at ${API_URL}`}
          {health !== null && health !== 'unreachable' && `API ${health.version} ${health.status}`}
        </span>
      </footer>
    </main>
  )
}
