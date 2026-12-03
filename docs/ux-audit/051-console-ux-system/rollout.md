# Proposed rollout and acceptance record

This roadmap is recommendation only. It creates no implementation issue, changes no existing issue, installs no dependency, and authorizes no product, production or GitHub mutation. Every stage requires a separately approved implementation scope.

## Prioritized adoption stages

### Stage 0 — Compatibility evidence before migration (gate, not rollout)

**Scope:** prove the exact Ant subset, React peer compatibility, static extraction and native adapters in a disposable future branch under the unchanged production CSP. Exercise keyboard/focus, native/candidate select and dialog, validation, pending actions, overlays, reduced motion, forced colors, 1280×900, 390×844 and 200% zoom. Fail on CSP violations, runtime style injection, remote assets or any need for `unsafe-inline`.

**Dependencies:** separately authorized dependency work; exact version selection; production-like Vite build/preview; the gate in [design-proposal.md](design-proposal.md#zeroruntimestatic-extraction-assessment-and-future-csp-gate).

**Risks:** zeroRuntime/static extraction may not cover dynamic styles, wave, portals or positioning; native adapters may need retained plain CSS; version peers may exceed a future story budget.

**Exit gate:** evidence from the built real app, not documentation inference. No surface migration starts if it fails. The generated-lockfile-only future sizing exception does not authorize this story and does not relax the ≤300 handwritten production-line limit.

### Stage 1 — Context and recovery correctness (P1)

**Recommended scope:** strict integer adapter (UX-002); settings draft policy without weakening serialized whole-config saves (UX-003); pending-safe confirmation (UX-004); Jobs return context (UX-005); explicit invalid-chat-project recovery (UX-006); project repository error/Retry (UX-007); Jobs bound/project-source disclosure (UX-008); offline runner links (UX-011).

**Dependencies:** separately approved small stories; API contract review for return context; integration rather than duplication with [web#106](https://github.com/autop-dev/web/issues/106); regression coverage of server validation, authorization, safe return paths and action single-flight.

**Risks:** a page-level settings draft can reintroduce stale whole-config writes; return context can become an open redirect if not restricted to a safe relative route; confirmation refactors can affect many mutations.

**Exit gates:** owner/viewer and workspace-switch tests; full failure/retry paths; duplicate-request assertions; safe-relative-return cases; unchanged session/CSRF/storage/CSP tests; both viewports, 200% zoom, reduced motion and forced colors for changed UI.

### Stage 2 — Navigation hierarchy and responsive density (P2)

**Recommended scope:** project Overview/Work/Board/Settings hierarchy (UX-001), conditional mobile Jobs filter disclosure after validation (UX-009), runner-create completion to item when supported (UX-010), and common collection/item/state templates.

**Dependencies:** Stage 1 primitives; route compatibility decision; UX-009 reproduction; API response check for runner ID; coordinate setup entry/checklist with [web#105](https://github.com/autop-dev/web/issues/105).

**Risks:** new project routes can break bookmarks or current navigation highlighting; collapsible filters can hide active state; restructuring can accidentally reorder queue/pull semantics or bury recovery.

**Exit gates:** redirects/deep links if a prospective Work route is authorized; route-focus/back tests; visual proof at 1280×900 and 390×844; 200% zoom; all queue/board/pull order and read-only assertions unchanged.

### Stage 3 — Incremental Ant component adoption (conditional)

**Recommended scope:** only components admitted by Stage 0, one shared template/surface per bounded story. Start with non-overlay primitives (tokens, Typography, Button, Alert/Tag) before collections/forms; retain `NativeSelectField` and `NativeDialog` until their alternatives independently pass.

**Dependencies:** green Stage 0; approved dependency and code budget; cream/gold token contrast evidence.

**Risks:** mixed systems create inconsistent spacing/focus; large mechanical migration obscures semantic regressions; CSP behavior can differ between dev and production build.

**Exit gates:** each migrated surface passes unchanged production-build CSP, semantic/keyboard/forced-colors/reduced-motion/mobile/zoom checks and existing full gates. No bulk migration.

## Finding disposition

| Finding | Disposition | Priority/stage | Preservation and validation |
| --- | --- | --- | --- |
| [UX-001](audit.md#ux-001--project-item-has-weak-task-hierarchy) | Adopt project section hierarchy prospectively | P2 / Stage 2 | Preserve current URLs/deep links, board read-only state, queue/start ordering and pull decisions; validate both viewports/zoom. |
| [UX-002](audit.md#ux-002--two-positive-integer-fields-accept-a-numeric-prefix) | Fix with shared strict adapter | P1 / Stage 1 | Keep server validation; test prefixes, whitespace, zero, unsafe integers and valid positive digits. |
| [UX-003](audit.md#ux-003--saving-one-configuration-form-can-discard-an-unsaved-sibling-draft) | Fix with explicit coordinated draft policy | P1 / Stage 1 | Preserve one whole-config save at a time; test sibling dirty/save/refusal/navigation/reload. |
| [UX-004](audit.md#ux-004--generic-confirmation-can-be-dismissed-and-re-armed-while-its-mutation-is-pending) | Fix shared pending behavior; integrate #106 | P1 / Stage 1 | Assert one request, no pending dismissal/reentry, impact copy and focus restoration. |
| [UX-005](audit.md#ux-005--job-detail-loses-the-collection-return-context) | Preserve validated collection context | P1 / Stage 1 | Reject external/protocol-relative returns; fallback remains project Jobs. |
| [UX-006](audit.md#ux-006--invalid-explicit-chat-project-silently-changes-context) | Replace silent fallback with recovery | P1 / Stage 1 | Preserve explicit model override and no-project empty state; test workspace switch/stale links. |
| [UX-007](audit.md#ux-007--project-implement-panel-can-show-perpetual-loading-after-repository-load-failure) | Show named error/Retry or stale data | P1 / Stage 1 | Test active and paused project source failures independently. |
| [UX-008](audit.md#ux-008--jobs-bounded-history-and-project-selector-failures-are-not-disclosed) | Disclose cap and project source state | P1 / Stage 1 | Do not claim totals/pagination; preserve merged order and independent jobs/sweeps recovery. |
| [UX-009](audit.md#ux-009--jobs-filters-likely-dominate-the-first-mobile-viewport) | Defer implementation pending reproduction | P2 / Stage 2 if confirmed | Validate 390×844/200% with active filters, errors and keyboard; disclosure must expose count/summary/Clear. |
| [UX-010](audit.md#ux-010--runner-creation-completion-returns-to-the-collection-not-the-created-item) | Conditional item return | P2 / Stage 2 | First verify response supplies safe runner ID; never persist or place token in URL. |
| [UX-011](audit.md#ux-011--offline-runner-attention-entries-lack-item-links) | Add item links | P1 quick win / Stage 1 | Preserve group/footer semantics and viewer access; mobile/keyboard check. |

Every finding has a disposition; UX-009 is the only evidence-gated deferral and UX-010 is contract-gated.

## Existing-work integration

- [web#105](https://github.com/autop-dev/web/issues/105) owns setup conversation entry points and its checklist. Future collection/item hierarchy must make room for those entries without restating or replacing that work.
- [web#106](https://github.com/autop-dev/web/issues/106) owns setup write-plan review, confirmation, progress and retry. P-05 is the common interaction contract that work can adopt; this proposal does not create a second write-plan deliverable.
- Neither issue is changed by this proposal and neither blocks the independent audit. No follow-up issue was filed.

## Preserved contracts and rollout hazards

All future stages must preserve workspace-scoped requests, owner/viewer boundaries, organisation ownership checks, in-memory CSRF/session state, safe sign-in return paths, safe external links/text rendering, volatile enrollment tokens, explicit eligible chat-model override, board/queue ordering, read-only board semantics, evaluated merge decisions, attempt/capability guards and runner execution boundaries. No operational state belongs in browser storage.

Primary hazards are cross-workspace stale responses, foreign/deleted identifier disclosure, unsafe return URLs, duplicate mutations, lost drafts, false completeness claims for bounded data, hidden active filters, CSP runtime styles/portals and inaccessible focus after route/dialog/drawer transitions.

## Deferred and future verification

The following are explicitly **unverified**, not passes:

- No fictional design preview, live tenant, real plane, production operation or credential-bearing flow was run.
- No screenshots were captured; this documentation-only change does not trigger the repository visual-change screenshot gate.
- Mobile Jobs density (UX-009), all 200% zoom cases and the proposed layouts require future UI implementation/validation.
- Ant was not installed. Component behavior, React peer compatibility, zeroRuntime/static extraction, portal/overlay styles, native adapter behavior and production-CSP compatibility remain unverified until Stage 0.
- Runner creation response suitability for direct item return remains unverified.
- No API totals or pagination contract was found; the proposal intentionally does not claim either.

## Named document acceptance reviews

Performed 2026-10-16 as document/source inspections against audited SHA `2a0b335674ffb42d7e7577ed2b5f89a8ff5810a9`. These are not runtime product tests.

| Review | Result | Evidence and pass-rule check |
| --- | --- | --- |
| `review_route_state_coverage` (S1.1 / FR-001) | PASS | [Route inventory](audit.md#route-inventory-hierarchy-roles-and-recovery) equals all 20 `ROUTES` entries plus `/signin`, unknown fallback and [cross-cutting workspace states](audit.md#cross-cutting-session-and-workspace-states). Every route has purpose/entry/forward/back/roles and every required state cell has SV/H/U/NA classification or validation. |
| `review_findings_evidence_and_overlap` (S1.2 / FR-002) | PASS | [Findings](audit.md#findings) UX-001…UX-011 each include route/role/state, resolvable evidence, confidence, severity/impact and fix. [Existing good](audit.md#existing-good-behavior-to-preserve) is separate; [overlap](audit.md#existing-work-overlap-and-boundaries) links #105/#106 without duplicating scope. |
| `review_information_architecture_and_patterns` (S1.3 / FR-003) | PASS | [Common hierarchy](design-proposal.md#common-hierarchy) covers all five families; [route map](design-proposal.md#current--proposed-route-map), project sections, P-01…P-08 state/action/form/return rules and [Deployments recipe](design-proposal.md#concrete-future-feature-extension-recipe) meet the rule. Route changes are explicitly prospective. |
| `review_annotated_wireframes` (S1.4 / FR-004) | PASS | [wireframes.md](wireframes.md) has all eight named groups, each with desktop/mobile diagrams, hierarchy/navigation, primary action, responsive/zoom notes, recovery state and pattern/finding links. |
| `review_ant_blueprint_and_csp_assumptions` (S1.5 / FR-005) | PASS | [Ant blueprint](design-proposal.md#ant-design-blueprint) names components/templates/tokens/adapters, cream/gold and accessibility rules; cites primary sources/access date; distinguishes documentation from unverified behavior; disables wave/dynamic motion and defines a fail-closed unchanged-CSP gate. No dependency/CSP change. |
| `review_end_to_end_flow_preservation` (S1.6 / FR-006) | PASS | [Seven before/after traces](design-proposal.md#beforeafter-journey-traces) cover auth/workspace, organisations, project create/config, runners, jobs and conversations and explicitly preserve model, board/queue/merge, read-only and token boundaries. All evidence-backed leads have dispositions. |
| `review_rollout_and_docs_only_scope` (S1.7 / FR-007) | PASS | [Stages](rollout.md#prioritized-adoption-stages) include dependencies/risks/gates; [finding disposition](rollout.md#finding-disposition) is complete; deferred checks are honest; scope proof below confirms documentation only and no rollout/backlog/live writes. |

### Cross-document consistency check

- Finding IDs are exactly UX-001 through UX-011 in audit and disposition; wireframes link only to those IDs.
- Pattern IDs P-01 through P-08 originate in the proposal and are used consistently in wireframes.
- Current routes remain baseline; `/projects/:id/work` and all Ant adoption are consistently labelled prospective.
- #105/#106 ownership is consistent across audit, proposal and rollout.
- Relative document/anchor links were inspected after authoring; external links are limited to primary Ant documentation and the two existing GitHub issues.

## Final scope and verification record

### Diff proof

- Audited merge base/source head: `2a0b335674ffb42d7e7577ed2b5f89a8ff5810a9`; the final review compared that base to the complete working tree before publication.
- Changed-file count: **4**. Deterministic manifest: `docs/ux-audit/051-console-ux-system/{audit,design-proposal,rollout,wireframes}.md`.
- Allowed files: `audit.md`, `design-proposal.md`, `wireframes.md`, `rollout.md` under this directory only.
- Production lines changed: **0**. Runtime, tests, configuration, dependencies and lockfiles changed: **none**.
- Authorization, credential, session/CSRF, workspace, automation, queue/board/merge and production-operation boundaries are recommendations-to-preserve only; no executable change exists.
- High-effort review pass 1 found a blocking route-count mismatch (19 documented versus 20 declared) and overstatements about three refresh states; all were corrected, along with explicit per-route return behavior. Required pass 2 inspected the corrected complete four-file diff, re-counted 22 inventory/matrix rows (20 routes + sign-in + fallback), 11 complete finding/disposition records, seven flow/review groups and eight wireframe groups, and found no remaining blocking or non-blocking findings. `git diff --cached --check` and the relative-anchor inspection passed.

### Repository gates

Final results and measured runtimes are recorded here after the complete diff review. Optional UI observations remain unverified as listed above.

| Command | Result | Runtime / evidence |
| --- | --- | --- |
| `npm ci` | PASS | 1.6 s; installed the locked 120 packages. npm reported one existing high-severity audit advisory; no dependency or lockfile changed. |
| `npm run lint` | PASS | 0.5 s after dependency install. The first launch could not find `oxlint` before `npm ci`; it executed cleanly afterward. |
| `npm run typecheck` | PASS | 3.6 s; `tsc -b`. |
| `npm test -- --reporter=line --workers=3 --timeout=30000` | PASS | 1.8 min final run; 352 passed, 157 screenshot cases skipped because `SCREENSHOTS` was unset. Used the checkout's isolated port and a temporary user-space copy of Playwright's Debian libraries/fonts because the runner exported shared-port CI settings and lacked browser OS packages. Earlier launch attempts failed on the occupied port, then missing libraries/font configuration; none was reported as a product-test result. |

No UI screenshots or optional real-plane tests are claimed. The passing final suite is the existing product gate, not an observation of the proposed, unimplemented layouts.
