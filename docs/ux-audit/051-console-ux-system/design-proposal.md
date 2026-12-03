# Console UX design proposal

This is a review blueprint, not an implementation plan or authorization. Every route, component, redirect and dependency described as “proposed” is prospective. The current application, CSP, dependencies, API behavior, authorization and source-core semantics remain unchanged.

## Goals and non-goals

Goals are predictable collection → item → task navigation, visible context and recovery, one hierarchy for common controls/states, and a reusable Ant Design-informed foundation that retains Autop's cream/gold identity. The proposal must work for owner and viewer roles, both target viewports (1280×900 and 390×844), keyboard use, reduced motion, forced colors and 200% zoom.

Non-goals are changing API/schema/protocol behavior; adding browser persistence; changing workspace/session/CSRF boundaries; mutating GitHub or production; reordering queue/board work; making the board writable; changing merge decisions; installing Ant; weakening CSP; building a prototype; or creating implementation issues.

## Proposed information architecture

### Common hierarchy

Every family uses the same three levels:

1. **Collection** answers “what exists and what needs attention?” It leads with name/status/context, exposes honest filtering/bounds, and has at most one creation primary action.
2. **Item** answers “what is this and is it healthy?” It preserves a route back to the originating collection and presents section navigation before task content.
3. **Task** answers “what am I doing?” It scopes forms or confirmations, explains effect and recovery, preserves item/collection context, and never changes resource silently.

| Family | Collection | Item | Tasks and context rule |
| --- | --- | --- | --- |
| Projects | `/projects`: name, state, organisation | `/projects/:id`: overview/health | Work (implement, queue, pulls, conversations, jobs), Board (read-only), Settings. Always retain project identity and return to its prior section. |
| Organisations | `/orgs`: login, ownership/link state | `/orgs/:id`: Apps and repository coverage | Link/refresh/unlink and GitHub recovery remain owner-only; public guides are contextual help, not another collection level. |
| Runners | `/runners`: name, health, scope | `/runners/:id`: reported/configured state, control history | Create/enroll and Edit are owner tasks. Enrollment secret remains volatile; task completion returns to the created item when contractually possible. |
| Jobs | `/jobs`: bounded, URL-filtered jobs/sweeps | `/jobs/:id`: outcome/status/log/attempts | Cancel/re-run are owner tasks. The item retains a validated collection return URL; queue and sweep order remain plane-defined. |
| Conversations | Project-scoped `/projects/:id/authoring` plus workspace history | `/projects/:id/authoring/:sid`: transcript/state | New, send/cancel, review proposal, confirm/discard, file/retry/close. Explicit project and model choices remain visible; return stays project-aware. |

### Current → proposed route map

“Keep” means the URL remains canonical. Rows marked “prospective option” require a separately authorized implementation and compatibility proof.

| Current route | Proposed destination / treatment | Compatibility and return behavior |
| --- | --- | --- |
| `/`, `/signin`, both `/guide/*`, `/setup` | Keep | Preserve safe sign-in return, public access to guides and `/setup` replace-to-organisations behavior. |
| `/orgs`, `/orgs/:id` | Keep as collection/item | Preserve invalid-ID recovery and owner/viewer control separation. |
| `/projects`, `/projects/new`, `/projects/:id` | Keep | Item gains project-local section navigation; creation remains a task under collection. |
| `/projects/:id/board` | Keep as Board section URL | Remains read-only and keeps caching/truncation disclosure. |
| `/projects/:id/settings` | Keep as Settings section URL | Internally group General, Board, Automation/identity, Configuration and Danger; preserve current deep link. |
| Project item work panels | **Prospective option:** `/projects/:id/work` | Only introduce after authorization. If introduced, old project item remains Overview and work anchors may redirect to the new route; no current link breaks. |
| `/projects/:id/authoring`, `/:sid` | Keep as conversation collection/item | Project-local Work navigation and workspace Chat may both lead here; preserve explicit model override. |
| `/chat` | Keep as owner-only workspace-level conversation start | Invalid explicit `project` becomes recovery, not fallback. |
| `/runners`, `/runners/new`, `/runners/:id`, `/:id/edit` | Keep collection/create/item/edit | Creation completion should prospectively prefer the new item; keep `/runners` fallback if response lacks an ID. |
| `/jobs`, `/jobs/:id` | Keep collection/item | Add validated relative return context prospectively; default remains project-filtered collection when absent. |
| Unknown paths | Keep fallback | Preserve overview recovery and signed-out safe return behavior. |

### Project sections and settings grouping

Proposed project-local navigation is **Overview · Work · Board · Settings**. Overview contains identity, status, organisation, repository summary, routing health and the strongest recovery notice. Work contains implement, queue (plane start order/holds unchanged), pull decisions (unchanged), conversations and recent jobs. Board remains its existing read-only page. Settings groups:

- **General:** name, board reference, control repository and included repositories.
- **Project audit:** current audit state and owner action.
- **Board connection:** current health and recovery.
- **Commit identity and automation:** typed controls over the current whole configuration.
- **Advanced configuration:** raw JSON, clearly marked advanced, with validation and draft policy.
- **Danger zone:** deletion only, separated last.

At mobile width this section navigation is a labelled native select adapter or horizontally non-clipped link list only after keyboard/zoom testing; it must not become an unlabeled icon bar.

## Reusable patterns

Pattern IDs are referenced by the wireframes and rollout.

### P-01 — Application shell

Persistent desktop rail; modal phone drawer; workspace and account controls in the top region; skip link; one `h1`; focus the `h1` after route/workspace changes. Current drawer Escape, focus containment/restoration and collapsed preference are preserved. Loading/access-checking must conceal private content, and unknown roles fail closed.

### P-02 — Collection

`CollectionPage` = page header + optional compact filter summary + source status + responsive list/table + honest result-bound disclosure + empty action. Name/status/context remain visible at 390 px. Rows contain a normal item link; the row itself is not clickable when nested controls exist. Filters are URL-backed. A collapsed mobile filter panel always exposes active-filter count, summary and Clear all.

### P-03 — Item and section navigation

`ItemPage` = collection back link + title/status/context + one primary action or task entry + local section navigation + independent panels. Initial failure names the item and offers retry/back. A refresh failure retains last good content with a stale label. A missing/foreign ID explains it may be removed or inaccessible without leaking existence.

### P-04 — Task form

Use visible labels, concise help, field-level and summary errors, logical fieldsets, and a final action row ordered **Back/Cancel (secondary) → primary**. Long creation flows show step names and progress, allow review before mutation, and retain entered values when a recoverable source fails. Strict positive integers use `/^[1-9]\d*$/`, `Number.isSafeInteger`, and server validation; no `parseInt` prefix acceptance. Submission disables related inputs once, announces pending/success/failure, and returns to the new item. Route leaving or sibling refresh with dirty data requires Stay / Discard; no browser storage.

### P-05 — Action hierarchy and confirmation

- **Primary:** one emphasized next action per task region (Create, Save, Send, Confirm filing).
- **Secondary:** navigation, refresh, edit, format/revert and non-destructive contextual actions.
- **Destructive:** visually distinct, last in the region, never the default focus.

Confirmation states the resource, impact and reversibility. While pending, confirm and dismissal are disabled, the label describes progress, single-flight is enforced, and focus remains/restores to the invoker or resulting status. Inline confirmation is acceptable only when this behavior is demonstrably accessible. This pattern complements [web#106](https://github.com/autop-dev/web/issues/106); its write-plan-specific repositories/progress remain owned there.

### P-06 — Resource state

Use a shared state contract:

| State | Required presentation |
| --- | --- |
| Initial loading | Named `role=status`; reserve layout where helpful; no false empty claims. |
| Empty | State what is absent, why it matters and the role-appropriate next action. |
| Initial error | Named problem, safe error text, Retry and context-preserving Back. |
| Refresh error/stale | Keep last successful data, label it stale with timestamp where available, Retry only the failed source. |
| Unavailable | Do not distinguish foreign from deleted; link to the owning collection/item. |
| Pending mutation | Disable reentry/dismissal; live status; preserve draft and current resource. |
| Success | Update from server response, announce succinctly, and offer next destination. |

### P-07 — Context-preserving navigation

Collection filters live in the query. Links to item pages may carry only a validated same-origin relative `return_to` or equivalent router state that contains no credentials. Back first uses that context, then a documented safe default. Workspace switching intentionally clears resource context and returns to Overview. Explicit invalid context produces a recovery choice, never a silent substitute.

### P-08 — Sensitive and external content

Continue using safe GitHub URL adapters and text nodes. Enrollment tokens remain masked, single-display, memory-only, absent from URLs/commands/storage/logs. Markdown remains limited to the existing safe renderer. No Ant component may bypass these adapters.

## Ant Design blueprint

### Status of this assessment

The audited app has React 19, plain CSS and no Ant dependency (`package.json`). This section maps a **future candidate subset**; no package or CSP was changed. Documentation evidence is not component-behavior evidence. All overlay, focus, inline-style, portal, wave, motion, forced-colors and static-extraction behavior remains **unverified in this app** until the compatibility gate below passes.

Primary sources accessed 2026-10-16:

- [Customize Theme](https://ant.design/docs/react/customize-theme/) documents theme tokens, CSS variables and Ant Design 6 `zeroRuntime`/static-style options. It does not establish compatibility with this app's policy by itself.
- [ConfigProvider](https://ant.design/components/config-provider/) documents component configuration including the wave effect and its disabled option.
- [Compatible style](https://ant.design/docs/react/compatible-style/) documents React/style compatibility considerations; it is planning evidence, not a test of this checkout.
- Existing policy evidence is local: `vite.config.ts:10-18`, `firebase.json:25` and `tests/security.spec.ts:22-29` enforce `script-src 'self'` and `style-src 'self'` with no weakening.

### Components and shared templates

| Proposed template/pattern | Candidate Ant components | Required adapter/constraint |
| --- | --- | --- |
| Shell (P-01) | `Layout`, `Sider`, `Menu`, `Drawer`, `Avatar` | Retain existing router `Link`, skip link, heading focus, workspace fail-closed behavior and drawer focus tests. Portal/container behavior must pass CSP and focus gates. |
| Page/item headers | `Typography.Title`, `Breadcrumb`, `Space`, `Tag` | Breadcrumb entries are real links; one `h1`; status never color-only. |
| Collections (P-02) | `Table` or `List`, `Tag`, `Empty`, `Pagination` only if API later supports it | Do not imply totals/pagination today. Preserve table semantics and independent source errors. |
| Forms (P-04) | `Form`, `Form.Item`, `Input`, `Input.TextArea`, `Checkbox`, `Radio`, `Steps`, `Alert` | Server problems remain all visible. Use native select adapter initially. No draft persistence. |
| Actions (P-05) | `Button`, `Space`, `Alert` | Disable wave globally; use native dialog adapter initially; pending single-flight required. |
| States (P-06) | `Skeleton`/`Spin`, `Result`, `Empty`, `Alert`, `Badge`, `Tag` | Accessible names/live-region behavior must be verified; stale content stays mounted. |
| Descriptions | `Descriptions`, `Card`, `Collapse` | Headings/landmarks remain explicit; no nested interactive clickable card. |
| Conversations | `List`, `Input.TextArea`, `Button`, `Progress`, `Collapse` | Existing safe Markdown, follow behavior, sticky composer and read-only proposal tree remain source of truth. |
| Feedback | `Alert`, `Progress` | No transient-only message for critical results; no dynamic notification portal until proven. |

### Native adapters required at foundation

`NativeSelectField` wraps `<label><select>` with help/error/status and current styling. Use it for workspace, project, model, job filters and project-section navigation until Ant Select's portals, keyboard behavior, dynamic positioning styles, zoom and unchanged CSP pass the real-app gate.

`NativeDialog` wraps `<dialog>` only after browser/focus tests, with an inline accessible confirmation fallback. It must label title/description, trap focus, close on Escape only before submission, disable close/backdrop during pending work, restore focus and render without runtime-injected styles. Ant `Modal` is not admitted to the foundation subset until it passes the same gate.

These adapters are explicit integration seams, not a claim that native controls are automatically correct.

### Brand and tokens

The cream/light surface and restrained gold accent remain. Proposed semantic tokens are names, not final measured values:

| Token | Intent |
| --- | --- |
| `colorBgLayout`, `colorBgContainer` | Warm cream canvas and light panels; preserve current visual direction. |
| `colorPrimary`, `colorLink` | Gold action accent; link variant must meet contrast independently of primary fill. |
| `colorText`, `colorTextSecondary` | Near-black body and muted text with WCAG contrast at actual sizes. |
| `colorSuccess`, `colorWarning`, `colorError`, `colorInfo` | Existing semantic states, always paired with text/icon labels. |
| `colorBorder`, `controlOutline` | Visible panel/control edges and high-contrast focus ring. |
| `borderRadius`, `controlHeight`, spacing scale | Compact but minimum 44×44 px touch targets for primary mobile controls. |
| typography/monospace | System UI body; existing readable monospace for logs/code/token, never remote fonts. |

Token values require contrast measurement in the future built application. Forced colors must use system outlines/borders rather than suppressing them.

### Keyboard, focus, responsive and motion rules

- Preserve native tab order, skip link and route-heading focus. No positive `tabIndex`; no row click as the sole item entry.
- Every icon action has a visible or accessible name. Tooltips are supplementary.
- Error summary focuses only after failed submit; field errors are associated with `aria-describedby`/`aria-invalid`.
- At 390×844, controls reflow rather than horizontally scroll; the jobs table may use a labelled responsive list only if the same core facts and item link remain. At 200% zoom, no two-dimensional page scroll or clipped action is acceptable.
- At foundation, disable Ant wave through documented `ConfigProvider` configuration and disable dynamic component motion globally; state changes must remain understandable without animation. Any later non-essential transition needs separate evidence and must still be disabled under `prefers-reduced-motion`.
- No dynamically computed inline positioning/style, animation nonce, or portal is assumed compatible. Static CSS must be emitted as same-origin build assets.

### zeroRuntime/static extraction assessment and future CSP gate

Ant's documented `zeroRuntime` and static extraction are promising because this app forbids inline styles, but they prove only a styling mode—not that every chosen component avoids dynamic styles/attributes, portals or injected effects. A future implementation must first create a disposable branch, select exact versions compatible with React 19, and build the smallest candidate subset without changing production policy.

The mandatory **pre-migration compatibility gate** must:

1. build the real production app with extracted/static CSS served as same-origin files under the unchanged CSP from `vite.config.ts`/`firebase.json`;
2. fail on any CSP console violation, injected `<style>`, prohibited inline `style`/dynamic positioning dependency, remote asset/font, or recommendation for `unsafe-inline`;
3. exercise link/button clicks, native and candidate selects, validation focus/errors, mutation pending/reentry, dialog open/Escape/backdrop/pending/focus restoration, drawer/overlay portals, and route-heading focus;
4. run with keyboard only, screen-reader semantics inspection, reduced motion, forced colors, 1280×900, 390×844 and 200% zoom;
5. verify safe links/text rendering, session/CSRF boundaries and no new storage; and
6. stop all component migrations if the selected subset cannot comply. There is no silent library fallback or CSP weakening.

The operator-approved future exception covers generated dependency-lockfile metadata only. Future application code and handwritten configuration still require their own authorization and ≤300 changed production lines per story. It is not permission to install anything here.

## Before/after journey traces

### 1. Authentication, workspace switching and access loss

**Before:** private deep link → session bootstrap → safe sign-in return → selected/default workspace. Selector change navigates Overview; access polling conceals content during validation and redirects safely if selection disappears. Unknown roles fail closed.

**After:** same authorization path, with P-01/P-06 states worded consistently and previous private route restored only after sign-in to an accessible workspace. Workspace switch intentionally resets to Overview with heading focus and an announced workspace name. Access loss never preserves or reveals old page data. No token/session storage changes.

### 2. Organisation linking

**Before:** Organisations → refresh GitHub identity/candidates → select org → connect three Apps → inspect repository coverage; owner role is revalidated. Public guide explains credential boundaries.

**After:** same ownership and App flow in P-02/P-03 hierarchy, one prominent “Refresh from GitHub”/link task, explicit per-source pending/error/retry and return to organisation item. [web#105](https://github.com/autop-dev/web/issues/105) supplies setup entry/checklist where applicable; this proposal does not duplicate it. Viewer sees state without links that mutate it.

### 3. Project creation

**Before:** one long numbered form chooses owned organisation, identity/control repository, repositories and board; full-string board validation exists; success opens project; uncovered control may create paused project.

**After:** P-04 presents the same five conceptual sections as progressive steps with review/back/cancel, without weakening ownership/coverage checks or hiding paused consequences. Strict integer adapter is shared. Recoverable source errors keep draft in memory. The final review names organisation, board, control and repositories; one Create request; success opens the item. No new persistence.

### 4. Project configuration

**Before:** project detail mixes monitoring/tasks; Settings contains several independent whole-config forms. Saves serialize and remount siblings, preventing stale writes but losing an unsaved sibling draft; two numeric paths accept prefixes.

**After:** Overview/Work/Board/Settings hierarchy plus grouped settings. A page-level in-memory draft coordinator preserves serialization and shows Stay / Discard / Reload on conflicts or navigation. Strict integer handling fixes UX-002 while the server remains authoritative. Board/queue ordering, pull merge evaluation and read-only board behavior do not change.

### 5. Runner creation, enrollment and management

**Before:** Runners → New → form → one-time masked token/instructions → Done to collection; detail exposes health, policy/reported differences and gated controls.

**After:** same secret boundary and command design. P-04 clarifies progress and failed project loads. Done prefers the created item only when the API response safely identifies it; otherwise collection highlights it. Detail uses P-03/P-06 and keeps force-action warnings, pending/revoked behavior and owner gates unchanged.

### 6. Jobs filtering, detail, cancel and re-run

**Before:** three URL filters → independently loaded jobs/sweeps capped/merged at 100 → detail; detail Back replaces the prior state with a project filter. Confirmations can visually reenter while pending.

**After:** P-02 discloses “up to 100,” provides project-source retry, active-filter summary and Clear all. Mobile disclosure is conditional on validating UX-009. Item links carry a safe relative return, so Back restores project/state/kind or all-project view. P-05 prevents cancel/re-run reentry and names impact. Plane grouping/order, cancellation and re-run eligibility remain unchanged.

### 7. Conversations, proposals, filing, retry and close

**Before:** workspace Chat chooses project/model; invalid explicit project silently falls back; first send creates a session; project conversation list/session handle live turns, cancel, failure retry, read-only proposal, confirm/discard, per-item filing retry and close/delete. History is workspace-wide and proposal/history displays are bounded by their current contracts.

**After:** invalid explicit project becomes an explicit recovery choice. Project and model stay visible until first send; the tested explicit model override remains authoritative even when the project default route is unusable. P-05 confirmation/pending rules wrap proposal actions without changing proposal validation, read-only semantics, filing retry or close behavior. Bounded views say what is shown and never imply totals. #105 owns setup entry/checklist and #106 owns write-plan confirmation/progress.

## Concrete future-feature extension recipe

Example: add a future **Deployments** family without inventing a one-off surface.

1. Define permissions, workspace-scoped API states and unavailable-ID behavior before UI work.
2. Add `/deployments` using P-02: name/environment/status/project, URL filters, explicit result bounds, initial/empty/stale/error states.
3. Add `/deployments/:id` using P-03: collection return context, status/target, sections for Summary/Activity/Settings.
4. Add owner task `/deployments/new` or item action using P-04/P-05; viewers receive the standard read-only boundary.
5. Map only the admitted Ant subset; use `NativeSelectField`/`NativeDialog` until a new component passes the unchanged-CSP gate.
6. Add route inventory, owner/viewer, keyboard, 1280×900, 390×844, 200% zoom, reduced-motion, forced-colors, initial/empty/error/stale/unavailable and safe-return tests.
7. Preserve session, CSRF, safe links/text and no-storage contracts; authorize API/runtime and rollout separately.

This recipe is illustrative. It creates no Deployments issue, route, dependency or implementation authorization.
