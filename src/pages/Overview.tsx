import type { ReactNode } from 'react'

import { ApiError, describeError } from '../api/client'
import { endpoints } from '../api/endpoints'
import { ActionButton } from '../components/ActionButton'
import { Badge, GitHubLink, Loading, PageHeader, Time } from '../components/ui'
import { targetLabel, targetUrl } from '../lib/format'
import { orgReady } from '../lib/orgs'
import { Link } from '../components/Link'
import { useWorkspace } from '../lib/session'
import { type Resource, useResource } from '../lib/useResource'
import { CollaborateGuideLink } from './CollaborateGuide'
import { MissingOrgHelp, PersonalAccountNote } from './Orgs'
import '../styles/overview.css'

type Source = Pick<Resource<unknown>, 'data' | 'error' | 'reload'>

/** A source without current data: loading, or failed with its retry. Over
 * data kept from an earlier load whose refresh failed, a stale label as well.
 * Nothing when the data is current. */
function SourceState({ resource, what }: { resource: Source; what: string }) {
  if (!resource.error) return resource.data === undefined ? <Loading label={`Loading ${what}…`} /> : null
  const problems = resource.error instanceof ApiError ? resource.error.problems : []
  return (
    <>
      {resource.data !== undefined && (
        <p className="stale">
          <strong>Stale:</strong> refreshing {what} failed; this is the last successful load.
        </p>
      )}
      <section className="panel panel--error attention__source-error" role="alert">
        <p>{describeError(resource.error)}</p>
        {problems.length > 1 && (
          <ul>
            {problems.map((problem) => <li key={problem}>{problem}</li>)}
          </ul>
        )}
        <ActionButton aria-label={`Try again — ${what}`} onClick={resource.reload}>
          Try again
        </ActionButton>
      </section>
    </>
  )
}

/** Loaded, and its latest refresh did not fail. */
const current = (r: Source) => r.data !== undefined && !r.error

/** The first `shown` items of a list, then how many more there are. */
function Capped<T>({ items, shown, render }: { items: T[]; shown: number; render: (item: T) => ReactNode }) {
  return (
    <ul className="plain">
      {items.slice(0, shown).map(render)}
      {items.length > shown && <li className="muted">and {items.length - shown} more</li>}
    </ul>
  )
}

/** One attention category with its own count (none until its source loads);
 * categories are never added together. A current source with nothing in it
 * shows no category at all. */
function AttentionGroup<T>({
  id,
  title,
  source,
  what,
  items,
  shown,
  unit,
  link,
  lead,
  render,
}: {
  id: string
  title: string
  source: Source
  what: string
  items: T[]
  shown: number
  unit: string
  link: { to: string; label: string }
  lead?: boolean
  render: (item: T) => ReactNode
}) {
  if (current(source) && items.length === 0) return null
  const listed = source.data !== undefined && items.length > 0
  return (
    <section
      className={`panel attention__group${listed ? ' attention__group--warn' : ''}${lead ? ' attention__group--lead' : ''}`}
      aria-labelledby={id}
    >
      <div className="panel__header">
        <h3 id={id}>{title}</h3>
        <Link to={link.to}>{link.label}</Link>
      </div>
      {listed && (
        <span
          className="attention__count"
          aria-label={`${title}: ${items.length} ${unit}`}
        >
          <Badge value={unit} label={`${items.length} ${unit}`} />
        </span>
      )}
      <SourceState resource={source} what={what} />
      {listed && <Capped items={items} shown={shown} render={render} />}
    </section>
  )
}

export default function OverviewPage() {
  const { workspaceId, workspace, canManage } = useWorkspace()
  const canReadWorkspaceOverview = workspace.role !== 'member'
  const orgs = useResource(
    () => canReadWorkspaceOverview ? endpoints.orgs(workspaceId) : Promise.resolve([]),
    [workspaceId, canReadWorkspaceOverview],
  )
  const projects = useResource(() => endpoints.projects(workspaceId), [workspaceId])
  const runners = useResource(
    () => canReadWorkspaceOverview ? endpoints.runners(workspaceId) : Promise.resolve([]),
    [workspaceId, canReadWorkspaceOverview],
    canReadWorkspaceOverview ? 15000 : undefined,
  )
  const escalations = useResource(() => endpoints.escalations(workspaceId), [workspaceId])

  const open = (escalations.data ?? []).filter((e) => e.status === 'open')
  // Offline is a literal status: revoked, pending and draining runners are not.
  const offline = (runners.data ?? []).filter((r) => r.status === 'offline')
  const paused = (projects.data ?? []).filter((p) => p.status === 'paused')
  // Unknown until its source loads: an unavailable list is not "not done yet".
  const steps = [
    {
      done: orgs.data ? orgs.data.some(orgReady) : null,
      text: 'Choose an organisation to connect to Autop',
      to: '/orgs',
    },
    { done: projects.data ? projects.data.length > 0 : null, text: 'Create a project', to: '/projects/new' },
    {
      done: runners.data ? runners.data.some((r) => r.status !== 'revoked') : null,
      text: 'Create and enroll a runner',
      to: '/runners/new',
    },
  ]
  // Only what is still to do: no completed-step ticks.
  const unfinished = steps.filter((s) => s.done === false)
  // "No items" is only said once every attention source is current and empty.
  const empty =
    [escalations, ...(canReadWorkspaceOverview ? [runners] : []), projects].every(current) &&
    open.length + (canReadWorkspaceOverview ? offline.length : 0) + paused.length === 0
  const named = new Map((projects.data ?? []).map((p) => [p.id, p.name]))

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={canManage
          ? 'Open escalations, offline runners and paused projects that need you.'
          : workspace.role === 'member'
            ? 'Open escalations and paused projects in your projects.'
            : 'Open escalations and paused projects in this workspace.'}
      />

      <section className="attention" aria-labelledby="attention">
        <h2 id="attention">Needs attention</h2>
        {empty ? (
          <p className="muted">No items to display.</p>
        ) : (
          <div className="attention__groups">
            <AttentionGroup
              id="attention-escalations"
              title="Open escalations"
              source={escalations}
              what="escalations"
              items={open}
              shown={10}
              unit="open"
              link={{ to: '/jobs?state=attention', label: 'Jobs needing a human' }}
              lead
              render={(e) => (
                <li key={`${e.target}-${e.policy_id}-${e.created_at}`}>
                  <strong className="cell-wrap">
                    {e.policy_id === 'runner-provider-auth' && canReadWorkspaceOverview ? (
                      // A runner's lapsed login: its target is a runner, not GitHub.
                      <Link to="/runners">
                        runner {e.runner_name ?? 'unknown'} · {e.runtime ?? 'runtime'} login failed
                      </Link>
                    ) : e.policy_id === 'runner-provider-auth' ? (
                      <>runner {e.runner_name ?? 'unknown'} · {e.runtime ?? 'runtime'} login failed</>
                    ) : (
                      <GitHubLink href={targetUrl(e.target)}>{targetLabel(e.target)}</GitHubLink>
                    )}
                  </strong>{' '}
                  {e.policy_id === 'runner-provider-auth' ? '·' : `— ${e.policy_id} ·`} <Time iso={e.created_at} />
                  {e.project_id && named.has(e.project_id) && (
                    <>
                      {' · '}
                      <Link to={`/projects/${e.project_id}`}>{named.get(e.project_id)}</Link>
                    </>
                  )}
                </li>
              )}
            />

            {canReadWorkspaceOverview && (
              <AttentionGroup
                id="attention-runners"
                title="Offline runners"
                source={runners}
                what="runners"
                items={offline}
                shown={5}
                unit="offline"
                link={{ to: '/runners', label: 'Runners' }}
                render={(r) => (
                  <li key={r.id}>
                    <strong className="cell-wrap">
                      <Link to={`/runners/${r.id}`}>{r.name}</Link>
                    </strong>
                    <span className="muted">
                      {' '}
                      — last seen <Time iso={r.last_seen_at} />
                    </span>
                  </li>
                )}
              />
            )}

            <AttentionGroup
              id="attention-paused"
              title="Paused projects"
              source={projects}
              what="projects"
              items={paused}
              shown={5}
              unit="paused"
              link={{ to: '/projects', label: 'Projects' }}
              render={(p) => (
                <li key={p.id}>
                  <Link to={`/projects/${p.id}`}>{p.name}</Link>
                  <span className="muted"> — {p.paused_reason?.replace(/_/g, ' ') ?? 'no reason given'}</span>
                </li>
              )}
            />
          </div>
        )}
      </section>
      {/* Outside every category: it stays when there are no open escalations. */}
      {canManage && (
        <p className="muted">
          Unblock a <code>needs-human</code> PR from GitHub: <CollaborateGuideLink />.
        </p>
      )}

      {canManage && unfinished.length > 0 && (
        <section className="panel" aria-labelledby="getting-started">
          <h2 id="getting-started">Getting started</h2>
          <ol className="checklist">
            {unfinished.map((s) => (
              <li key={s.text}>
                <span aria-hidden="true">○</span> <Link to={s.to}>{s.text}</Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      {canReadWorkspaceOverview && <SourceState resource={orgs} what="organisations" />}
      {canManage && orgs.data?.length === 0 && (
        <>
          <MissingOrgHelp />
          <PersonalAccountNote />
        </>
      )}
    </>
  )
}
