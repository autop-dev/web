# Annotated low-fidelity wireframes

These static diagrams communicate hierarchy and behavior only. They are not pixel specifications, executable prototypes or screenshots. Desktop target is 1280×900; mobile target is 390×844, with the same design required to reflow at 200% zoom. Pattern links refer to [design-proposal.md](design-proposal.md); finding links refer to [audit.md](audit.md).

## 1. Shell and Overview

Desktop:

```text
┌ Autop ─────────────── Workspace ▾   New chat   Account / Sign out ┐
│ NAV (P-01) │ Overview [H1]                                      │
│ Chat       │ Needs attention                                    │
│ Overview ● │ ┌ Open escalations ─────────── View jobs ┐          │
│ Orgs       │ ├ Offline runners ─ each name → runner ──┤ [A]     │
│ Projects   │ └ Paused projects ─ each → project ──────┘          │
│ Runners    │ Getting started (owner, incomplete only)            │
│ Jobs       │ [source-specific stale/error + Retry] [R]           │
└────────────┴──────────────────────────────────────────────────────┘
```

Mobile:

```text
┌ Menu   Autop                      Workspace ▾ ┐
│ Overview [H1]                                  │
│ Needs attention                                │
│ ┌ Open escalations ───────────────┐             │
│ ├ Offline runners → item [A]      │             │
│ └ Paused projects → item          │             │
│ Getting started                                │
│ [One source failed · Retry] [R]                │
└─────────────────────────────────────────────────┘
 Menu opens a focus-contained drawer; Escape closes and restores focus.
```

- **Hierarchy/navigation:** shell [P-01](design-proposal.md#p-01--application-shell), then Overview attention groups, then onboarding. Workspace change returns here and focuses `h1`.
- **Primary action:** New chat for owners; attention-item links are contextual rather than competing primary buttons.
- **Responsive:** navigation becomes the existing drawer; account/workspace controls wrap without clipping; groups stack. At 200% zoom, the rail yields to the drawer behavior.
- **Recovery:** each failed source retains other groups and gets a named Retry [P-06](design-proposal.md#p-06--resource-state). Access checking replaces all private content.
- **Links:** [UX-011](audit.md#ux-011--offline-runner-attention-entries-lack-item-links), P-01, P-06.

## 2. Collection → item pattern (Organisations, Projects, Runners)

Desktop:

```text
COLLECTION                                      ITEM
┌ Projects [H1]              [+ New project] ┐  ┌ ← Projects  Apollo [H1]  ACTIVE ┐
│ Filters/summary (if any)                   │  │ Org · status · context            │
│ Name/link        Status       Context      │→ │ Overview | Work | Board | Settings│
│ Apollo           active       acme         │  │ [health/summary panels]            │
│ Beacon           paused       acme         │  │ [one source stale · Retry] [R]     │
│ Showing up to N (only when bounded)        │  │ [task entry / role-gated actions]  │
└────────────────────────────────────────────┘  └────────────────────────────────────┘
```

Mobile:

```text
┌ Projects [H1]                 [+ New] ┐
│ [Filters · 2 active ▾] [Clear]        │
│ Apollo →                              │
│ ACTIVE · acme                         │
│ Beacon →                              │
│ PAUSED · acme                         │
└────────────────────────────────────────┘
             ↓ item
┌ ← Projects  Apollo [H1]  ACTIVE       ┐
│ Section: Overview ▾ (native adapter)  │
│ [summary]                              │
│ [source failed · Retry] [R]           │
└────────────────────────────────────────┘
```

- **Hierarchy/navigation:** collection [P-02](design-proposal.md#p-02--collection) → normal item link → item [P-03](design-proposal.md#p-03--item-and-section-navigation). Organisations and Runners use the same skeleton with family-specific facts/actions.
- **Primary action:** one collection create/link action, owner-only. Item management stays on the item/task surface; viewer sees read-only facts.
- **Responsive:** table becomes semantic cards/list, never an all-row click target; name/status/context remain. Active filters stay visible when collapsed.
- **Recovery:** initial failure includes Retry; missing item does not leak ownership and returns to collection; refresh failure keeps stale item.
- **Links:** P-02, P-03, P-06 and [UX-010](audit.md#ux-010--runner-creation-completion-returns-to-the-collection-not-the-created-item).

## 3. Project Overview, Work and Settings

Desktop:

```text
┌ ← Projects  Apollo [H1] ACTIVE       [Pause] [Sweep] ┐
│ Overview ● | Work | Board | Settings                │
│ ┌ Identity / repositories ┐ ┌ Flow health ────────┐ │
│ └─────────────────────────┘ └──────────────────────┘ │
│ Recovery notice: repository source failed [Retry] [R]│
└───────────────────────────────────────────────────────┘

WORK                         SETTINGS
┌ Implement issue [Primary]┐ ┌ General / Project audit ┐
│ Queue (plane order)      │ ├ Board connection         │
│ Pull decisions          │ ├ Identity / Automation    │
│ Conversations           │ ├ Advanced JSON            │
│ Recent jobs             │ └ Danger zone (last)       │
└─────────────────────────┘   [dirty sibling warning R]
```

Mobile:

```text
┌ ← Projects                              ┐
│ Apollo [H1] ACTIVE                      │
│ Section: Work ▾                         │
│ [Implement issue]                       │
│ Queue                                   │
│ Pull decisions                          │
│ Conversations                           │
│ Recent jobs                             │
│ [Repository data failed · Retry] [R]    │
└──────────────────────────────────────────┘
```

- **Hierarchy/navigation:** proposed local sections are prospective; current deep routes remain canonical as mapped in the [route map](design-proposal.md#current--proposed-route-map).
- **Primary action:** section-specific only. Pause/Sweep are secondary contextual actions; Delete stays isolated in Danger zone.
- **Responsive:** panels stack in task order; section selection is labelled and keyboard accessible; no important action becomes icon-only.
- **Recovery:** Work shows repository error instead of endless Loading. Settings warns before a sibling draft is replaced and offers Stay / Discard / Reload while serialized saves remain.
- **Links:** [UX-001](audit.md#ux-001--project-item-has-weak-task-hierarchy), [UX-002](audit.md#ux-002--two-positive-integer-fields-accept-a-numeric-prefix), [UX-003](audit.md#ux-003--saving-one-configuration-form-can-discard-an-unsaved-sibling-draft), [UX-007](audit.md#ux-007--project-implement-panel-can-show-perpetual-loading-after-repository-load-failure), P-04/P-05/P-06.

## 4. Project creation

Desktop:

```text
┌ ← Projects   New project [H1]                         ┐
│ 1 Organisation — 2 Identity — 3 Control — 4 Repos — 5 Board │
│ ┌ Current step: Board ──────────────────────────────┐ │
│ │ ○ Create board (recommended)                     │ │
│ │ ● Existing board                                 │ │
│ │ Board number [ 12 ]  help / inline error         │ │
│ └──────────────────────────────────────────────────┘ │
│ [Back] [Cancel]                         [Review]      │
│ Review: org, board, control, repositories             │
│ [Back]                                  [Create project]│
└───────────────────────────────────────────────────────┘
```

Mobile:

```text
┌ ← Projects  New project [H1]           ┐
│ Step 4 of 5 · Repositories             │
│ [source stale/error · Retry] [R]       │
│ □ acme/api                             │
│ □ acme/web                             │
│                                        │
│ [Back] [Cancel]                        │
│ [Continue]                             │
└─────────────────────────────────────────┘
```

- **Hierarchy/navigation:** task form [P-04](design-proposal.md#p-04--task-form); steps are conceptual and prospective, preserving the current five sections and all ownership/coverage checks.
- **Primary action:** Continue until Review, then Create project exactly once. Back/Cancel are secondary and do not mutate GitHub.
- **Responsive:** one step per mobile view; controls ≥44 px; review values wrap. Draft is memory-only.
- **Recovery:** repository/App failure keeps entered draft and offers Retry; strict integer error prevents Review; leaving a dirty task asks Stay / Discard.
- **Links:** [UX-002](audit.md#ux-002--two-positive-integer-fields-accept-a-numeric-prefix), P-04, P-06.

## 5. Runner detail and enrollment

Desktop:

```text
RUNNER ITEM                                  ENROLLMENT TASK
┌ ← Runners  build-1 [H1] OFFLINE [Edit] ┐  ┌ Runner created [H1]             ┐
│ Summary / reported vs configured       │  │ This token is shown once.       │
│ Runtime health and remedy              │  │ Token [••••••] [Reveal] [Copy]  │
│ Policies / control history             │  │ Command (token not embedded)     │
│ [Force action warning + confirm]       │  │ [Done — I copied it] [Primary]  │
│ [latest refresh failed · Retry] [R]    │  │ Copy failed / enrollment help [R]│
└─────────────────────────────────────────┘  └──────────────────────────────────┘
```

Mobile:

```text
┌ Runner created [H1]                     ┐
│ ONE-TIME TOKEN                          │
│ [••••••••••••]                          │
│ [Reveal] [Copy token]                   │
│ Command wraps; token never in command   │
│ [copy failed guidance] [R]              │
│ [Done — I copied it]                    │
└──────────────────────────────────────────┘
```

- **Hierarchy/navigation:** Runners collection → item [P-03] → Create/Enroll or Edit [P-04]. Done prospectively returns to created item when response identity permits.
- **Primary action:** Create, then Done after explicit copy. Force/update/restart controls stay role- and capability-gated with impact copy.
- **Responsive:** token/actions wrap without horizontal scroll; code block is focusable/scrollable only internally if unavoidable at 200%.
- **Recovery:** copy failure is explicit; lost/reloaded one-time token is never recovered from storage—guide the owner to revoke/recreate through authorized existing behavior. Item refresh error keeps a collection back path and named Retry without exposing stale detail.
- **Links:** [UX-004](audit.md#ux-004--generic-confirmation-can-be-dismissed-and-re-armed-while-its-mutation-is-pending), [UX-010](audit.md#ux-010--runner-creation-completion-returns-to-the-collection-not-the-created-item), P-05/P-08.

## 6. Jobs list and detail

Desktop:

```text
┌ Jobs [H1]                                                ┐
│ Project [All ▾] State [Attention ▾] Kind [Any ▾] [Clear] │
│ 2 active filters · Showing up to 100                     │
│ [Projects failed to load · Retry projects] [R]           │
│ Job/link | Project | Repository | Runner | State | Updated│
│ implement → Apollo ...                                    │
└────────────────────────────────────────────────────────────┘
                         ↓ retains safe return
┌ ← Jobs (Attention · all projects)  implement… [H1]        ┐
│ [Cancel] / [Re-run] [Project]                              │
│ Outcome · Status · Log · Attempts · GitHub actions         │
│ [log disconnected · Reconnect] [R]                         │
└────────────────────────────────────────────────────────────┘
```

Mobile:

```text
┌ Jobs [H1]                         ┐
│ [Filters · 2 active ▾] [Clear]    │
│ Showing up to 100                 │
│ implement →                      │
│ Apollo · NEEDS HUMAN             │
│ repo · runner · updated          │
│ [Jobs stale · Retry] [R]         │
└───────────────────────────────────┘
```

- **Hierarchy/navigation:** collection [P-02] → job item [P-03] with validated return context [P-07](design-proposal.md#p-07--context-preserving-navigation).
- **Primary action:** filtering is immediate/secondary; item Cancel/Re-run is owner-only and confirmed once. Plane ordering and action eligibility remain unchanged.
- **Responsive:** filter disclosure is used only if UX-009 validation confirms value; active state and Clear stay outside. A card/list alternative must retain core facts and item links.
- **Recovery:** independent Jobs/Sweeps/Projects failures name missing/stale data; log offers Pause/Resume/Reconnect. Detail Back restores prior filters.
- **Links:** [UX-004](audit.md#ux-004--generic-confirmation-can-be-dismissed-and-re-armed-while-its-mutation-is-pending), [UX-005](audit.md#ux-005--job-detail-loses-the-collection-return-context), [UX-008](audit.md#ux-008--jobs-bounded-history-and-project-selector-failures-are-not-disclosed), [UX-009](audit.md#ux-009--jobs-filters-likely-dominate-the-first-mobile-viewport).

## 7. Conversations and proposal

Desktop:

```text
┌ Chat history │ Apollo / Plan API change [H1]            ┐
│ recent ...   │ Transcript (You / Autop / Note)          │
│              │ ┌ Proposal: 3 issues [read-only] ──────┐ │
│              │ │ tree / validation / filing progress  │ │
│              │ │ [Discard] [File 3 issues] [Primary]  │ │
│              │ └───────────────────────────────────────┘ │
│              │ Composer + explicit model before send    │
│              │ [failed turn: draft restored · Retry] [R]│
└──────────────┴────────────────────────────────────────────┘
```

Mobile:

```text
┌ Menu  Apollo conversation [H1] Chats ▸ ┐
│ Transcript (scroll region)              │
│ Proposal summary                        │
│ [expand issue details]                  │
│ filing: 2 done · 1 failed [Retry failed]│
│ [recovery notice] [R]                   │
├ sticky composer / status ───────────────┤
│ Message…                    [Send]       │
└──────────────────────────────────────────┘
```

- **Hierarchy/navigation:** workspace Chat or project conversation collection → session item. History remains bounded/current-contract and workspace-scoped; project context is always visible.
- **Primary action:** Send; when proposed, File after impact-specific confirmation. Proposal remains read-only; change via Discard + chat. #106 owns write-plan-specific detail/progress.
- **Responsive:** sticky composer stays reachable with 44 px controls and no horizontal overflow; history becomes drawer/secondary region; new messages do not pull readers from older content.
- **Recovery:** invalid explicit project shows selection recovery; failed send restores draft; turn cancellation/failure and per-item filing retry remain; pending confirmation cannot dismiss/reenter.
- **Links:** [UX-004](audit.md#ux-004--generic-confirmation-can-be-dismissed-and-re-armed-while-its-mutation-is-pending), [UX-006](audit.md#ux-006--invalid-explicit-chat-project-silently-changes-context), P-05/P-07/P-08, [web#106](https://github.com/autop-dev/web/issues/106).

## 8. Sign-in and public guides

Desktop:

```text
SIGN IN                                      PUBLIC GUIDE
┌ Autop [H1]                              ┐  ┌ Organisations and credentials [H1] ┐
│ Sign in with GitHub [Primary link]      │  │ Security explanation / steps       │
│ safe return summary (no secret)         │  │ Commands/links as text              │
│ [OAuth error or waitlist explanation] R │  │ [Copy] → Copied / Copy failed [R]   │
│ Signed in as another account? Back      │  │ Sign in to Autop                    │
└──────────────────────────────────────────┘  └─────────────────────────────────────┘
```

Mobile:

```text
┌ Autop [H1]                       ┐
│ Sign in with GitHub              │
│ [waitlist/error explanation] [R] │
│ Why GitHub / credential boundary │
└───────────────────────────────────┘

┌ Collaborate guide [H1]           ┐
│ numbered recovery steps          │
│ command wraps as text            │
│ [Copy] status                    │
│ Sign in to Autop                 │
└───────────────────────────────────┘
```

- **Hierarchy/navigation:** Sign-in is outside the private shell; guides remain public. A successful safe relative return resumes intent; invalid/external return falls back to Overview.
- **Primary action:** GitHub sign-in link; guide actions are copy/navigation, never credentials entry.
- **Responsive:** single column, readable commands, no clipped URLs at 200%; heading is the focus target.
- **Recovery:** sign-in error/waitlist remains visible even with an existing session; Copy failure is textual; private deep links survive through sanitized `return_to`.
- **Links:** P-01, P-06, P-08 and the session states in [audit.md](audit.md#cross-cutting-session-and-workspace-states).
