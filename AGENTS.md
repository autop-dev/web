# AGENTS.md — web

In-repo discipline for the Autop console. Cross-repo rules, architecture
invariants, and new feature decisions live in `autop-dev/control`: read its
`AGENTS.md` and the assigned feature's `specs/NNN-<slug>/` first. Record decisions
in that feature's `DECISIONS.md` in control, never in this product repository.
If a dispatched job cannot write control, include the proposed decision in its
PR body for transfer to control; do not bypass its publication boundaries.

## What this repo is

The Autop tenant console served at `app.autop.dev`: a static Vite + React +
TypeScript build (decision D-C) on Firebase Hosting. It talks to exactly one
origin, the ATC API (`VITE_API_URL`), with credentialed same-site requests. It
holds no secrets, no Firebase SDK, and no auth logic of its own: sign-in is a
link to the API's GitHub OAuth start route, and the session is an HttpOnly
cookie the browser carries for us.

## Layout

```
src/config.ts            VITE_API_URL, GitHub web host, App slugs, runtimes
src/api/client.ts        the only fetch: credentials, CSRF header (memory only),
                         typed ApiError; 401/502/503 broadcast to the shell
src/api/endpoints.ts     typed /api/v1 wrappers (incl. project authoring
                         sessions); api/types.ts response shapes
src/lib/                 router (history, ~80 lines), session (context + hooks),
                         sidebarPreference (the only storage access),
                         useResource (load/poll), useAction, format (safe
                         GitHub links, D41 control-repo link, log text cleaning),
                         housekeeping (the plane's own job kinds, kept out of
                         job lists; per-repository worktree cleanup read)
src/components/          ChatHistory (project conversations), SessionProvider, Link, NavIcons (inline nav glyphs),
                         AccountMenu (round sidebar footer avatar: profile, workspace and Sign out), WorkspaceSelector (inside AccountMenu),
                         OverflowMenu ("⋯" for rare item actions), ProjectSections
                         (project tabs: Work, Pull requests, Jobs, Chats, About, Settings, Advanced),
                         ProjectStatus (Settings "Dispatch": pause/resume),
                         ui (badges, errors, confirm),
                         Enrollment (one-time token), LogStream (SSE, resume),
                         OutcomeText (safe Markdown for the job Outcome text),
                         SetupChecklist (read-only setup facts and fix links),
                         WritePlanCard (read-only setup writes, evidence and progress),
                         ProposalCard (read-only proposal tree, file/discard,
                         filing progress, validation reasons)
src/pages/               Project (persistent header, shared project resource and tab content),
                         Chat (primary planning entry), SignIn, Overview,
                         Projects (the list; a project opens on Work),
                         Orgs (organisation connections, ownership and repository coverage), ProjectNew (wizard),
                         ProjectDetail (Work at /projects/:id and /work, About at
                         /about; Pull requests at /pulls, Jobs at /jobs; ProjectQueue, ProjectPulls,
                         ProjectJobs (recent execution history), ProjectPlaneWork: last sweep and
                         each repository's worktree cleanup), ProjectAuthoring (conversations),
                         AuthoringSession (a conversation: transcript,
                         composer, live-turn status, proposal card; polls
                         only while live or filing),
                         ProjectSettings (Settings and Advanced JSON tabs, shared draft guards),
                         Runners, RunnerNew, RunnerEdit (shared
                         RunnerForm), Jobs, JobDetail
src/styles/              per-surface stylesheets (plain global CSS) imported by
                         their owner; jobs.css: job table hierarchy,
                         in-flight group rows, filters;
                         overview.css: Overview attention layout;
                         projects.css: board priority, queue waiting
                         emphasis and pull decision tones; authoring.css:
                         conversations list, transcript
                         bubbles, the phone's sticky composer and the
                         proposal card tree; shell.css:
                         side navigation and phone drawer, full-width main
tests/support/mockApi.ts stateful stub of /api/v1 (CSRF, 404s, CORS, SSE,
                         per-project authoring sessions, setup facts, transcripts,
                         liveTurn/settleTurn helpers, proposals/write plans,
                         confirm/discard, fileItems/writeRepos)
firebase.json            hosting config + production CSP + main CI deployment
```

The CSP lives in `vite.config.ts` (`contentSecurityPolicy`) and is applied to
`vite preview`, so the whole suite runs under it; `firebase.json` carries the
production copy (connect-src `https://api.autop.dev`) and a test keeps the two
identical. Production builds: `npm run build:prod`.

## Gates

```sh
npm ci
npm run lint          # oxlint
npm run typecheck     # tsc -b
npx playwright install chromium   # one-time
npm test              # builds, serves the build, runs Playwright
```

Every visual change ships with screenshots at 1280×900 and 390×844:
`SCREENSHOTS=1 npx playwright test tests/screenshots.spec.ts` writes
`screenshots/<screen>-<w>x<h>.png` (ignored generated output; never commit test
proof images). Capture and inspect the relevant pair locally; the job's own
inspected captures are the visual proof. CI runs no browser (control C80): a PR
runs lint, typecheck and the production build, and a push to `main` only
deploys, so `npm test` is a local gate. The Autop Apps cannot upload inline
PR attachments (GitHub has no API for them), so an inline image is optional
and only ever human-added; its absence is never a review blocker (control
C41). A person who wants images in the PR can still attach them with
`gh pr edit <number> --attach <path>` or the PR editor.

Local end-to-end against a real plane: `tests/e2e-local.spec.ts` (opt-in; steps in
its header) with [`autop-dev/atc/scripts/dev_session.py`](https://github.com/autop-dev/atc/blob/main/scripts/dev_session.py)
(seeds a signed-in tenant into a disposable local database).

## Code review focus

- Any request to an origin other than `VITE_API_URL`; any inline script or
  third-party asset (the CSP on Firebase Hosting will block it, so the review
  should first).
- A mutation without the `X-CSRF-Token` header taken from the session
  endpoint; a `fetch` without `credentials: 'include'`.
- Untrusted text rendered as HTML. Job logs and GitHub text are data: render
  as text nodes, never `dangerouslySetInnerHTML`.
- Anything that could persist a token in `localStorage`/`sessionStorage`.
- Keyboard focus visibility, reduced-motion respect, and horizontal overflow
  at 390 px.
- Tests that depend on a live API: stub at the network layer with
  `page.route`, as `tests/smoke.spec.ts` does.

## Conventions

Trunk-based on `main` while pre-alpha. Conventional Commits, AI co-author
trailer. Components stay small and typed; state that must survive a reload
belongs to the API, not the browser. The one exception (spec 024 US6, at the
tenant's request) is the desktop sidebar's collapsed/expanded choice:
`localStorage` key `autop.sidebar.collapsed.v1`, exactly `true`/`false`, read
and written only through `src/lib/sidebarPreference.ts`. Nothing else, and
never identity, tokens or operational data, goes to browser storage.

## Automatic deployment (D90)

A push to main runs only CI's `deploy` job, which deploys Hosting target `app`
(`autop-console`) to `https://app.autop.dev`; the gate (lint, typecheck,
production build) ran on the PR and is not repeated (control C80). PRs never
deploy. Keep the deploy in `ci.yml` and the repository/workflow/main OIDC
restrictions, serialized releases, and live HTML verification. The Hosting
emulator suite (`npm run test:hosting`) is a local check now. Never add a stored Firebase token or
service-account key.

Project tabs share one mounted header and project resource; section actions stay
below the tab bar. Browser focus/visibility membership checks run in the
background and preserve mounted pages and drafts; confirmed revocation, failed
validation and explicit workspace changes still clear inaccessible content.
