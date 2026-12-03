import type { JSX, ReactNode } from 'react'

// Inline outline glyphs for the main navigation (spec 015 US2). They are
// bundled markup drawn in currentColor, so they follow hover, current and
// forced-colour states and need no request or CSP change; the link's text
// stays its accessible name.
function icon(children: ReactNode) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="nav__icon"
    >
      {children}
    </svg>
  )
}

export type NavIconName = 'chat' | 'overview' | 'orgs' | 'projects' | 'runners' | 'jobs'

export const NAV_ICONS: Record<NavIconName, () => JSX.Element> = {
  chat: () => icon(<path d="M21 11a8 8 0 0 1-8 8H7l-4 3V11a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8ZM8 10h8M8 14h5" />),
  // A grid of four tiles.
  overview: () => icon(<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />),
  // A building with windows and a door.
  orgs: () =>
    icon(
      <>
        <rect x="5" y="3" width="14" height="18" rx="1" />
        <path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M11 21v-3h2v3" />
      </>,
    ),
  // A folder.
  projects: () =>
    icon(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />),
  // A terminal prompt.
  runners: () =>
    icon(
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 9l3 3-3 3M12 15h5" />
      </>,
    ),
  // A bulleted list.
  jobs: () => icon(<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />),
}
