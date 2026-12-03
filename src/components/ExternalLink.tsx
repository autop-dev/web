import type { ReactNode } from 'react'

/** True when the URL's host is github.com or one of its subdomains. */
function opensGitHub(href: string): boolean {
  try {
    const host = new URL(href).host
    return host === 'github.com' || host.endsWith('.github.com')
  } catch {
    return false
  }
}

/** A link that leaves the console in a new tab, marked by the standard
 * external-link icon: a square with an arrow pointing out. `href` must already
 * be validated by the caller (safeGithubUrl / httpsUrl); this component
 * renders whatever it is given.
 * The glyph is hidden from assistive technology; the suffix says where the
 * link goes. The glyph's wrapper carries a word joiner (App.css) so it wraps
 * with the link's last word instead of alone. */
export function ExternalLink({
  href,
  children,
  'aria-label': ariaLabel,
}: {
  href: string
  children: ReactNode
  'aria-label'?: string
}) {
  const suffix = opensGitHub(href) ? ' (opens GitHub)' : ' (opens in a new tab)'
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={ariaLabel && `${ariaLabel}${suffix}`}>
      {children}
      <span className="ext-link__mark" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
          className="ext-link__glyph"
        >
          {/* Lucide "external-link" (ISC). */}
          <path d="M15 3h6v6" />
          <path d="M10 14 21 3" />
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        </svg>
      </span>
      <span className="visually-hidden">{suffix}</span>
    </a>
  )
}
