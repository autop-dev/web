import type { ReactNode } from 'react'

import { ExternalLink } from '../components/ExternalLink'
import { Link } from '../components/Link'
import { CopyButton, PageHeader } from '../components/ui'
import { GITHUB_WEB } from '../config'
import '../styles/guide.css'

// Public cheat sheet for steering the coder and reviewer from GitHub. Every
// row mirrors a plane rule: atc flows/intake_pr.py (mentions, the
// needs-human removal), intake_review.forced_review, issue_mention (D98's
// `/autop`) and C15 (only an approved pre-review marks a draft ready).

const RULING = `@autop-reviewer Ruling on the finding at path/to/file.yml:123:
<what you decided, and why>. This finding does not apply here.
Do not block on it; review the rest.`

type Cheat = { want: string; how: ReactNode; result: ReactNode }

const CHEATS: Cheat[] = [
  {
    want: 'Ask for a change on a pull request',
    how: (
      <>
        Comment, review or leave an inline comment on a PR labelled <code>autop</code>.
      </>
    ),
    result: (
      <>
        The coder addresses it: it pushes a fix or replies. Not while the PR has{' '}
        <code>needs-human</code>.
      </>
    ),
  },
  {
    want: 'Give the coder a direct instruction',
    how: (
      <>
        Mention <code>@autop-coder</code>, or start the comment with <code>/autop</code>, on a PR
        (comment, review or inline) or on an issue.
      </>
    ),
    result: (
      <>
        The coder acts on it even if the item is on hold. On an issue it may open or update a
        PR. Labels and the board card stay as they are.
      </>
    ),
  },
  {
    want: 'Settle a reviewer finding and unblock a PR',
    how: (
      <>
        Mention <code>@autop-reviewer</code> with your ruling.
      </>
    ),
    result: (
      <>
        A forced review: it removes <code>needs-human</code>, skips the draft, CI and round-limit
        gates, and reads your comment as context.
      </>
    ),
  },
  {
    want: 'Retry after you fixed the cause yourself',
    how: (
      <>
        Remove the <code>needs-human</code> label.
      </>
    ),
    result:
      'On a draft: a fresh round of pre-reviews on the current head. On a ready PR: a forced review with no note.',
  },
]

export function CollaborateGuideLink({
  children = 'How to steer the coder and reviewer',
}: {
  children?: string
}) {
  return <Link to="/guide/collaborate">{children}</Link>
}

export default function CollaborateGuidePage() {
  return (
    <article className="guide">
      <PageHeader
        title="Working with the coder and reviewer"
        subtitle="You steer Autop from GitHub, with comments, mentions and one label. Autop follows only people with write access to the repository: owners, members and collaborators."
        actions={(
          <Link className="btn" to="/guide/organisations">
            Organisation guide
          </Link>
        )}
      />

      <section className="guide-section guide-section--lead" aria-labelledby="cheats">
        <h2 id="cheats">Cheat sheet</h2>
        <ul className="guide-cheats">
          {CHEATS.map((c) => (
            <li key={c.want}>
              <h3>{c.want}</h3>
              <p>
                <span className="guide-cheats__label">Do</span> {c.how}
              </p>
              <p>
                <span className="guide-cheats__label">Then</span> {c.result}
              </p>
            </li>
          ))}
        </ul>
        <p className="muted">
          A plain comment on a PR marked <code>needs-human</code> does nothing: the hold is yours
          to lift. Comments from bots, and from people without write access, are ignored.
        </p>
      </section>

      <section aria-labelledby="ruling">
        <h2 id="ruling">When the reviewer blocks on something only you can decide</h2>
        <p>
          The pre-reviewer reads only the diff, the PR title and body, the pinned spec and the
          coder&rsquo;s reply. If it keeps raising a finding you have already decided, the PR
          reaches the round limit and gets <code>needs-human</code>. Removing the label alone just
          repeats that. Instead, give the reviewer your ruling in a comment:
        </p>
        <div className="guide-command">
          <pre className="code" tabIndex={0} aria-label="Reviewer ruling template">
            <code>{RULING}</code>
          </pre>
          <CopyButton text={RULING} label="Copy template" />
        </div>
        <ul className="guide-list">
          <li>
            <strong>Be specific.</strong> Name the file and line, what you decided and why, and
            say not to block on it.
          </li>
          <li>
            <strong>Your ruling is weighed, not obeyed.</strong> The reviewer is told to take it
            as context and reach its own verdict. With a clear ruling it should drop the finding,
            but the pinned spec can still lead it back.
          </li>
          <li>
            <strong>Approval may leave the PR as a draft.</strong> Only an approved pre-review
            marks a draft ready. If the forced review approves and the PR is still a draft, choose{' '}
            <em>Ready for review</em> yourself, or merge it.
          </li>
          <li>
            <strong>Make it stick.</strong> Record the ruling as a clarification in that
            spec&rsquo;s <code>DECISIONS.md</code> in your control repository. Issues pin the spec
            at a commit, so issues filed after the change carry the ruling. For work already
            open, use the mention.
          </li>
        </ul>
        <p className="guide-help muted">
          These actions happen on{' '}
          <ExternalLink href={GITHUB_WEB}>github.com</ExternalLink>. Autop never asks you to paste
          GitHub credentials into this guide.
        </p>
      </section>
    </article>
  )
}
