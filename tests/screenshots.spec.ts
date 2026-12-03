// Screenshots of every main screen at the two sizes the workspace rules ask
// for (1280×900 and 390×844), against the stubbed API. Opt-in so the normal
// gate stays fast:  SCREENSHOTS=1 npx playwright test tests/screenshots.spec.ts
// Output: screenshots/<screen>-<width>x<height>.png (ignored), inspected
// locally; CI runs no browser (control C80).

import { expect, type Page, test } from '@playwright/test'

import {
  addAttentionMix,
  addAudit,
  addBoardGaps,
  addEmptySharedWorkspace,
  addInFlightMix,
  addCustomIdentityProject,
  addOverviewProblems,
  addOrgProjectFixtures,
  addEscalationTargets,
  addJobContext,
  addSweepHistory,
  addWorktreeCleanup,
  addSharedWorkspace,
  addPausedSharedWorkspace,
  addProjectRunnerFixtures,
  addEmptySharedRunnerJobWorkspace,
  addSharedRunnerJobWorkspace,
  addLongLabels,
  addLongOutcomeJob,
  addLongProjectWork,
  addLongPulls,
  addMemberWorkspace,
  addMixedJobs,
  addRunnerConfiguredProjectFixtures,
  addRunnerOverviewFixtures,
  addRunnerStates,
  addWaitingProject,
  AUTHORING_CHOICES,
  type MockApi,
  mockApi,
  WS,
} from './support/mockApi'
import { openAccountMenu, selectWorkspace } from './support/shell'

test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to capture screenshots')

const SIZES = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]

async function navigateInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

type Screen = {
  name: string
  path: string
  signedIn?: boolean
  empty?: boolean
  keepFocus?: boolean
  seed?: (mock: MockApi) => void
  before?: (page: Page, mock: MockApi) => Promise<void>
}

const SCREENS: Screen[] = [
  { name: 'ant-candidate', path: '/ant-candidate.html', signedIn: false },
  {
    name: 'waitlist',
    path: '/admin/waitlist',
    seed: (mock) => { mock.platformAdmin = true },
  },
  {
    name: 'waitlist-empty',
    path: '/admin/waitlist',
    seed: (mock) => {
      mock.platformAdmin = true
      mock.waitlist = []
    },
  },
  {
    name: 'waitlist-error',
    path: '/admin/waitlist',
    seed: (mock) => {
      mock.platformAdmin = true
      mock.failures['GET /api/v1/admin/waitlist'] = { status: 503, detail: 'Waitlist temporarily unavailable' }
    },
  },
  {
    name: 'waitlist-granted',
    path: '/admin/waitlist',
    seed: (mock) => { mock.platformAdmin = true },
    before: async (page) => {
      await page.getByRole('row').filter({ hasText: 'octocat' }).getByRole('button', { name: 'Grant access' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Grant access' }).click()
      await expect(page.getByRole('status')).toContainText('octocat now has access')
    },
  },
  { name: 'chat', path: '/chat' },
  { name: 'chat-welcome', path: '/chat' },
  { name: 'chat-invalid-project', path: '/chat?project=missing-project' },
  {
    name: 'chat-long-login',
    path: '/chat',
    seed: addLongLabels,
    before: async (page) => {
      await page.getByLabel('Message', { exact: true }).fill(`Plan ${'a detailed cross-repository change '.repeat(8)}`)
    },
  },
  {
    name: 'chat-history',
    path: '/chat',
    seed: (mock) => {
      mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })
      mock.authoring['p-beta'] = {
        route: { ok: true, provider: 'claude', model: 'fable', reason: null, choices: AUTHORING_CHOICES },
        sessions: [
          mock.authoringSession('as-beta-new', 'Coordinate the mobile release', 'open', 1),
          mock.authoringSession('as-beta-old', 'Review workspace invitation copy', 'closed', 45),
        ],
      }
    },
    before: async (page) => {
      const toggle = page.locator('.chat-panel summary')
      if (await toggle.isVisible()) await toggle.click()
      await expect(page.locator('.chat-history__project').nth(0)).toHaveText('Beta')
      await expect(page.locator('.chat-history__project').nth(1)).toHaveText('Alpha')
    },
  },
  { name: 'signin', path: '/signin?error=state', signedIn: false },
  { name: 'signin-waitlist', path: '/signin?waitlist=1', signedIn: false },
  // Another GitHub account waitlisted while the Autop session is still live.
  { name: 'signin-other-account', path: '/signin?waitlist=1&login=side-account' },
  {
    name: 'confirm-dialog',
    path: '/jobs/j-live',
    before: async (page) => {
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'Cancel confirmation' })).toBeVisible()
    },
  },
  { name: 'org-guide', path: '/guide/organisations' },
  { name: 'org-guide-public', path: '/guide/organisations', signedIn: false },
  { name: 'collaborate-guide', path: '/guide/collaborate' },
  { name: 'not-found', path: '/not-found' },
  { name: 'overview', path: '/' },
  {
    name: 'overview-shared-viewer',
    path: '/',
    seed: addSharedWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
    },
  },
  {
    name: 'overview-shared-member',
    path: '/',
    seed: addMemberWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await expect(page.locator('#workspace-select option:checked')).toContainText('(member)')
      await expect(page.getByRole('heading', { name: 'Paused projects' })).toBeVisible()
    },
  },
  {
    name: 'overview-empty-shared-viewer',
    path: '/',
    seed: addEmptySharedWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await expect(page.getByText('No items to display.')).toBeVisible()
    },
  },
  {
    name: 'workspace-access-removed',
    path: '/',
    seed: addSharedWorkspace,
    before: async (page, mock) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      mock.workspaces = mock.workspaces.filter((workspace) => workspace.id === WS)
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'))
        window.dispatchEvent(new Event('focus'))
      })
      await expect(page.getByRole('alert')).toContainText('Access to the selected workspace was removed')
      await expect(page.getByLabel('Workspace')).toHaveValue(WS)
    },
  },
  {
    name: 'workspace-access-validation-failed',
    path: '/',
    seed: addSharedWorkspace,
    before: async (page, mock) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      mock.failures['GET /api/v1/me'] = { status: 503, detail: 'membership store unavailable' }
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'))
        window.dispatchEvent(new Event('focus'))
      })
      await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
    },
  },
  {
    name: 'workspace-unknown-role',
    path: '/projects/new',
    seed: (mock) => { mock.workspaces[0].role = 'unexpected' },
  },
  // The phone drawer open over Overview; the desktop capture shows the sidebar.
  {
    name: 'nav-drawer',
    path: '/',
    before: async (page) => {
      const menu = page.getByRole('button', { name: 'Menu', exact: true })
      if (await menu.isVisible()) await menu.click()
      await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview' })).toBeVisible()
    },
  },
  // The desktop sidebar collapsed to its icon rail; phones have no toggle.
  {
    name: 'nav-collapsed',
    path: '/',
    before: async (page) => {
      const collapse = page.getByRole('button', { name: 'Collapse menu' })
      if (await collapse.isVisible()) await collapse.click()
    },
  },
  // The account menu with Sign out beside the collapsed rail or inside the phone drawer.
  {
    name: 'shell-account-menu',
    path: '/',
    seed: addSharedWorkspace,
    before: async (page) => {
      const collapse = page.getByRole('button', { name: 'Collapse menu' })
      if (await collapse.isVisible()) await collapse.click()
      const panel = await openAccountMenu(page)
      await expect(panel.getByLabel('Workspace')).toBeVisible()
      await expect(panel.getByRole('button', { name: 'Sign out' })).toBeVisible()
    },
  },
  {
    name: 'shell-pinned-scrolled',
    path: '/jobs',
    seed: (mock) => {
      const template = mock.jobs[0]!
      mock.jobs = Array.from({ length: 72 }, (_, index) => ({
        ...template,
        id: `j-shell-shot-${index}`,
        target: `acme/api#${index + 200}`,
        updated_at: new Date(Date.now() - index * 60_000).toISOString(),
      }))
    },
    before: async (page) => {
      await page.locator('main').evaluate((element) => element.scrollTo(0, element.scrollHeight))
    },
  },
  // Collapsed is remembered (spec 024 US6): the rail after a reload, and on
  // a phone the drawer, still icons and labels, with that preference stored.
  {
    name: 'nav-collapsed-reloaded',
    path: '/',
    before: async (page) => {
      await page.evaluate(() => localStorage.setItem('autop.sidebar.collapsed.v1', 'true'))
      await page.reload()
      await expect(page.locator('main h1')).toBeVisible()
      const menu = page.getByRole('button', { name: 'Menu', exact: true })
      if (await menu.isVisible()) await menu.click()
      await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview' })).toBeVisible()
    },
  },
  { name: 'overview-empty', path: '/', empty: true },
  { name: 'overview-mixed', path: '/', seed: addAttentionMix },
  // Spec 024 US5: more problems than shown, capped at ten and five.
  { name: 'overview-problems', path: '/', seed: addOverviewProblems },
  // Linked escalation targets: a PR, a long repository and two plain-text ones.
  { name: 'overview-escalations', path: '/', seed: addEscalationTargets },
  {
    name: 'overview-error',
    path: '/',
    // Runners and escalations each fail their first load; projects answer.
    seed: (mock) => {
      for (const source of ['runners', 'escalations']) {
        mock.failures[`GET /api/v1/workspaces/${WS}/${source}`] = { status: 500, detail: `could not list ${source}` }
      }
    },
  },
  { name: 'orgs', path: '/orgs', seed: addOrgProjectFixtures },
  { name: 'project-list', path: '/projects', seed: addOrgProjectFixtures },
  { name: 'org-detail', path: '/orgs/800' },
  {
    name: 'orgs-shared-viewer',
    path: '/orgs',
    seed: (mock) => {
      addSharedWorkspace(mock)
      addOrgProjectFixtures(mock)
    },
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/orgs')
      await expect(page.getByText('Workspace owner verified as an organisation owner').first()).toBeVisible()
      await expect(page.getByRole('button', { name: 'Set up' })).toHaveCount(0)
      await expect(page.getByRole('list', { name: 'Linked organisations' })
        .locator(':scope > .org-list__item').first()).toHaveCSS('border-top-width', '1px')
    },
  },
  {
    name: 'orgs-expanded', path: '/orgs/800',
    before: async (page) => {
      for (const summary of await page.locator('main summary').all()) await summary.click()
    },
  },
  {
    name: 'orgs-refresh-empty',
    path: '/orgs?refreshed=1',
    empty: true,
    before: async (page) => {
      await expect(page.getByRole('status').filter({ hasText: 'GitHub refresh completed' })).toBeVisible()
    },
  },
  {
    name: 'orgs-choice',
    path: '/orgs',
    empty: true,
    seed: (mock) => {
      mock.orgCandidates = [
        { id: 900, login: 'alpha', role: 'admin', linked: false },
        { id: 901, login: 'beta', role: 'admin', linked: false },
      ]
    },
    before: async (page) => {
      await expect(page.getByRole('region', { name: 'Connect an organisation' })).toBeVisible()
      await page.getByRole('region', { name: 'Connect an organisation' }).getByRole('button', { name: 'beta' }).click()
      await expect(page.getByRole('button', { name: 'Add beta to Autop' })).toBeDisabled()
    },
  },
  {
    // The partly connected acme-labs first: two steps done, Reviewer to install.
    name: 'orgs-partial',
    path: '/orgs/801',
    before: async (page) => {
      await page.getByRole('region', { name: 'acme-labs' }).locator('summary').click()
      await expect(page.getByRole('region', { name: 'acme-labs' }).getByText('not installed')).toBeVisible()
    },
  },
  {
    name: 'projects',
    path: '/projects/p-waiting',
    seed: addWaitingProject,
    before: async (page) => {
      await expect(page.locator('a.back-link')).toHaveText('← Projects')
    },
  },
  {
    name: 'projects-shared-viewer',
    path: '/projects/p-alpha',
    seed: addSharedWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/projects/p-alpha')
      await expect(page.locator('a.back-link')).toHaveText('← Projects')
    },
  },
  // Step 5 with an existing board number typed by hand.
  {
    name: 'project-new',
    path: '/projects/new',
    before: async (page) => {
      await page.getByRole('radio', { name: 'acme', exact: true }).check()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByLabel('Project name').fill('Alpha')
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByRole('checkbox', { name: 'acme/api' }).check()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByRole('radio', { name: 'Use an existing board number' }).check()
      await page.getByLabel('Organisation board number').fill('1')
      await page.getByRole('button', { name: 'Review', exact: true }).click()
    },
  },
  // Step 5 after "Create a board for me" succeeded.
  {
    name: 'project-new-board-created',
    path: '/projects/new',
    before: async (page) => {
      await page.getByRole('radio', { name: 'acme', exact: true }).check()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByLabel('Project name').fill('Alpha')
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByRole('checkbox', { name: 'acme/api' }).check()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByRole('button', { name: 'Create board' }).click()
      await expect(page.getByRole('status').filter({ hasText: 'board #7' })).toBeVisible()
    },
  },
  // Spec 032 US5: Autop may create the control repository, not yet created.
  {
    name: 'project-new-create-control',
    path: '/projects/new',
    seed: (mock) => {
      mock.repos[800] = mock.repos[800].filter((r) => r.full_name !== 'acme/alpha-autopilot')
    },
    before: async (page) => {
      await page.getByRole('radio', { name: 'acme', exact: true }).check()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByLabel('Project name').fill('Alpha')
      await expect(page.getByLabel('Short name')).toHaveValue('alpha')
      await page.getByRole('button', { name: 'Continue' }).click()
      await expect(page.getByRole('button', { name: 'Create alpha-autopilot for me' })).toBeVisible()
    },
  },
  // The default stub carries four pull-request snapshots (spec 037 US4).
  // A project opens on Jobs with the queue before recent history.
  {
    name: 'project-detail',
    path: '/projects/p-alpha',
    before: async (page) => {
      await expect(page.getByRole('region', { name: /^Queue/ })).toBeVisible()
      await expect(page.locator('main h2:visible')).toHaveText(['Queue (4)', 'Recent jobs'])
      await expect(page.getByRole('button', { name: 'Sweep now' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Implement issue' })).toBeVisible()
    },
  },
  {
    name: 'project-implement-dialog',
    path: '/projects/p-alpha',
    before: async (page) => {
      await page.getByRole('button', { name: 'Implement issue' }).click()
      await expect(page.getByRole('dialog', { name: 'Implement an issue' })).toBeVisible()
    },
  },
  {
    name: 'project-runners-owner',
    path: '/projects/p-alpha/runners',
    seed: (mock) => addProjectRunnerFixtures(mock, 'owner'),
    before: async (page) => {
      await expect(page.getByRole('region', { name: 'Runners' })).toContainText('carol/macmini')
    },
  },
  {
    name: 'project-runners-member',
    path: '/',
    seed: (mock) => addProjectRunnerFixtures(mock, 'member'),
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/projects/p-alpha/runners')
      await expect(page.getByRole('region', { name: 'Runners' })).toContainText('yours')
    },
  },
  {
    name: 'project-detail-repositories-error',
    path: '/projects/p-alpha',
    seed: (mock) => {
      mock.failures[`GET /api/v1/workspaces/${WS}/orgs/800/repos`] = {
        status: 503,
        detail: 'repository source unavailable',
      }
    },
    before: async (page) => {
      await expect(page.getByText('Repositories could not be loaded.')).toBeVisible()
    },
  },
  {
    name: 'project-detail-shared-viewer',
    path: '/projects/p-alpha',
    seed: addSharedWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/projects/p-alpha')
      await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
    },
  },
  {
    name: 'project-detail-shared-member',
    path: '/projects/p-alpha',
    seed: addMemberWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/projects/p-alpha')
      await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Sweep now' })).toBeDisabled()
      await expect(page.getByRole('button', { name: 'Implement issue' })).toBeDisabled()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
      if (await page.evaluate(() => innerWidth <= 390)) {
        const heights = await page.locator('.page-header__actions .btn').evaluateAll((buttons) =>
          buttons.map((button) => button.getBoundingClientRect().height),
        )
        expect(heights.every((height) => height >= 44)).toBe(true)
      }
    },
  },
  {
    name: 'project-paused-shared-viewer',
    path: '/projects/p-waiting/jobs',
    seed: addPausedSharedWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/projects/p-waiting/jobs')
      await expect(page.getByRole('heading', { name: 'Waiting for App access to acme/beta-autopilot' })).toBeVisible()
    },
  },
  {
    name: 'project-paused-shared-viewer-repositories-stale',
    path: '/projects/p-waiting/jobs',
    seed: addPausedSharedWorkspace,
    before: async (page, mock) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/projects/p-waiting/jobs')
      const coverage = page.getByRole('region', { name: /Waiting for App access/ })
      await expect(coverage).toBeVisible()
      mock.failures['GET /api/v1/workspaces/22222222-2222-4222-8222-222222222222/orgs/800/repos'] = {
        status: 503,
        detail: 'viewer repository refresh unavailable',
      }
      await coverage.getByRole('button', { name: 'Refresh' }).click()
      await expect(page.getByText('Repository choices are stale.')).toBeVisible()
    },
  },
  // Spec 037 US4: a long title and many hold reasons in the Pull requests panel.
  { name: 'project-pulls', path: '/projects/p-alpha/pulls', seed: addLongPulls },
  // Project planning and conversations live in Chats.
  { name: 'project-authoring', path: '/projects/p-alpha/authoring' },
  // A new conversation's page: the composer and the empty-state hint.
  {
    name: 'authoring-new',
    path: '/projects/p-alpha/authoring/as-blank',
    seed: (mock) => mock.authoring['p-alpha'].sessions.unshift(mock.authoringSession('as-blank', '', 'open', 0)),
  },
  // Spec 042 US8: a conversation with person, assistant and plane messages
  // and choices; and one whose turn waits for a runner.
  { name: 'authoring-session', path: '/projects/p-alpha/authoring/as-open' },
  {
    name: 'setup-session',
    path: '/projects/p-alpha/authoring/as-setup',
  },
  {
    name: 'setup-plan',
    path: '/projects/p-alpha/authoring/as-setup',
    seed: (mock) => { mock.findAuthoring('as-setup').state = 'proposed' },
    before: async (page) => {
      await page.locator('.write-plan__files summary').first().click()
    },
  },
  {
    name: 'setup-plan-facts-unavailable',
    path: '/projects/p-alpha/authoring/as-setup',
    seed: (mock) => {
      mock.findAuthoring('as-setup').state = 'proposed'
      mock.failures[`GET /api/v1/workspaces/${WS}/projects/p-alpha/setup-facts`] = { status: 503, detail: 'setup facts unavailable' }
    },
  },
  {
    name: 'setup-plan-partial-results',
    path: '/projects/p-alpha/authoring/as-setup',
    seed: (mock) => {
      mock.findAuthoring('as-setup').state = 'filing'
      mock.filings['as-setup'] = {
        repos: {
          '8002': { pr: { ref: 'acme/web#41', url: 'https://github.com/acme/web/pull/41' } },
          '8003': {
            labels: { error: 'GitHub refused the labels write' },
            pr: { ref: 'acme/alpha-autopilot#12', url: 'https://github.com/acme/alpha-autopilot/pull/12' },
          },
        },
        confirmed_by: { login: 'octocat' },
      }
    },
    before: async (page) => {
      await page.getByRole('list', { name: 'Repository progress' }).scrollIntoViewIfNeeded()
      await expect(page.getByRole('link', { name: 'acme/web#41' })).toBeVisible()
      await expect(page.getByRole('link', { name: 'acme/alpha-autopilot#12' })).toBeVisible()
    },
  },
  {
    name: 'setup-plan-retry-confirmation',
    path: '/projects/p-alpha/authoring/as-setup',
    seed: (mock) => mock.writeRepos('as-setup', {
      'acme/web': { pr: 'acme/web#41' },
      'acme/alpha-autopilot': { error: 'GitHub refused the control repository write' },
    }),
    before: async (page) => {
      await page.getByRole('button', { name: 'Retry' }).click()
    },
  },
  {
    name: 'authoring-delete-confirmation',
    path: '/projects/p-alpha/authoring/as-open',
    before: async (page) => {
      // Delete sits in the conversation's overflow ("⋯") menu.
      await page.locator('summary[aria-label="Conversation actions"]').click()
      await page.getByRole('button', { name: 'Delete conversation' }).click()
      await expect(page.getByRole('button', { name: 'Permanently delete conversation' })).toBeFocused()
    },
  },
  {
    name: 'authoring-live-response',
    path: '/projects/p-alpha/authoring/as-open',
    seed: (mock) => mock.liveTurn('as-open', { state: 'running', runner: 'mac-mini', runner_available: true }),
  },
  {
    name: 'authoring-waiting',
    path: '/projects/p-alpha/authoring/as-open',
    seed: (mock) => mock.liveTurn('as-open', { state: 'queued', runner_available: false }),
  },
  // Spec 042 US9: the proposal card, one story body opened.
  {
    name: 'authoring-proposal',
    path: '/projects/p-alpha/authoring/as-proposed',
    before: async (page) => {
      await page.getByRole('button', { name: 'Show the limit on the workspace page' }).click()
    },
  },
  // A project waiting until every App covers its control repository: the
  // coverage panel sits above every project section.
  {
    name: 'project-detail-uncovered',
    path: '/projects/p-waiting/settings',
    seed: addWaitingProject,
    before: async (page) => {
      await expect(page.getByRole('heading', { name: 'Waiting for App access to acme/beta-autopilot' })).toBeVisible()
    },
  },
  // Project, repository and runner context in both job tables (spec 024 US3).
  { name: 'jobs-context', path: '/jobs', seed: (mock) => void addJobContext(mock) },
  {
    name: 'jobs-mobile-filters',
    path: '/jobs?project=p-alpha&state=active&kind=implement',
  },
  {
    name: 'jobs-mobile-filters-source-errors',
    path: '/jobs?project=p-alpha&state=active&kind=implement',
    seed: (mock) => {
      mock.failures[`GET /api/v1/workspaces/${WS}/projects`] = { status: 503, detail: 'fictional project source unavailable' }
      mock.failures[`GET /api/v1/workspaces/${WS}/jobs`] = { status: 503, detail: 'fictional jobs source unavailable' }
    },
  },
  // Plane housekeeping on the project: the last sweep with a long error and
  // each repository's worktree cleanup.
  {
    name: 'project-detail-housekeeping',
    path: '/projects/p-alpha/settings',
    seed: (mock) => {
      addSweepHistory(mock)
      addWorktreeCleanup(mock)
    },
  },
  { name: 'project-detail-jobs-context', path: '/projects/p-alpha/jobs', seed: (mock) => void addJobContext(mock) },
  {
    name: 'project-advanced-error',
    path: '/projects/p-alpha/advanced',
    seed: (mock) => {
      mock.failures[`PATCH /api/v1/workspaces/${WS}/projects/p-alpha`] = {
        status: 422,
        detail: [
          {
            loc: ['body'],
            msg: 'invalid project config: config:scheduler.engine: only the deterministic engine is supported; config:agents.flows.review: unknown flow',
          },
          { loc: ['body', 'repository'], msg: 'repository is not available to this project' },
        ],
      }
    },
    before: async (page) => {
      await page.getByLabel('Configuration (JSON)').fill('{"scheduler": {"engine": "llm"}}')
      await page.getByRole('button', { name: 'Save configuration' }).click()
      await expect(page.getByText('The project config was refused')).toBeVisible()
      await expect(page.getByText('repository is not available to this project')).toBeVisible()
    },
  },
  {
    name: 'project-settings-dirty-sibling',
    path: '/projects/p-alpha/settings',
    before: async (page) => {
      const identity = page.getByRole('form', { name: 'Commit identity and automation' })
      await identity.getByRole('radio', { name: 'Custom', exact: true }).check()
      await identity.getByLabel('Name').fill('Release Bot')
      await identity.getByLabel('Email').fill('release-bot@acme.example')
      await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Advanced', exact: true }).click()
      await page.getByLabel('Configuration (JSON)').fill('{"automerge":{"enabled":false}}')
      await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Settings', exact: true }).click()
      await identity.getByRole('button', { name: 'Save commit identity' }).click()
      await expect(page.getByRole('alert').filter({ hasText: 'Configuration has unsaved edits' })).toBeVisible()
    },
  },
  {
    name: 'project-settings-navigation-guard',
    path: '/projects/p-alpha/settings',
    before: async (page) => {
      await page.getByLabel('Project name').fill('Unsaved General name')
      const menu = page.getByRole('button', { name: 'Menu', exact: true })
      if (await menu.isVisible()) await menu.click()
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Organisations' }).click()
      await expect(page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })).toBeVisible()
    },
  },
  {
    name: 'project-settings-save-pending',
    path: '/projects/p-alpha/settings',
    seed: (mock) => void mock.hold(`PATCH /api/v1/workspaces/${WS}/projects/p-alpha`),
    before: async (page, mock) => {
      const identity = page.getByRole('form', { name: 'Commit identity and automation' })
      await identity.getByRole('radio', { name: 'Custom', exact: true }).check()
      await identity.getByLabel('Name').fill('Release Bot')
      await identity.getByLabel('Email').fill('release-bot@acme.example')
      await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Settings', exact: true }).click()
      await identity.getByRole('button', { name: 'Save commit identity' }).click()
      await expect.poll(() => mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(1)
      await expect(identity.getByLabel('Name')).toBeDisabled()
    },
  },
  {
    name: 'project-settings-general-save-pending',
    path: '/projects/p-alpha/settings',
    seed: (mock) => void mock.hold(`PATCH /api/v1/workspaces/${WS}/projects/p-alpha`),
    before: async (page) => {
      await page.getByLabel('Project name').fill('Alpha updated')
      await page.getByRole('button', { name: 'Save details' }).click()
      await expect(page.getByLabel('Project name')).toBeDisabled()
      await expect(page.getByRole('button', { name: 'Saving details…' })).toBeDisabled()
    },
  },
  // Spec 035 US7: the Project audit panel finished, live and with none yet.
  ...(['finished', 'live', 'none'] as const).map((state) => ({
    name: `project-audit-${state}`,
    path: '/projects/p-alpha/settings',
    seed: (mock: MockApi) => void addAudit(mock, state),
    before: async (page: Page) => {
      await expect(page.getByRole('button', { name: 'Run audit' })).toBeVisible()
    },
  })),
  // The Board panel listing a hand-made board's gaps, then after the repair.
  { name: 'project-settings-board-missing', path: '/projects/p-alpha/settings', seed: addBoardGaps },
  {
    name: 'project-settings-board-ready',
    path: '/projects/p-alpha/settings',
    seed: addBoardGaps,
    before: async (page) => {
      await page.getByRole('button', { name: 'Repair board' }).click()
      await expect(page.getByText('Ready: every field Autop needs is present.')).toBeVisible()
    },
  },
  // The Commit identity panel with Custom chosen and a refused email.
  {
    name: 'project-settings-identity',
    path: '/projects/p-beta/settings',
    seed: (mock) => void addCustomIdentityProject(mock),
    before: async (page) => {
      await page.getByLabel('Email').fill('release@bot@acme.example')
      await page.getByRole('button', { name: 'Save commit identity' }).click()
      await expect(page.getByText("config:git_identity.email must contain exactly one '@'")).toBeVisible()
    },
  },
  {
    name: 'project-settings',
    path: '/projects/p-alpha/settings',
    before: async (page) => {
      await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible()
    },
  },
  { name: 'project-members', path: '/projects/p-alpha/members' },
  {
    name: 'project-members-confirm',
    path: '/projects/p-alpha/members',
    before: async (page) => {
      await page.getByRole('button', { name: 'Remove octocat' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
    },
  },
  {
    name: 'project-advanced',
    path: '/projects/p-alpha/advanced',
    before: async (page) => {
      await expect(page.getByRole('region', { name: 'Danger zone' })).toBeVisible()
    },
  },
  // Queue priorities and waits, long board titles and targets.
  { name: 'project-jobs', path: '/projects/p-alpha/jobs', seed: addLongProjectWork },
  // Open escalations, including a long target, stay off Project detail.
  {
    name: 'project-detail-escalations',
    path: '/projects/p-alpha',
    seed: (mock) => {
      addEscalationTargets(mock)
      addLongProjectWork(mock)
    },
  },
  { name: 'runners-compact', path: '/runners', seed: addRunnerOverviewFixtures },
  {
    name: 'runner-detail',
    path: '/runners/r-mini',
    seed: (mock) => { Object.assign(mock.runners[0], { policy: { repo_ids: [], runtimes: null } }) },
  },
  {
    name: 'runner-configured-projects',
    path: '/runners/r-mini',
    seed: addRunnerConfiguredProjectFixtures,
  },
  {
    name: 'runner-detail-revoked',
    path: '/runners/r-gone',
    seed: addRunnerStates,
  },
  {
    name: 'runners-shared-viewer',
    path: '/runners',
    seed: addSharedRunnerJobWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/runners')
      await expect(page.getByText('Alpha', { exact: true }).first()).toBeVisible()
    },
  },
  {
    name: 'runners-empty-shared-viewer',
    path: '/runners',
    seed: addEmptySharedRunnerJobWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/runners')
      await expect(page.getByText('No runners are connected to this shared workspace.')).toBeVisible()
    },
  },
  {
    // Online, offline, pending and draining cards, long names, revoked list
    // open; a loaded healthy card and low-disk cards (spec 028 US12); the
    // update line, a waiting update, a running and a forced restart, a failed
    // update and the manual line, with macmini-1's Emergency open (US11).
    name: 'runners-mixed-states',
    path: '/runners',
    seed: addRunnerStates,
    before: async (page) => {
      await page.getByText('1 revoked runner').click()
      await expect(page.getByRole('link', { name: 'retired-box' })).toBeVisible()
    },
  },
  {
    name: 'runner-enrollment',
    path: '/runners/new',
    before: async (page) => {
      await page.getByLabel('Name').fill('studio-2')
      await page.getByRole('checkbox', { name: 'claude' }).check()
      await page.getByRole('button', { name: 'Create runner' }).click()
      await expect(page.getByTestId('enrollment')).toBeVisible()
    },
  },
  { name: 'runner-new', path: '/runners/new' },
  { name: 'runner-edit', path: '/runners/r-mini/edit' },
  // Spec 031: running, then queued in pickup order, then finished, each
  // group under its own row.
  { name: 'jobs', path: '/jobs', seed: (mock) => void addInFlightMix(mock) },
  // Every state, attention rows among the rest, and a long-named repository.
  {
    name: 'jobs-mixed',
    path: '/jobs',
    seed: (mock) => {
      addMixedJobs(mock)
      addInFlightMix(mock)
    },
  },
  // The shell and a table with a long login and repository names.
  { name: 'jobs-long-labels', path: '/jobs', seed: addLongLabels },
  // A long project chosen in the filter: its text stops short of the chevron.
  { name: 'jobs-select-long', path: '/jobs?project=p-alpha', seed: addLongLabels },
  {
    name: 'job-detail',
    // The long multi-paragraph outcome, with usage counters hidden in the log.
    path: '/jobs/j-long',
    seed: (mock) => void addLongOutcomeJob(mock),
    before: async (page) => {
      await expect(page.getByText('Job finished')).toBeVisible()
    },
  },
  {
    name: 'job-confirmation',
    path: '/jobs/j-live',
    before: async (page) => {
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
    },
  },
  {
    name: 'job-cancellation-complete',
    path: '/jobs/j-live',
    keepFocus: true,
    before: async (page) => {
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.getByRole('button', { name: 'Cancel job', exact: true }).click()
      await expect(page.getByText('cancellation requested')).toBeVisible()
      await expect(page.locator('.headline__state')).toBeFocused()
    },
  },
  {
    name: 'job-detail-shared-viewer',
    path: '/jobs/j-live',
    seed: addSharedRunnerJobWorkspace,
    before: async (page) => {
      await selectWorkspace(page, '22222222-2222-4222-8222-222222222222')
      await navigateInApp(page, '/jobs/j-live')
      await expect(page.getByRole('region', { name: 'Status' })).toBeVisible()
      await expect(page.getByTestId('job-log')).toContainText('provider token: [REDACTED]')
    },
  },
  // The audit's job page: its report as Markdown below the state, and Re-run.
  {
    name: 'job-audit',
    path: '/jobs/j-audit',
    seed: (mock) => void addAudit(mock, 'finished'),
    before: async (page) => {
      await expect(page.getByText('Audit report', { exact: true })).toBeVisible()
    },
  },
]

test('chat_nav_expanded_width_matches_shell', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await mockApi(page)
  const routes = [
    ['overview', '/'],
    ['welcome', '/chat?project=p-alpha'],
    ['session', '/projects/p-alpha/authoring/as-open'],
  ] as const

  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const navWidths: number[] = []
    for (const [name, path] of routes) {
      await page.goto(path)
      await expect(page.locator('main h1')).toBeVisible()
      const nav = await page.getByRole('navigation', { name: 'Main' }).boundingBox()
      expect(nav).not.toBeNull()
      navWidths.push(nav!.width)
      if (path !== '/') {
        const history = await page.getByRole('complementary', { name: 'Chat history' }).boundingBox()
        const main = await page.locator('main').boundingBox()
        expect(history).not.toBeNull()
        expect(main).not.toBeNull()
        expect(history!.x).toBeGreaterThanOrEqual(main!.x + main!.width - 1)
      }
      await page.screenshot({ path: `screenshots/chat-nav-${name}-${width}x900.png`, fullPage: true })
    }
    expect(Math.max(...navWidths) - Math.min(...navWidths)).toBeLessThanOrEqual(1)
  }
})

test('chat_nav_phone_drawer_keyboard_no_overflow', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page)

  for (const [name, path] of [['overview', '/'], ['chat', '/chat?project=p-alpha']] as const) {
    await page.goto(path)
    await expect(page.locator('main h1')).toBeVisible()
    const menu = page.getByRole('button', { name: 'Menu', exact: true })
    await menu.focus()
    await page.keyboard.press('Enter')
    // The drawer opens on its first link (Chat for owners).
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat', exact: true })).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: `screenshots/chat-nav-${name}-drawer-390x844.png`, fullPage: true })
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()

    if (name === 'chat') {
      const disclosure = page.locator('.chat-panel summary')
      await disclosure.focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('.chat-history').getByRole('heading', { name: 'Chats' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
      await page.screenshot({ path: 'screenshots/chat-nav-history-390x844.png', fullPage: true })
    }
  }
})

for (const size of SIZES) {
  for (const screen of SCREENS) {
    test(`${screen.name} ${size.width}x${size.height}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
      await page.setViewportSize(size)
      const mock = await mockApi(page, { signedIn: screen.signedIn ?? true, empty: screen.empty })
      screen.seed?.(mock)
      await page.goto(screen.path)
      await expect(page.locator('main h1')).toBeVisible()
      await page.waitForLoadState('networkidle')
      if (screen.before) await screen.before(page, mock)
      if (!screen.keepFocus) {
        await page.locator(':focus').evaluateAll((els) => els.forEach((el) => (el as HTMLElement).blur()))
      }
      await page.screenshot({
        path: `screenshots/${screen.name}-${size.width}x${size.height}.png`,
        fullPage: true,
      })
    })
  }
}
