# Console UX audit

## Audit record and evidence language

- **Audited checkout:** `2a0b335674ffb42d7e7577ed2b5f89a8ff5810a9` (`feat/issue-157`), committed 2026-10-16.
- **Audit date:** 2026-10-16.
- **Method:** route enumeration from `src/App.tsx`, then source and test inspection of every mounted page, shared shell/session/router/resource components, and relevant Playwright specifications. No live tenant, production mutation, credential access, executable prototype, or source edit was used.
- **Intake reconciliation:** the declared seed describes baseline `5df90490738ebd8d0e65d2a307e35bf5a1ce292d`. This checkout is later. Every lead was rechecked below; none is treated as proof merely because it appeared in the seed. The seed's 390×844 Jobs-density observation was not reproduced in this job and remains unverified.

Evidence labels used throughout:

- **SV — source-verified:** directly supported by the audited source at the cited symbol/line. A cited test is evidence of an intended automated contract, not a claim that it passed in this audit.
- **O — observed:** reproduced using a fictional local fixture, with steps and viewport recorded. There are no O claims in this audit.
- **H — hypothesis:** reasoned from evidence but not demonstrated; the named validation is required before implementation.
- **U — unverified:** the relevant interaction was not run; the named validation is required.
- **NA — not applicable:** the state cannot arise on that surface for the stated reason.

## Route inventory, hierarchy, roles, and recovery

`src/App.tsx:72-97` declares 20 routes, including the two routes that are also available as public guides. `/signin` and unknown paths are shell-level special cases (`src/App.tsx:299-404`). Owner-only routes render a safe read-only explanation for viewers instead of mounting their page (`src/App.tsx:50-60,389-397`). On all other private routes, both roles can read while page-level `canManage` checks hide mutations.

| Current route | Purpose and normal entry | Forward task; back/recovery destination | Owner / viewer behavior | Evidence |
| --- | --- | --- | --- | --- |
| `/chat` | Primary new-conversation entry; sidebar or project-aware New chat | Select project/model and send → conversation; no page-back control, so browser/history navigation is the return; no-project → project creation | Owner page; viewer gets Read-only workspace → `/` | SV `src/App.tsx:73,99-106`; `src/pages/Chat.tsx:73-85` |
| `/` | Workspace overview and attention triage; brand/sidebar/workspace switch | Attention item → job/project/runner collections; this is the hierarchy root, so Back is browser history | Both read; owner also sees onboarding and collaboration help | SV `src/pages/Overview.tsx:94-239` |
| `/orgs` | Organisation collection/linking; sidebar/onboarding | Item → `/orgs/:id`; owner refresh/connect; return via Overview/sidebar/browser; missing org guidance | Both read; owner linking controls only | SV `src/pages/Orgs.tsx:383-453` |
| `/orgs/:id` | Organisation item, App/repository coverage and unlink task | Back `/orgs`; owner settings links/unlink; invalid/missing → `/orgs` | Both read; owner manages | SV `src/pages/Orgs.tsx:253-379` |
| `/guide/organisations` | Public organisation/security guide | Signed-out sign-in; signed-in links to organisations/GitHub; no page-back control, so return by browser or a contextual link | Public; no workspace role required | SV `src/App.tsx:38-46,327-336`; `src/pages/OrgGuide.tsx:39-133` |
| `/guide/collaborate` | Public collaborator recovery guide | Signed-out sign-in; signed-in contextual links; no page-back control, so return by browser or link | Public; no workspace role required | SV `src/App.tsx:38-46,327-336`; `src/pages/CollaborateGuide.tsx:83-151` |
| `/setup` | GitHub App setup callback transition | Always replace to `/orgs`, dropping callback query | Owner transition; viewer gets read-only route | SV `src/App.tsx:62-69,79` |
| `/projects` | Project collection; sidebar/onboarding | Item → detail; owner → new project; return via Overview/sidebar/browser | Both read; owner creates | SV `src/pages/Projects.tsx:8-58` |
| `/projects/new` | Five-part project creation form | Success → project item; back `/projects`; blockers link to org/GitHub | Owner page; viewer read-only route | SV `src/pages/ProjectNew.tsx:94-107,150-169,173-457` |
| `/projects/:id` | Project item: summary, flows, work, queue, pulls, conversations, jobs, lifecycle | Back `/projects`; board/settings/jobs/conversation tasks; delete → `/projects` | Both read queue/board/jobs; owner manages and authors | SV `src/pages/ProjectDetail.tsx:222-415` |
| `/projects/:id/settings` | Project details, audit, board, identity and JSON configuration | Back project; audit → job detail | Owner page; viewer read-only route | SV `src/pages/ProjectSettings.tsx:547-613` |
| `/projects/:id/board` | Read-only cached GitHub board grouped by plane order | Back project; external safe GitHub item links | Both read; no board mutation | SV `src/pages/ProjectBoard.tsx:34-101`; `tests/projects.spec.ts:943` |
| `/projects/:id/authoring` | Project conversation collection | New/open → session; back project | Owner page; viewer read-only route | SV `src/pages/ProjectAuthoring.tsx:81-138` |
| `/projects/:id/authoring/:sid` | Conversation transcript, turn, proposal, filing/retry/close | No page-back control; return through chat history/project navigation or browser; delete → project-aware `/chat` | Owner page; viewer read-only route | SV `src/pages/AuthoringSession.tsx:191-382` |
| `/runners` | Runner collection and health | Item → runner detail; owner → new runner; return via Overview/sidebar/browser | Both read; owner creates | SV `src/pages/Runners.tsx:57-101` |
| `/runners/new` | Runner creation and one-time enrollment | Created token workflow; Done → runner collection | Owner page; viewer read-only route | SV `src/pages/RunnerNew.tsx:14-50`; `src/components/Enrollment.tsx:30-95` |
| `/runners/:id/edit` | Runner configuration task | Save/back → runner item; pending/revoked explains unavailability | Owner page; viewer read-only route | SV `src/pages/RunnerEdit.tsx:12-47` |
| `/runners/:id` | Runner item, enrollment/health/policy/actions/history | Back `/runners`; edit action; enrollment completes in place | Both read; owner-only controls and credentials | SV `src/pages/RunnerDetail.tsx:18-75`; `src/pages/RunnerDetails.tsx:199-430` |
| `/jobs` | URL-filtered, merged jobs/sweeps collection | Job row → detail; project links → item; return via Overview/sidebar/browser | Both read; no list mutation | SV `src/pages/Jobs.tsx:243-348` |
| `/jobs/:id` | Job outcome, state, log, attempts and actions | Back currently reconstructs project-only Jobs URL; project link; owner cancel/re-run | Both read; owner actions only | SV `src/pages/JobDetail.tsx:289-358` |
| `/signin` *(special)* | Signed-out OAuth start/outcome page | Safe `return_to` after success; signed-in error/waitlist offers console return; otherwise browser Back | Public/session outcome; no role dependency | SV `src/App.tsx:304-327`; `src/pages/SignIn.tsx:29-112`; `src/lib/session.ts:37-40` |
| unknown path *(fallback)* | Explain unmatched address | Link to overview | Both signed-in roles; signed-out first redirects to sign-in with safe return | SV `src/pages/NotFound.tsx:5-11`; `src/App.tsx:304-325,400-404` |

### Route state matrix

Each cell is classified; shared primitives are not silently assumed. `Initial E/R` means initial error and retry; `Refresh` means stale/refresh failure. `K/M/Z` means keyboard-focus, 390×844/mobile, and 200% zoom.

| Route | Loading | Empty | Initial E/R | Refresh/stale | Unavailable ID | K / M / Z |
| --- | --- | --- | --- | --- | --- | --- |
| `/chat` | SV project/session loading | SV no projects + create link | SV both reads retry | NA no periodic refresh on welcome | SV invalid explicit project falls back; see UX-006 | K SV heading/composer/select; M/Z U: test at 390×844 and 200% zoom with long names |
| `/` | SV per-source labels | SV only after current sources; owner onboarding | SV independent retry per source | SV last data plus stale notice | NA collection dashboard | K SV shell focus; M/Z U: exercise independent errors at 390×844/200% |
| `/orgs` | SV candidates/list independently | SV viewer empty; owner guidance | SV independent retry | U: force refresh failure after loaded data | NA collection | SV links/native controls; M/Z U: long org names at both viewports/zoom |
| `/orgs/:id` | SV named loading | SV no shared repositories | SV retry | U: fail repository refresh after success | SV invalid/missing recovery to `/orgs` | SV native details/actions; M/Z U with wide coverage grid |
| `/guide/organisations` | NA static local content | NA guide always has content | NA no resource | NA no resource | NA no identifier | SV semantic links/copy; M/Z U: verify long code/URLs do not overflow |
| `/guide/collaborate` | NA static local content | NA guide always has content | NA no resource | NA no resource | NA no identifier | SV semantic links/copy; M/Z U: verify commands at zoom |
| `/setup` | SV “Opening organisations…” | NA redirect only | NA local replace has no recoverable request | NA redirect only | NA no identifier | SV status text; M/Z low-risk U: verify focus after replacement |
| `/projects` | SV list | SV role-specific guidance | SV retry | U: failed refresh with prior rows | NA collection | SV item links; M/Z U: long names/status at mobile/zoom |
| `/projects/new` | SV org/repository sources | SV no org/repos, with recovery | SV org/repo retry + form errors | SV explicit repository refresh; stale semantics U | NA create route | SV labels/fieldsets/native inputs; M/Z U: full five-section path and sticky/scroll expectations |
| `/projects/:id` | SV page and independent panels | SV conversations/jobs | SV page/panels retry, except UX-007 | U: fail each polling panel with last data | SV shared not-found panel → `/` | SV heading/links/forms; M/Z U: long mixed page at 390×844/200% |
| `/projects/:id/settings` | SV project/repos/audit | SV “No audit”; other forms NA | SV page/panel retries and form errors | SV quiet project re-fetch preserves edits; other refresh U | SV shared not-found panel → `/` | SV labels/errors; M/Z U: unsaved sibling edits and JSON textarea at zoom |
| `/projects/:id/board` | SV GitHub read | SV board empty | SV retry | SV cache-age/truncation disclosure; a refresh error replaces the board with Retry rather than stale data | SV project/board error via panel | SV links/table; M/Z U: columns and 200% reflow |
| `/projects/:id/authoring` | SV list | SV guided empty | SV retry | U: fail polling refresh after rows | SV project/list API error | K SV links/buttons; M/Z U: validate long titles at 390×844/200% |
| `/projects/:id/authoring/:sid` | SV session/list | SV not-found session and empty transcript | SV retry; action errors preserve transcript | SV error can coexist with last session; polling only live/filing | SV explicit “Conversation not found” → project list | K SV focusable transcript/composer; M/Z U: proposal/tree at 390×844/200% |
| `/runners` | SV runners/projects | SV role-specific creation text | SV runner retry; project source names error + retry | U: fail poll with prior cards | NA collection | K SV item links; M/Z U: validate policy names at 390×844/200% |
| `/runners/new` | SV project resource in shared form | SV no eligible projects explained | SV project retry/form error | NA submit form has no refresh after load | NA create route | SV labels/choices; M/Z U: create + enrollment at both viewports/zoom |
| `/runners/:id/edit` | SV runner/project source | SV pending/revoked explanation where form unavailable | SV retry/form error | U: project-list refresh failure | SV shared error panel | SV labels/back; M/Z U with repository/project choices |
| `/runners/:id` | SV named loading with collection back link | SV histories/control outcomes as applicable | SV “Runner unavailable”/retry; prior detail is concealed | SV poll error replaces detail rather than labelling stale data | SV named Runner unavailable + back | K SV semantic actions; M/Z U: command/policy panels at 390×844/200% |
| `/jobs` | SV jobs/sweeps independently; project selector has no loading label | SV combined/filter-aware empty | SV jobs/sweeps retry while other remains; project-source retry missing (UX-008) | SV last loaded job/sweep rows + source-specific stale error | NA collection; invalid project query is accepted as filter | SV labelled native selects/table; M density U, see UX-009; Z U with filters/table |
| `/jobs/:id` | SV initial and live poll | SV actions/history sections conditionally absent | SV initial retry; action/log recovery | SV last job retained on polling failure; log reconnect/pause | SV shared not-found panel → `/` | SV controls/log region; M/Z U: actions/log at 390×844/200% |
| `/signin` | SV API-health “Checking API…” status; OAuth is link navigation | NA page content always present | SV explicit OAuth/waitlist/error outcomes and unreachable health | NA no workspace resource refresh | NA no identifier | K SV heading/links; M/Z U: error/waitlist at 390×844/200% |
| unknown | NA local fallback | NA message always present | NA no request after authenticated route resolution | NA | SV fallback itself | SV heading receives route focus/link; M/Z U: simple fallback smoke |

### Cross-cutting session and workspace states

These precede route rendering, so they apply to every private route rather than being duplicated above.

| State | Disposition and role/access behavior | Evidence / validation |
| --- | --- | --- |
| Session loading | Full-screen live status; workspace data is not mounted. | SV `src/App.tsx:338-344` |
| Signed out | Private location replaced by `/signin?return_to=…`; safe relative return only. Guides remain public. | SV `src/App.tsx:304-336`; `src/lib/session.ts:37-40` |
| Session bootstrap error | Full-screen error with Retry. | SV `src/App.tsx:345-350`; `src/components/SessionProvider.tsx:57-78,172-179` |
| Access checking | Shell stays but workspace content is concealed behind status. | SV `src/App.tsx:352-357`; `src/components/SessionProvider.tsx:105-113` |
| Access unavailable | Workspace data hidden; alert and Retry. | SV `src/App.tsx:359-373`; `tests/workspace-revocation.spec.ts:70,297` |
| No workspaces / removed last access | Distinguishes no membership from removed selection; Retry remains. | SV `src/components/SessionProvider.tsx:35-53`; `src/App.tsx:359-373` |
| Selected access removed but alternatives remain | Switches to accessible workspace, redirects `/`, and shows an access banner. | SV `src/components/SessionProvider.tsx:47-52` |
| Unknown workspace role | Fails closed before any workspace page mounts; select another or Retry. | SV `src/App.tsx:377-387`; `tests/workspace-selection.spec.ts:69` |
| Workspace switch | Rejects inaccessible/identical IDs, navigates `/`, remounts workspace content, and focuses the heading. | SV `src/components/SessionProvider.tsx:162-169`; `src/App.tsx:150-158,395` |
| 401 during use | Clears in-memory CSRF/session and preserves the first safe current return path. | SV `src/components/SessionProvider.tsx:115-126`; `src/lib/session.ts:1-3` |

### Relevant test-contract cross-check

The audit inspected tests as source evidence, without treating them as executed observations. `tests/console-design.spec.ts:539-600` defines loading/error/stale/retry intent; `tests/viewer-projects.spec.ts:35-108` and `tests/viewer-runners-jobs.spec.ts:155-278` cover role inventories and direct management denial; `tests/workspace-selection.spec.ts:5-127` and `tests/workspace-revocation.spec.ts:30-326` cover switching, unknown roles, revocation and concealed data; `tests/runner-detail.spec.ts:17-244` covers item loading/unavailable/actions/keyboard viewports; `tests/chat.spec.ts:323-603` and `tests/authoring.spec.ts:257-735` cover phone keyboard behavior, bounded/following conversation behavior, explicit model override, pending actions and proposal/session recovery; `tests/projects.spec.ts:943-982` preserves board/queue semantics; and `tests/security.spec.ts:22-29` locks preview/production CSP parity. Targeted 200% zoom and the unverified matrix paths above are not established merely by these tests.

## Existing good behavior to preserve

- The shell provides a skip link, route-heading focus, a keyboard-contained phone drawer with Escape/focus restoration, and fail-closed role handling (`src/App.tsx:180-218,220-295,377-397`; `src/lib/router.ts:58-65`).
- Session and CSRF material stays in memory; sign-in return paths reject external/protocol-relative values (`src/lib/session.ts:1-3,37-40`; `src/components/SessionProvider.tsx:35-37,68-73,118-126`).
- Resource refresh retains last good data and exposes the refresh error rather than converting it to empty state (`src/lib/useResource.ts:11-14,31-47`), with especially clear independent source recovery in Jobs (`src/pages/Jobs.tsx:215-240`).
- Collections already link clearly to items for projects, organisations, runners and jobs; viewer reads and owner actions are separated.
- Project creation verifies ownership/readiness, complete positive board text, repository coverage and paused control-repository coverage (`src/pages/ProjectNew.tsx:40-107,317-447`).
- The board is read-only; queue order/holds and pull merge decisions are explanatory rather than mutable (`tests/projects.spec.ts:943,959`; `src/pages/ProjectQueue.tsx`; `src/pages/ProjectPulls.tsx`).
- Conversation drafts, failure retry, proposal validation/file retry, bounded follow behavior and the explicit chat-model override are intentional contracts (`src/pages/AuthoringSession.tsx:1-8,211-289`; `tests/chat.spec.ts:603`; `tests/authoring.spec.ts:315,382,822,854`).
- Enrollment tokens are masked, one-time, copied explicitly, omitted from URLs/commands, and never persisted (`src/components/Enrollment.tsx:1,30-35,48-94`).
- Job logs expose pause/reconnect, bounded-history disclosure, safe text rendering, and access revocation (`src/components/LogStream.tsx:176-271`).

## Findings

### UX-001 — Project item has weak task hierarchy

- **Affected route/role/state:** `/projects/:id`; both roles; loaded desktop/mobile, especially long or partially failing pages.
- **Evidence:** **SV/high confidence.** One document renders header actions, coverage, summary, flows, implement, queue, pulls, conversations, recent jobs and delete sequentially (`src/pages/ProjectDetail.tsx:259-415`). The intake's “long mixed page” lead is confirmed structurally; visual burden is **U** until the proposed viewport test.
- **Severity / impact:** Medium. Users scan management, monitoring and destructive tasks as peers and must traverse unrelated sections.
- **Proposed fix:** future project-local Overview / Work / Settings navigation, preserving current deep links and semantics; stage P2 in rollout.

### UX-002 — Two positive-integer fields accept a numeric prefix

- **Affected route/role/state:** owner on `/projects/:id` Implement and `/projects/:id/settings` Details; client validation before submit.
- **Evidence:** **SV/high confidence.** Both use `Number.parseInt` plus positivity (`src/pages/ProjectDetail.tsx:81-97`; `src/pages/ProjectSettings.tsx:159-181`), so `1abc` becomes `1`. New-project validation already requires `String(boardNumber) === board.trim()` (`src/pages/ProjectNew.tsx:94-97`). Server refusal remains authoritative.
- **Severity / impact:** Medium. Mistyped input can submit a different issue/board number than shown.
- **Proposed fix:** future shared strict-positive-integer adapter using full-string digits and safe-integer checks, inline error, and unchanged server validation; stage P1.

### UX-003 — Saving one configuration form can discard an unsaved sibling draft

- **Affected route/role/state:** owner on `/projects/:id/settings`; edited Identity or Configuration sibling while saving the other.
- **Evidence:** **SV/high confidence.** Each successful save increments the other form's React key and remounts it from the returned whole project (`src/pages/ProjectSettings.tsx:547-609`). This deliberately prevents stale whole-config writes (`:550-568`) but also replaces sibling component state.
- **Severity / impact:** High. Unsaved edits may disappear without warning.
- **Proposed fix:** preserve serialized whole-config saves, but add a coordinated page draft model or explicit discard/reload decision and route-leave guard; stage P1.

### UX-004 — Generic confirmation can be dismissed and re-armed while its mutation is pending

- **Affected route/role/state:** owner wherever `ConfirmButton` is used (project pause, job cancel/re-run, organisation unlink, proposal actions); pending mutation.
- **Evidence:** **SV/high confidence.** Confirm disables only itself when `busy`; “Keep” remains enabled and clears `armed`, while `busy` remains internal (`src/components/ui.tsx:231-286`). A subsequent re-arm can expose another confirm; endpoint/action guards may independently limit duplication but the shared interaction does not.
- **Severity / impact:** High. The UI can misrepresent an in-flight destructive/irreversible action and enable confusing reentry.
- **Proposed fix:** future confirmation adapter with impact-specific text, all dismissal disabled while pending, single-flight contract, pending label, and focus restoration; stage P1. Integrate, do not duplicate #106's write-plan confirmation.

### UX-005 — Job detail loses the collection return context

- **Affected route/role/state:** `/jobs/:id`; both roles; entered from filtered/unfiltered Jobs.
- **Evidence:** **SV/high confidence.** Jobs stores filters in the URL (`src/pages/Jobs.tsx:243-280`), but detail always links back to `/jobs?project=<job project>` (`src/pages/JobDetail.tsx:304-307`), losing state/kind/all-project context.
- **Severity / impact:** Medium. Backtracking changes the user's working set and makes repeated triage slower.
- **Proposed fix:** pass a validated relative return context when linking, retain browser Back behavior, and fall back to project-filtered Jobs only when no safe context exists; stage P1.

### UX-006 — Invalid explicit chat project silently changes context

- **Affected route/role/state:** owner `/chat?project=<invalid-or-inaccessible>` after stale link, workspace switch, or typo.
- **Evidence:** **SV/high confidence.** Selection uses matching project or `available[0]` without a notice (`src/pages/Chat.tsx:73-84`). This is distinct from the intentional explicit **model** override tested at `tests/chat.spec.ts:603`.
- **Severity / impact:** High. A conversation may be created against the wrong project.
- **Proposed fix:** show a wrong-context recovery state with project selection; never silently choose another project when an explicit project parameter was supplied; stage P1.

### UX-007 — Project implement panel can show perpetual Loading after repository load failure

- **Affected route/role/state:** owner `/projects/:id`; active project; organisation repository initial load fails outside the paused coverage condition.
- **Evidence:** **SV/high confidence.** Repository errors are rendered only for paused `control_repo_uncovered` at `src/pages/ProjectDetail.tsx:308`; Implement otherwise renders `<Loading />` whenever `repos.data` is absent (`:385-391`).
- **Severity / impact:** Medium. The actionable failure and Retry are hidden, so the user cannot recover locally.
- **Proposed fix:** future shared source-state rendering with named error/Retry, and preserve any last data as stale; stage P1.

### UX-008 — Jobs bounded history and project-selector failures are not disclosed

- **Affected route/role/state:** `/jobs`; both roles; loaded cap or projects request failure.
- **Evidence:** **SV/high confidence.** Jobs and sweeps request and merge at most 100 (`src/pages/Jobs.tsx:55-69,254-270`) but the page never labels the result as bounded. The projects resource has no `SourceStatus`; its absent data becomes an apparently valid “All projects” selector (`:249,293-304`). No true total/pagination API is evidenced.
- **Severity / impact:** Medium. Users may mistake a bounded sample or incomplete filter options for complete history.
- **Proposed fix:** disclose “showing up to 100”; render project-source load/error/Retry separately; do not invent totals or pagination; stage P1.

### UX-009 — Jobs filters likely dominate the first mobile viewport

- **Affected route/role/state:** `/jobs`; both roles; 390×844 and 200% zoom, three filter controls plus hint/errors.
- **Evidence:** **U/low confidence.** Source confirms three always-expanded filter fields before results (`src/pages/Jobs.tsx:293-327`); the seed reports a 390×844 fictional observation, but this job did not reproduce it.
- **Severity / impact:** Medium if confirmed. Results and active work may be pushed below the fold.
- **Proposed fix:** first validate at 390×844 and 200% zoom with active filters/errors. If confirmed, use an accessible Filters disclosure retaining active-count/state, Clear all, and native keyboard operation; stage P2 only after gate.

### UX-010 — Runner creation completion returns to the collection, not the created item

- **Affected route/role/state:** owner `/runners/new`; enrollment completion.
- **Evidence:** **SV/high confidence.** “Done — I have copied the token” invokes `navigate('/runners')` (`src/pages/RunnerNew.tsx:25-32`; `src/components/Enrollment.tsx:93-94`) even though runner detail is available.
- **Severity / impact:** Low. The operator must find the runner again to inspect enrollment/health.
- **Proposed fix:** retain volatile token handling and route Done to the created runner item if its ID contract is available; otherwise highlight the created row. Validate API shape first; stage P2.

### UX-011 — Offline runner attention entries lack item links

- **Affected route/role/state:** `/`; both roles; loaded offline-runner group.
- **Evidence:** **SV/high confidence.** Offline runner names are plain text while paused projects are linked to their items (`src/pages/Overview.tsx:174-209`); runner item routes exist (`src/App.tsx:94`).
- **Severity / impact:** Low. Recovery requires an extra collection/search step.
- **Proposed fix:** link each offline runner name to `/runners/:id`, preserving the collection footer; stage P1/P2 quick win.

## Existing-work overlap and boundaries

- [web#105](https://github.com/autop-dev/web/issues/105) already owns setup-conversation entry points and the setup checklist. This proposal only reserves those future entries within the same project/conversation patterns; it does not restate checklist rows or implementation tasks.
- [web#106](https://github.com/autop-dev/web/issues/106) owns the setup write-plan card, confirmation copy, per-repository filing progress and retry. The common confirmation/proposal guidance here should be consumed by that work, not replaced with a second card or backlog item.
- Neither issue is a blocker to this source audit. This work creates no implementation issue, edits neither existing issue, and recommends no runtime change.
