# Staging authoring-to-filing verification

This harness is an opt-in destructive verification for one dedicated,
disposable staging project. It proves the deployed console, ATC, runner,
GitHub filing, existing sweep, and scheduler as one path. The ordinary test
suite runs only fixture coverage and never starts this scenario. A green
fixture run is not a live verification result.

## Feature design

`playwright.staging.config.ts` selects only
`tests/e2e-staging-authoring.spec.ts`, uses one Chromium worker, has no retry
or `webServer`, and disables trace, screenshot, and video capture. Pure
validators in `tests/support/` are exercised by the normal suite. The live
spec rejects configuration and read-only preflight mismatches before opening
a conversation, then makes the only authorized writes through the deployed
console's existing confirmation flow. GitHub access is read-only and optional
to configure, but unavailable GitHub evidence makes the live result `NOT
VERIFIED`, never `PASS`.

Reports contain only non-secret target identity and summarized observations.
They are written with owner-only permissions below ignored
`test-results/staging-authoring/`; storage state, cookies, CSRF tokens, and raw
authenticated traffic are never copied into them.

## Required authorization and inputs

Use an existing authenticated Playwright `storageState` file stored outside
the checkout. The authenticated account must own the supplied workspace. Do
not create, copy, widen, or borrow credentials for this run.

Set every value explicitly:

```sh
export AUTOP_STAGING_AUTHORING_ENABLED=true
export AUTOP_STAGING_AUTHORING_ACK=dedicated-disposable-project-with-authoring-mutations
export AUTOP_STAGING_CONSOLE_ORIGIN=https://app.autop.dev
export AUTOP_STAGING_API_ORIGIN=https://api.autop.dev
export AUTOP_STAGING_STORAGE_STATE=/absolute/path/outside/the/checkout/storage-state.json
export AUTOP_STAGING_WORKSPACE_ID=workspace-id
export AUTOP_STAGING_PROJECT_ID=project-id
export AUTOP_STAGING_EXPECTED_ORG=staging-org
export AUTOP_STAGING_BOARD_NUMBER=123
export AUTOP_STAGING_CONTROL_REPO=staging-org/control-repo
export AUTOP_STAGING_TARGET_REPOS=staging-org/repo-one,staging-org/repo-two
export AUTOP_STAGING_EXPECTED_BOT_LOGIN=autop-atc[bot]
export AUTOP_STAGING_FOLLOWUP_ANSWER='Use the first choice and keep the documentation narrowly scoped.'
export AUTOP_STAGING_GITHUB_READS=true
```

The acknowledgement means this exact project, board, and repository allowlist
is disposable and authorized for issue/card creation, a pinned spec commit,
integration branches, and any work its already-configured scheduler starts.
It grants no authority over another project or repository. The preflight reads
`/api/v1/me`, the workspace project, the organisation repository inventory,
and the authoring route. It requires owner membership, an active project, and
exact organisation, board, control-repository, and target-repository matches.
It never changes project settings to make those checks pass.

`AUTOP_STAGING_GITHUB_READS=true` opts into the existing `gh` authentication
context. The harness issues only `GET` requests through `gh api`; it does not
log in, obtain tokens, or write through GitHub. Missing, denied, or incomplete
access is reported as `NOT VERIFIED` and exits unsuccessfully.

## Conversation and assertions

The first message contains a unique `[AUTOP-STAGING <run-id>]` marker, names
the allowed repositories, and asks Autop to ask one question with at least two
choices before proposing. The second message begins with the supplied
`AUTOP_STAGING_FOLLOWUP_ANSWER`, then requests exactly one disposable,
documentation-only epic, exactly two stories bounded to at most 300 lines,
and exactly one dependency between those stories. It supplies a unique
`epic/staging-authoring-<run-id>` integration branch and forbids standalone
issues and human tasks. All three issue titles are also fixed to unique
`AUTOP staging <run-id>: documentation ...` values, so the structural check
does not ask an LLM to judge whether the proposal is the requested run.

Before clicking confirmation, the harness checks the ordered
person/assistant/person exchange, question choices, the exact epic/two-story
tree, repository allowlist, parent and dependency indices, integration branch,
empty plane validation, and commit-pinned control spec. It clicks the existing
two-step **File 3 issues** confirmation once.

After filing it correlates the real session, persisted transcript, proposal
indices, unique filed references, and `filing.merge === "merged"` across a
reload. It reads the project board and queue plus workspace sweep and job
history. A passing result requires all filed cards, a new completed sweep, and
a post-confirmation `implement` job targeting an unblocked filed story. Old
sweeps and unrelated jobs do not count; observed card status and holds are
recorded rather than assuming a Todo race.

Read-only GitHub checks require the configured bot author, matching pinned
spec and integration metadata, native story parents and blocker edges,
integration refs in every affected repository, the spec commit in the control
default branch's ancestry, deletion of the authoring branch, and the session's
merged filing state.

## Deadlines and command

Defaults and accepted bounds are:

| Setting | Default | Bounds |
| --- | ---: | ---: |
| `AUTOP_STAGING_POLL_MS` | 5 seconds | 1–30 seconds |
| `AUTOP_STAGING_TURN_MS` | 10 minutes | 30 seconds–30 minutes |
| `AUTOP_STAGING_FILING_MS` | 10 minutes | 30 seconds–30 minutes |
| `AUTOP_STAGING_SWEEP_MS` | 15 minutes | 30 seconds–45 minutes |
| `AUTOP_STAGING_OVERALL_MS` | 50 minutes | 4–60 minutes |

The two turn deadlines, filing deadline, sweep deadline, and a two-minute
reporting buffer must fit within the overall deadline. All live work, including
each GitHub read, stops at the start of that buffer so overall-budget exhaustion
can still write a sanitized unsuccessful report. Run once:

```sh
npm run test:staging
```

Playwright never retries the complete mutating scenario. Missing configuration
produces a `NOT VERIFIED` report without requests or mutations and returns a
non-zero status. Any `FAIL` or required `NOT VERIFIED` check also returns
non-zero; only complete live evidence produces `PASS`.

## Results and cleanup

Each run writes JSON and Markdown reports containing its run/session IDs,
timestamps, non-secret target, spec identity, proposal-index mapping, issue
URLs, board/sweep/job observations, and a reasoned status for every check.

The staging project owner is responsible for manual cleanup after reviewing
those issue URLs: stop or finish scheduled work according to project policy,
then remove disposable issues/cards, branches, and repositories as authorized.
The harness deliberately does not comment on release issues, call `/sweep`,
delete filed work, or change scheduler/project configuration.
