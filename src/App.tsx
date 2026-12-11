import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { ChatHistory } from './components/ChatHistory'
import { ActionButton } from './components/ActionButton'
import { BrandMark } from './components/BrandMark'
import { NewChatButton } from './components/ChatControls'
import { ErrorPanel, Loading, PageHeader } from './components/ui'
import { match, navigate, navigateUnblocked, useLocation, useRouteFocus } from './lib/router'
import { Link } from './components/Link'
import { NAV_ICONS, type NavIconName } from './components/NavIcons'
import { SessionProvider } from './components/SessionProvider'
import { AccountMenu } from './components/AccountMenu'
import { signInPath, useSession } from './lib/session'
import { readSidebarCollapsed, writeSidebarCollapsed } from './lib/sidebarPreference'
import ChatPage from './pages/Chat'
import AuthoringSessionPage from './pages/AuthoringSession'
import JobDetailPage from './pages/JobDetail'
import JobsPage from './pages/Jobs'
import NotFoundPage from './pages/NotFound'
import CollaborateGuidePage from './pages/CollaborateGuide'
import OrgGuidePage from './pages/OrgGuide'
import OrgsPage, { OrgDetailPage } from './pages/Orgs'
import OverviewPage from './pages/Overview'
import ProjectPage from './pages/Project'
import ProjectNewPage from './pages/ProjectNew'
import ProjectsPage from './pages/Projects'
import RunnerDetailPage from './pages/RunnerDetail'
import RunnerEditPage from './pages/RunnerEdit'
import RunnerNewPage from './pages/RunnerNew'
import RunnersPage from './pages/Runners'
import SignInPage from './pages/SignIn'
import AdminMembersPage from './pages/AdminMembers'
import './App.css'
import './styles/shell.css'
import './styles/chat.css'

// Guides read without a session: people whose repositories are still on a
// personal account may have no Autop account yet, and the collaboration
// cheat sheet is for any repository collaborator, not only the tenant.
const GUIDE_PATH = '/guide/organisations'
const COLLABORATE_PATH = '/guide/collaborate'
const PUBLIC_GUIDES: Record<string, () => ReactNode> = {
  [GUIDE_PATH]: () => <OrgGuidePage />,
  [COLLABORATE_PATH]: () => <CollaborateGuidePage />,
}

type Route = {
  path: string
  render: (params: Record<string, string>) => ReactNode
  access?: 'owner' | 'project'
}

function AdminMembersRoute() {
  const { platformAdmin } = useSession()
  return platformAdmin ? <AdminMembersPage /> : <NotFoundPage />
}

function AdminWaitlistRedirect() {
  const { platformAdmin } = useSession()
  useEffect(() => { if (platformAdmin) navigate('/admin/members', { replace: true }) }, [platformAdmin])
  return platformAdmin ? <Loading label="Opening members…" /> : <NotFoundPage />
}

function ReadOnlyRoute() {
  return (
    <>
      <PageHeader title="Read-only workspace" />
      <p>Only the workspace owner can use this management page.</p>
      <p>
        <Link to="/">Return to the workspace overview</Link>.
      </p>
    </>
  )
}

function MemberUnavailableRoute({ children }: { children?: ReactNode }) {
  const { state } = useSession()
  if (state.status !== 'signed_in' || state.workspace.role !== 'member') return children ?? null
  return (
    <>
      <PageHeader title="Not available to project members" />
      <p>Workspace management is only available to the workspace owner.</p>
      <p>
        <Link to="/projects">Go to Projects</Link>.
      </p>
    </>
  )
}

// GitHub sends the installer back to the ATC App's Setup URL
// (https://app.autop.dev/setup?installation_id=…&setup_action=…, see
// specs/001-atc-platform/github-apps.md). The installation itself arrives by
// webhook (D23), so the page to land on is Organisations; the query carries
// nothing the console needs and is dropped.
function SetupRedirect() {
  useEffect(() => navigate('/orgs', { replace: true }), [])
  return <Loading label="Opening organisations…" />
}

function ProjectBoardRedirect({ id }: { id: string }) {
  useEffect(() => navigate(`/projects/${encodeURIComponent(id)}`, { replace: true }), [id])
  return <Loading label="Opening project…" />
}

function ProjectSectionRedirect({ id, to }: { id: string; to: string }) {
  useEffect(() => navigate(`/projects/${encodeURIComponent(id)}/${to}`, { replace: true }), [id, to])
  return <Loading label="Opening project…" />
}

function ProjectAboutRedirect({ id }: { id: string }) {
  const { canManageProject } = useSession()
  return <ProjectSectionRedirect id={id} to={canManageProject ? 'settings' : 'jobs'} />
}

const ROUTES: Route[] = [
  { path: '/chat', render: () => <ChatPage />, access: 'owner' },
  { path: '/', render: () => <OverviewPage /> },
  { path: '/orgs', render: () => <MemberUnavailableRoute><OrgsPage /></MemberUnavailableRoute> },
  {
    path: '/orgs/:id',
    render: (p) => <MemberUnavailableRoute><OrgDetailPage key={p.id} id={p.id} /></MemberUnavailableRoute>,
  },
  { path: GUIDE_PATH, render: () => <OrgGuidePage /> },
  { path: COLLABORATE_PATH, render: () => <CollaborateGuidePage /> },
  { path: '/setup', render: () => <SetupRedirect />, access: 'owner' },
  { path: '/projects', render: () => <ProjectsPage /> },
  { path: '/projects/new', render: () => <ProjectNewPage />, access: 'owner' },
  // A project opens on Jobs; the retired Work and About addresses redirect.
  { path: '/projects/:id', render: (p) => <ProjectPage key={p.id} id={p.id} section="jobs" /> },
  { path: '/projects/:id/work', render: (p) => <ProjectSectionRedirect key={p.id} id={p.id} to="jobs" /> },
  { path: '/projects/:id/pulls', render: (p) => <ProjectPage key={p.id} id={p.id} section="pulls" /> },
  { path: '/projects/:id/jobs', render: (p) => <ProjectPage key={p.id} id={p.id} section="jobs" /> },
  { path: '/projects/:id/about', render: (p) => <ProjectAboutRedirect key={p.id} id={p.id} /> },
  { path: '/projects/:id/runners', render: (p) => <ProjectPage key={p.id} id={p.id} section="runners" />, access: 'project' },
  { path: '/projects/:id/members', render: (p) => <ProjectPage key={p.id} id={p.id} section="members" />, access: 'owner' },
  { path: '/projects/:id/settings', render: (p) => <ProjectPage key={p.id} id={p.id} section="settings" />, access: 'project' },
  { path: '/projects/:id/advanced', render: (p) => <ProjectPage key={p.id} id={p.id} section="advanced" />, access: 'project' },
  { path: '/projects/:id/board', render: (p) => <ProjectBoardRedirect key={p.id} id={p.id} /> },
  { path: '/projects/:id/authoring', render: (p) => <ProjectPage key={p.id} id={p.id} section="chats" />, access: 'project' },
  {
    path: '/projects/:id/authoring/:sid',
    render: (p) => <AuthoringSessionPage key={`${p.id}/${p.sid}`} id={p.id} sid={p.sid} />,
    access: 'project',
  },
  { path: '/runners', render: () => <MemberUnavailableRoute><RunnersPage /></MemberUnavailableRoute> },
  { path: '/runners/new', render: () => <RunnerNewPage />, access: 'owner' },
  { path: '/runners/:id/edit', render: (p) => <RunnerEditPage key={p.id} id={p.id} />, access: 'owner' },
  {
    path: '/runners/:id',
    render: (p) => <MemberUnavailableRoute><RunnerDetailPage key={p.id} id={p.id} /></MemberUnavailableRoute>,
  },
  { path: '/jobs', render: () => <JobsPage /> },
  { path: '/jobs/:id', render: (p) => <JobDetailPage key={p.id} id={p.id} /> },
  { path: '/admin/members', render: () => <AdminMembersRoute /> },
  { path: '/admin/waitlist', render: () => <AdminWaitlistRedirect /> },
]

// Daily destinations in the order they are reached for: planning, what needs
// a person, the projects being worked on, then the plane's own records.
// Organisation administration follows the daily destinations in the same list.
type NavItem = { to: string; label: string; icon: NavIconName; platformAdminOnly?: boolean }
const NAV: NavItem[] = [
  { to: '/chat', label: 'Chat', icon: 'chat' },
  { to: '/', label: 'Overview', icon: 'overview' },
  { to: '/projects', label: 'Projects', icon: 'projects' },
  { to: '/jobs', label: 'Jobs', icon: 'jobs' },
  { to: '/runners', label: 'Runners', icon: 'runners' },
  { to: '/orgs', label: 'Organisations', icon: 'orgs' },
  { to: '/admin/members', label: 'Members', icon: 'jobs', platformAdminOnly: true },
]

// At or below this width the navigation is the phone drawer (shell.css).
const DRAWER_QUERY = '(max-width: 40rem)'

function subscribeDrawerWidth(onChange: () => void): () => void {
  const query = matchMedia(DRAWER_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function isCurrent(to: string, pathname: string): boolean {
  const chatting = /^\/projects\/[^/]+\/authoring\/[^/]+$/.test(pathname)
  if (to === '/chat') return pathname === '/chat' || chatting
  if (to === '/projects') return pathname === '/projects' || (pathname.startsWith('/projects/') && !chatting)
  return to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
}

function Banner() {
  const { banner, dismissBanner } = useSession()
  if (!banner) return null
  return (
    <div className={`banner banner--${banner.kind}`} role="alert">
      <span>{banner.message}</span>
      <ActionButton size="small" className="btn--ghost" onClick={dismissBanner}>
        Dismiss
      </ActionButton>
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { state, canManage, platformAdmin } = useSession()
  const { pathname, href, search } = useLocation()
  const chatting = canManage && (pathname === '/chat' || /^\/projects\/[^/]+\/authoring\/[^/]+$/.test(pathname))
  const projectId =
    pathname === '/projects/new'
      ? undefined
      : match('/projects/:id', pathname)?.id ??
        match('/projects/:id/work', pathname)?.id ??
        match('/projects/:id/pulls', pathname)?.id ??
        match('/projects/:id/jobs', pathname)?.id ??
        match('/projects/:id/about', pathname)?.id ??
        match('/projects/:id/runners', pathname)?.id ??
        match('/projects/:id/members', pathname)?.id ??
        match('/projects/:id/settings', pathname)?.id ??
        match('/projects/:id/advanced', pathname)?.id ??
        match('/projects/:id/board', pathname)?.id ??
        match('/projects/:id/authoring', pathname)?.id ??
        match('/projects/:id/authoring/:sid', pathname)?.id ??
        (pathname === '/chat' ? search.get('project') ?? undefined : undefined)
  const me = 'me' in state ? state.me : null
  const workspaceId = state.status === 'signed_in' ? state.workspace.id : null
  const workspaceName = state.status === 'signed_in' ? state.workspace.name : null
  const [workspaceAnnouncement, setWorkspaceAnnouncement] = useState('')
  const previousWorkspace = useRef(workspaceId)
  useEffect(() => {
    if (workspaceId && previousWorkspace.current !== workspaceId) {
      previousWorkspace.current = workspaceId
      setWorkspaceAnnouncement(
        workspaceName ? `Workspace changed to ${workspaceName}. Overview is now open.` : '',
      )
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
    }
  }, [workspaceId, workspaceName])
  // The drawer belongs to the page it was opened on, so any navigation
  // (a link, Back or Forward) closes it for good.
  const drawerKey = `${workspaceId}:${href}`
  const [openOn, setOpenOn] = useState<string | null>(null)
  if (openOn !== null && openOn !== drawerKey) setOpenOn(null)
  const open = openOn === drawerKey
  const toggleRef = useRef<HTMLButtonElement>(null)
  const navRef = useRef<HTMLElement>(null)
  // The desktop rail is remembered across reloads in this browser profile;
  // the phone drawer ignores it (shell.css).
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed)
  const drawerWidth = useSyncExternalStore(subscribeDrawerWidth, () => matchMedia(DRAWER_QUERY).matches)
  const toggleCollapsed = () =>
    setCollapsed((was) => {
      writeSidebarCollapsed(!was)
      return !was
    })
  const closeToToggle = () => {
    setOpenOn(null)
    toggleRef.current?.focus()
  }
  const renderLink = (item: NavItem) => {
    const Icon = NAV_ICONS[item.icon]
    return (
      <Link
        key={item.to}
        to={item.to}
        className="nav__link"
        title={collapsed && !drawerWidth ? item.label : undefined}
        aria-current={isCurrent(item.to, pathname) ? 'page' : undefined}
        onClick={closeToToggle}
      >
        <Icon />
        <span className="nav__label">{item.label}</span>
      </Link>
    )
  }

  useEffect(() => {
    if (!open) {
      // However the drawer closed, focus waits on "Menu" (until a new page's
      // heading takes it) rather than on a link the drawer now hides.
      const toggle = toggleRef.current
      if (toggle?.offsetParent && navRef.current?.contains(document.activeElement)) toggle.focus()
      return
    }
    // The drawer hangs from the bar's bottom edge, wherever a banner above
    // the bar or a wrapped brand has put it (shell.css).
    const bar = toggleRef.current?.closest('header')?.getBoundingClientRect()
    navRef.current?.style.setProperty('--drawer-top', `${Math.max(0, bar?.bottom ?? 0)}px`)
    navRef.current?.querySelector<HTMLElement>('select, a, button')?.focus()
    const narrow = matchMedia(DRAWER_QUERY)
    // Escape closes the drawer; Tab and Shift+Tab cycle inside its links,
    // wherever focus is (a tap on the drawer's padding leaves it on <body>).
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        setOpenOn(null)
        toggleRef.current?.focus()
        return
      }
      const links = [...(navRef.current?.querySelectorAll<HTMLElement>('select, a, button') ?? [])].filter((el) => el.offsetParent !== null)
      if (event.key !== 'Tab' || !links.length) return
      const at = links.indexOf(document.activeElement as HTMLAnchorElement)
      const wrap = event.shiftKey ? at <= 0 : at === -1 || at === links.length - 1
      if (!wrap) return
      event.preventDefault()
      links[event.shiftKey ? links.length - 1 : 0].focus()
    }
    // Widening past the drawer breakpoint closes it, so Tab is not trapped
    // in the desktop column.
    const onWiden = () => {
      if (!narrow.matches) setOpenOn(null)
    }
    document.addEventListener('keydown', onKey)
    narrow.addEventListener('change', onWiden)
    return () => {
      document.removeEventListener('keydown', onKey)
      narrow.removeEventListener('change', onWiden)
    }
  }, [open])

  return (
    <div className={`app app--shell${collapsed ? ' app--nav-collapsed' : ''}${chatting ? ' app--chat' : ''}`}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <ActionButton
          ref={toggleRef}
          size="small"
          className="btn--ghost menu-toggle"
          aria-expanded={open}
          aria-controls="side-nav"
          onClick={() => setOpenOn(open ? null : drawerKey)}
        >
          Menu
        </ActionButton>
        <Link to="/" className="brand" aria-label="Autop">
          <BrandMark /><span>Autop</span>
        </Link>
        {me && (
          <div className="account">
            {canManage && <NewChatButton projectId={projectId} />}
          </div>
        )}
      </header>
      <nav
        ref={navRef}
        id="side-nav"
        aria-label="Main"
        className={open ? 'nav nav--open' : 'nav'}
      >
        {NAV.filter((item) => {
          if (item.platformAdminOnly && !platformAdmin) return false
          if (item.to === '/chat') return canManage
          if (state.status === 'signed_in' && state.workspace.role === 'member') {
            return item.to !== '/runners' && item.to !== '/orgs'
          }
          return true
        }).map(renderLink)}
        <div className="nav__footer">
          <AccountMenu />
          <ActionButton
            size="small"
            className="btn--ghost nav__collapse"
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
            title={collapsed ? 'Expand menu' : 'Collapse menu'}
            aria-expanded={!collapsed}
            aria-controls="side-nav"
            onClick={toggleCollapsed}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M9 4v16" />
              <path d={collapsed ? 'm13 9 3 3-3 3' : 'm16 9-3 3 3 3'} />
            </svg>
          </ActionButton>
        </div>
      </nav>
      <div
        className={open ? 'nav-backdrop nav-backdrop--open' : 'nav-backdrop'}
        aria-hidden="true"
        onClick={closeToToggle}
      />
      <Banner />
      <main id="main" className="main">
        {children}
      </main>
      <p
        className="visually-hidden workspace-announcement"
        aria-live="polite"
        aria-atomic="true"
      >
        {workspaceAnnouncement}
      </p>
      {canManage && chatting && <ChatHistory key={workspaceId} />}
    </div>
  )
}

function Routes() {
  const { state, retry } = useSession()
  const location = useLocation()
  // Local tabs update their panel without resetting the project scroll or focus.
  const projectTab = location.pathname.match(/^\/projects\/([^/]+)(?:\/(?:work|pulls|jobs|authoring|about|runners|members|settings|advanced))?$/)
  useRouteFocus(projectTab && projectTab[1] !== 'new' ? `/projects/${projectTab[1]}` : location.pathname)

  const signedOut = state.status === 'signed_out'
  const onSignIn = location.pathname === '/signin'
  const publicGuide = PUBLIC_GUIDES[location.pathname]
  const onPublicGuide = publicGuide !== undefined
  useEffect(() => {
    if (signedOut && !onSignIn && !onPublicGuide) {
      navigateUnblocked(signInPath(location.href), { replace: true })
    }
    // A sign-in that failed or was waitlisted still lands here with the
    // previous session intact; bouncing would hide why (often a browser
    // signed in to another GitHub account), so the page stays and offers
    // the way back instead.
    const outcome = location.search.get('error') || location.search.get('waitlist')
    if (state.status === 'signed_in' && onSignIn && !outcome) {
      const back = location.search.get('return_to')
      navigateUnblocked(back && back.startsWith('/') && !back.startsWith('//') ? back : '/', {
        replace: true,
      })
    }
    // location.search is derived from location.href
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedOut, onSignIn, state.status, location.href])

  if (onSignIn) return <SignInPage />
  if (publicGuide && state.status !== 'signed_in') {
    return (
      <main className="guide-public" id="main">
        {publicGuide()}
        <p>
          <Link to="/signin">Sign in to Autop</Link>
        </p>
      </main>
    )
  }
  if (state.status === 'loading') {
    return (
      <div className="app app--center">
        <Loading label="Signing in…" />
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="app app--center">
        <ErrorPanel error={state.error} onRetry={retry} />
      </div>
    )
  }
  if (state.status === 'access_checking') {
    return (
      <Shell>
        <Loading label="Checking workspace access…" />
      </Shell>
    )
  }
  if (state.status === 'access_unavailable' || state.status === 'no_workspaces') {
    const unavailable = state.status === 'access_unavailable'
    return (
      <Shell>
        <PageHeader title="Workspace access unavailable" />
        <p role={unavailable ? 'alert' : 'status'}>
          {unavailable
            ? 'Autop could not validate workspace access. Workspace data is hidden until validation succeeds.'
            : state.accessRemoved
              ? 'Access to the selected workspace was removed, and no other workspace is available.'
              : 'Your account has no accessible workspace.'}
        </p>
        <ActionButton onClick={retry}>Retry</ActionButton>
      </Shell>
    )
  }
  if (state.status !== 'signed_in') return null

  // An unrecognized role cannot safely mount any workspace page: until the
  // contract is understood, its controls and effects must remain unavailable.
  if (state.workspace.role !== 'owner' && state.workspace.role !== 'member' && state.workspace.role !== 'viewer') {
    return (
      <Shell>
        <PageHeader title="Workspace access unavailable" />
        <p>Your workspace role is not recognized. Select another workspace or retry.</p>
        <ActionButton onClick={retry}>Retry</ActionButton>
      </Shell>
    )
  }

  for (const route of ROUTES) {
    const params = match(route.path, location.pathname)
    if (params) {
      const denied =
        route.access === 'owner' && state.workspace.role !== 'owner'
          ? state.workspace.role === 'member' ? <MemberUnavailableRoute /> : <ReadOnlyRoute />
          : route.access === 'project' && state.workspace.role === 'viewer'
            ? <ReadOnlyRoute />
            : null
      const content = denied ?? route.render(params)
      return (
        <Shell>
          <div className="workspace-content" key={state.workspace.id}>{content}</div>
        </Shell>
      )
    }
  }
  return (
    <Shell>
      <div className="workspace-content" key={state.workspace.id}><NotFoundPage /></div>
    </Shell>
  )
}

export default function App() {
  return (
    <SessionProvider>
      <Routes />
    </SessionProvider>
  )
}
