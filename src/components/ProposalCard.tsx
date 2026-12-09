// Spec 042 US9: the agent's proposal as a read-only tree of epics, stories
// and standalone issues, with the pinned spec and the authoring branch. The
// person files it or discards it; nothing here is editable (F042-11): a change
// goes through discard and the chat. Bodies are the agent's Markdown and render
// only through the safe renderer.

import { useRef, useState } from 'react'

import type { AuthoringFiling, AuthoringSession, ProposalItem } from '../api/types'
import { safeGithubUrl, targetLabel, targetUrl } from '../lib/format'
import { OutcomeText } from './OutcomeText'
import { Badge, ConfirmButton, FormError, GitHubLink } from './ui'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "1 epic, 4 stories, 1 issue": the non-zero kinds in tree order. */
function proposalSummary(items: ProposalItem[]): string {
  const count = (kind: ProposalItem['kind']) => items.filter((i) => i.kind === kind).length
  const parts = [
    [count('epic'), 'epic', 'epics'],
    [count('story'), 'story', 'stories'],
    [count('standalone'), 'issue', 'issues'],
  ] as const
  return parts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many)).join(', ')
}

/** "acme/api and acme/web", in first-seen order. */
function repoList(items: ProposalItem[]): string {
  const repos = [...new Set(items.map((i) => i.repo))]
  return repos.length < 2 ? repos.join('') : `${repos.slice(0, -1).join(', ')} and ${repos[repos.length - 1]}`
}

/** The plane's refusals of a proposal, one `items[i]: rule` per line (S9.6). */
export function ValidationReasons({ reasons }: { reasons: string[] }) {
  return (
    <ul className="message__reasons" aria-label="Refused items">
      {reasons.map((r, n) => (
        <li key={n}>{r}</li>
      ))}
    </ul>
  )
}

function Progress({ entry }: { entry: AuthoringFiling['items'][string] | undefined }) {
  if (!entry) return <Badge value="pending" />
  if (!('issue' in entry))
    return (
      <span className="proposal__error">
        <Badge value="failed" /> {entry.error}
      </span>
    )
  const link = <GitHubLink href={safeGithubUrl(entry.url) ?? targetUrl(entry.issue)}>{targetLabel(entry.issue)}</GitHubLink>
  const notes = [
    entry.not_assigned?.length ? `Not assigned: ${entry.not_assigned.map((login) => `@${login}`).join(', ')}` : null,
    entry.assign_error,
    entry.error,
  ].filter((note): note is string => !!note)
  if (notes.length === 0) return link
  return (
    <span className="proposal__error">
      {link}{notes.map((note, index) => <span key={`${index}-${note}`} className="muted"> · {note}</span>)}
    </span>
  )
}

type RowProps = { item: ProposalItem; items: ProposalItem[]; session: AuthoringSession }

function Row({ item, items, session }: RowProps) {
  const [open, setOpen] = useState(false)
  const id = `proposal-body-${item.index}`
  const blockers = item.blocked_by ?? []
  const filing = session.filing && 'items' in session.filing ? session.filing : null
  // An item blocker reads as its filed reference once filed, else its title.
  const filed = (b: number) => {
    const entry = filing?.items[String(b)]
    return entry && 'issue' in entry ? entry.issue : undefined
  }
  const blockedBy = blockers.map((b) =>
    typeof b === 'number' ? (filed(b) ?? items.find((i) => i.index === b)?.title ?? `item ${b}`) : b,
  )
  // The item's own anchor and blockers, always shown (S9.2); a body line that
  // merely starts the same way may be stale, so only an identical line counts.
  const lines = new Set(item.body.split('\n').map((l) => l.trim()))
  const footer = [
    session.spec && item.spec_anchor && `Spec: ${session.spec.path}#${item.spec_anchor}`,
    blockers.length > 0 && `Blocked-by: ${blockedBy.join(', ')}`,
  ].filter((line): line is string => !!line && !lines.has(line))
  return (
    <div className="proposal__row">
      <button type="button" className="proposal__title" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        {item.title}
      </button>
      <p className="proposal__meta small">
        <span>{item.kind === 'standalone' ? 'issue' : item.kind}</span>
        <code>{item.repo}</code>
        <Badge value={item.priority} />
        {item.human && <Badge value="human" label="human task" />}
        {item.integration_branch && <code>{item.integration_branch}</code>}
        {item.kind !== 'epic' && item.size_upper_bound != null && <span>≤ {item.size_upper_bound} lines</span>}
        {item.verification_minutes != null && <span>~{item.verification_minutes} min to verify</span>}
        {item.assignees && (
          <span>{item.assignees.length === 0
            ? 'Unassigned'
            : `${item.assignees.length === 1 ? 'Assignee' : 'Assignees'}: ${item.assignees.map((login) => `@${login}`).join(', ')}`}</span>
        )}
        {blockers.length > 0 && (
          <span>
            blocked by{' '}
            {blockers.map((b, n) => (
              <span key={n}>
                {n > 0 && ', '}
                {typeof b === 'string' ? <GitHubLink href={targetUrl(b)}>{b}</GitHubLink> : blockedBy[n]}
              </span>
            ))}
          </span>
        )}
        {filing && <Progress entry={filing.items[String(item.index)]} />}
      </p>
      {open && (
        <div id={id} className="proposal__body">
          <OutcomeText text={item.body} />
          {footer.map((line) => (
            <p key={line} className="proposal__footer small">
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

type Props = {
  session: AuthoringSession
  board: string | null
  /** Resolve true when the plane accepted the decision. */
  onConfirm: () => Promise<boolean>
  onDiscard: () => Promise<boolean>
  busy: boolean
  error: unknown
}

export function ProposalCard({ session, board, onConfirm, onDiscard, busy, error }: Props) {
  const items = session.proposal?.items ?? []
  const filing = session.filing && 'items' in session.filing ? session.filing : null
  const epics = new Set(items.filter((i) => i.kind === 'epic').map((i) => i.index))
  // Stories sit under their epic; anything without one stays at the top.
  const top = items.filter((i) => i.kind !== 'story' || i.parent == null || !epics.has(i.parent))
  // Only an item without an issue can be filed again; link errors retry on the plane.
  const failed = Object.values(filing?.items ?? {}).some((e) => !('issue' in e))
  // A retry files only what has no issue yet (S9.4); the confirmation names it.
  const missing = items.filter((i) => {
    const entry = filing?.items[String(i.index)]
    return !(entry && 'issue' in entry)
  })
  const count = plural(items.length, 'issue', 'issues')
  // The pressed button goes with the decision; focus moves to the card.
  const heading = useRef<HTMLHeadingElement>(null)
  const completion = useRef<HTMLElement | null>(null)
  async function file() {
    completion.current = (await onConfirm()) ? heading.current : null
  }
  return (
    <section className="panel proposal" aria-labelledby="proposal-heading">
      <div className="proposal__header">
        <div>
          <p className="proposal__eyebrow">Read-only proposal</p>
          <h2 id="proposal-heading" ref={heading} tabIndex={-1}>
            Proposal · {proposalSummary(items)}
          </h2>
        </div>
        <Badge
          value={session.state}
          label={session.state === 'proposed' ? 'Ready to file' : session.state === 'filing' ? 'Filing' : 'Filed'}
        />
      </div>
      <p className="proposal__spec small">
        {session.spec && (
          <span>
            Spec <GitHubLink href={session.spec.url}>{session.spec.path}</GitHubLink>{' '}
            <span className="muted">at {session.spec.sha.slice(0, 7)}</span>
          </span>
        )}
        {session.authoring_branch && (
          <span>
            Branch <code>{session.authoring_branch}</code>
          </span>
        )}
        {session.state === 'filed' && board && <GitHubLink href={board}>Project board</GitHubLink>}
      </p>
      <ul className="proposal__tree">
        {top.map((item) => (
          <li key={item.index}>
            <Row item={item} items={items} session={session} />
            {item.kind === 'epic' && (
              <ul>
                {items
                  .filter((s) => s.kind === 'story' && s.parent === item.index)
                  .map((s) => (
                    <li key={s.index}>
                      <Row item={s} items={items} session={session} />
                    </li>
                  ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <FormError error={error} />
      {session.state === 'proposed' && (
        <div className="proposal__actions">
          <ConfirmButton
            label={`File ${count}`}
            confirmLabel={`File ${count} in ${repoList(items)}`}
            description={`Create ${count} in ${repoList(items)} from this read-only proposal.`}
            pendingLabel={`Filing ${count}…`}
            completionFocusRef={completion}
            disabled={busy}
            onConfirm={file}
          />
          <ConfirmButton
            label="Discard proposal"
            confirmLabel="Discard it"
            description="Delete the authoring branch and return to the conversation."
            pendingLabel="Discarding proposal…"
            danger
            disabled={busy}
            onConfirm={async () => {
              await onDiscard()
            }}
          />
        </div>
      )}
      {session.state === 'filing' && failed && (
        <div className="proposal__retry">
          <p role="status">Some issues could not be filed.</p>
          <ConfirmButton
            label="Retry filing"
            confirmLabel={`File ${plural(missing.length, 'issue', 'issues')} in ${repoList(missing)}`}
            description="Retry only the proposal items that do not have a GitHub issue yet."
            pendingLabel="Retrying filing…"
            completionFocusRef={completion}
            disabled={busy}
            onConfirm={file}
          />
        </div>
      )}
    </section>
  )
}
