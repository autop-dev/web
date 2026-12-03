import { useEffect, useState } from 'react'

import { endpoints } from '../api/endpoints'
import { describeError } from '../api/client'
import type { Job, Project } from '../api/types'
import { ActionButton } from '../components/ActionButton'
import { CollectionPage } from '../components/CollectionPage'
import { NativeSelectField } from '../components/NativeSelectField'
import { Badge, Empty, GitHubLink, Loading, Time } from '../components/ui'
import { jobTargetUrl } from '../lib/format'
import { JOB_KINDS, JOB_STATE_GROUPS, jobsCollectionHref } from '../lib/jobsReturn'
import { HOUSEKEEPING, withoutHousekeeping } from '../lib/housekeeping'
import { navigate, useLocation } from '../lib/router'
import { Link } from '../components/Link'
import { useWorkspace } from '../lib/session'
import { useResource, type Resource } from '../lib/useResource'
import '../styles/jobs.css'

// Rows in these states get a mark at the row's start, in their badge's tone,
// and a heavier badge; they stay where the API put them (newest first).
const ATTENTION = new Set(JOB_STATE_GROUPS.attention.states)
// The State filter's `Queued or running` group is the in-flight definition.
const IN_FLIGHT = new Set(JOB_STATE_GROUPS.active.states)
const PHONE_FILTERS = '(max-width: 40rem)'

function usePhoneFilters(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_FILTERS).matches)

  useEffect(() => {
    const query = window.matchMedia(PHONE_FILTERS)
    const update = () => setPhone(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  return phone
}

// What the plane says about a job's runner, never more: an older plane sends
// no attribution, a deleted runner has no name, and an unknown source is
// claimed as neither current nor last.
function RunnerCell({ runner }: { runner: Job['runner'] }) {
  if (runner?.source === 'none') return <span className="muted">Unassigned</span>
  if (!runner?.name || !['current', 'latest'].includes(runner.source)) return <span className="muted">Unavailable</span>
  return (
    <>
      {runner.name}{' '}
      {runner.source === 'latest' && <span className="job-last-attempt">last attempt</span>}
    </>
  )
}

const LIMIT = 100
const time = (j: Job) => Date.parse(j.created_at) || 0
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Spec 031: an unknown state is finished; a cancellation request changes nothing.
function phase(job: Job): 'running' | 'queued' | 'done' {
  if (job.state === 'queued') return 'queued'
  return IN_FLIGHT.has(job.state) ? 'running' : 'done'
}

// The capped sample in two groups: running newest first, then queued in
// pickup order (oldest first), then finished newest first; labelled only
// when both groups have entries.
function group(entries: Job[]): { label: string | null; entries: Job[] }[] {
  const running = entries.filter((e) => phase(e) === 'running')
  const queued = entries.filter((e) => phase(e) === 'queued').sort((a, b) => time(a) - time(b) || order(a.id, b.id))
  const done = entries.filter((e) => phase(e) === 'done')
  const active = [...running, ...queued]
  if (!active.length || !done.length) return [{ label: null, entries: [...active, ...done] }]
  return [
    { label: `Queued or running (${active.length})`, entries: active },
    { label: 'Finished', entries: done },
  ]
}

function ProjectCell({ id, names }: { id: string; names: Map<string, string> }) {
  const project = names.get(id)
  return (
    <td className="cell-wrap job-context">
      {project === undefined ? <span className="muted">{id}</span> : <Link to={`/projects/${id}`}>{project}</Link>}
    </td>
  )
}

/** The jobs in the API's order (newest first), in groups when `grouped`. */
export function JobTable({
  jobs,
  grouped = false,
  projects = [],
  originatingJobsHref,
}: {
  jobs: Job[]
  grouped?: boolean
  projects?: Project[]
  originatingJobsHref?: string
}) {
  const names = new Map(projects.map((p) => [p.id, p.name]))
  const groups = grouped ? group(jobs) : [{ label: null, entries: jobs }]
  return (
    <div className="table-wrap">
      <table className="table table--jobs">
        <caption className="visually-hidden">Jobs</caption>
        <thead>
          <tr>
            <th scope="col">Job</th>
            <th scope="col">Project</th>
            <th scope="col">Repository</th>
            <th scope="col">Runner</th>
            <th scope="col">State</th>
            <th scope="col" className="hide-narrow">
              Priority
            </th>
            <th scope="col" className="hide-narrow">
              Updated
            </th>
          </tr>
        </thead>
        {/* By position, so a changing count or a group appearing keeps rows mounted. */}
        {groups.map((g, n) => (
          <tbody key={n}>
            {g.label && (
              <tr className="job-group">
                <th scope="rowgroup" colSpan={7}>
                  {g.label}
                </th>
              </tr>
            )}
            {g.entries.map((job) => (
              <tr key={job.id} className={ATTENTION.has(job.state) ? 'job-attention' : undefined}>
                <th scope="row" className="job-id">
                  <Link to={`/jobs/${job.id}${originatingJobsHref ? `?return_to=${encodeURIComponent(originatingJobsHref)}` : ''}`}>{job.kind.replace(/_/g, ' ')}</Link>
                </th>
                <ProjectCell id={job.project_id} names={names} />
                <td className="cell-wrap job-target">
                  <GitHubLink href={jobTargetUrl(job.target)}>{job.target}</GitHubLink>
                </td>
                <td className="cell-wrap job-context">
                  <RunnerCell runner={job.runner} />
                </td>
                <td>
                  <Badge value={job.state} />
                  {job.cancel_requested && job.state === 'leased' && <span className="muted"> cancelling</span>}
                </td>
                <td className="hide-narrow job-meta">{job.priority}</td>
                <td className="hide-narrow job-meta">
                  <Time iso={job.updated_at} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}

// The read's own state, so a failed or loading read is never shown as an
// empty history.
function SourceStatus({
  name,
  rows,
  resource,
}: {
  name: string
  rows: unknown[] | undefined
  resource: { error: unknown; loading: boolean; reload: () => void }
}) {
  if (!resource.error) return rows ? null : <Loading label={`Loading ${name.toLowerCase()}…`} />
  if (rows === undefined && resource.loading) return <Loading label={`Loading ${name.toLowerCase()}…`} />
  return (
    <div className="panel panel--error source-status" role="alert">
      <p>
        {rows
          ? `${name} could not refresh; showing the last loaded entries. `
          : `${name} could not load, so they are missing below. `}
        {describeError(resource.error)}
      </p>
      <ActionButton onClick={resource.reload}>
        Retry {name.toLowerCase()}
      </ActionButton>
    </div>
  )
}

function ProjectsStatus({ resource }: { resource: Resource<Project[]> }) {
  if (!resource.error || (resource.data === undefined && resource.loading)) {
    return resource.data ? null : <div id="projects-source-status"><Loading label="Loading projects…" /></div>
  }
  return (
    <div id="projects-source-status" className="panel panel--error source-status" role="alert">
      <p>
        {resource.data
          ? 'Projects could not refresh; showing the last loaded choices. '
          : 'Projects could not load; project choices are unavailable. '}
        {describeError(resource.error)}
      </p>
      <ActionButton onClick={resource.reload}>
        Retry projects
      </ActionButton>
    </div>
  )
}

export default function JobsPage() {
  const { workspaceId } = useWorkspace()
  const { search } = useLocation()
  const phoneFilters = usePhoneFilters()
  const [phoneFiltersOpen, setPhoneFiltersOpen] = useState(false)
  const projectId = search.get('project') ?? ''
  const group = search.get('state') ?? ''
  const kind = search.get('kind') ?? ''
  const projects = useResource(() => endpoints.projects(workspaceId), [workspaceId], 15000)
  const states = JOB_STATE_GROUPS[group]?.states ?? []
  const originatingJobsHref = jobsCollectionHref(search)
  const selectedProject = projects.data?.find((project) => project.id === projectId)
  const activeFilters = [
    projectId ? `Project: ${selectedProject?.name ?? projectId}` : null,
    group ? `State: ${JOB_STATE_GROUPS[group]?.label ?? group}` : null,
    kind ? `Kind: ${kind.replace(/_/g, ' ')}` : null,
  ].filter((label): label is string => label !== null)
  // Each read carries the selection it answered, so a slower answer for the
  // previous filters is never shown as this selection's history.
  const key = `${workspaceId}|${projectId}|${group}|${kind}`
  const jobs = useResource(
    () =>
      endpoints
        .jobs(workspaceId, {
          project_id: projectId || undefined,
          state: states,
          kind: kind || undefined,
          exclude_kind: HOUSEKEEPING,
          limit: LIMIT,
        })
        .then((rows) => ({ key, rows: withoutHousekeeping(rows) })),
    [key],
    5000,
  )
  const jobRows = jobs.data?.key === key ? jobs.data.rows : undefined
  // Spec 031's in-flight-first groups answer "what is happening now", so
  // they show while no state or kind narrows the list.
  const unfiltered = !group && !kind

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(search)
    if (value) next.set(key, value)
    else next.delete(key)
    const qs = next.toString()
    navigate(`/jobs${qs ? `?${qs}` : ''}`, { replace: true })
  }

  function clearFilters() {
    const next = new URLSearchParams(search)
    for (const key of ['project', 'state', 'kind']) next.delete(key)
    const qs = next.toString()
    navigate(`/jobs${qs ? `?${qs}` : ''}`, { replace: true })
  }

  return (
    <CollectionPage
      sourceName="Jobs"
      dataPresent
      title="Jobs"
      subtitle={
        unfiltered
          ? 'Work Autop scheduled for your runners: running first, then queued in pickup order, then finished, newest first.'
          : 'Work Autop scheduled for your runners that matches the filters, newest first.'
      }
    >
      <div className="jobs-collection">
      <details
        className="jobs-filters-disclosure"
        open={!phoneFilters || phoneFiltersOpen}
        onToggle={(event) => phoneFilters && setPhoneFiltersOpen(event.currentTarget.open)}
      >
        <summary>Filters{activeFilters.length > 0 ? ` · ${activeFilters.length} active` : ''}</summary>
      <form className="filters" aria-label="Filter jobs" onSubmit={(e) => e.preventDefault()}>
        <NativeSelectField
          id="f-project"
          label="Project"
          fieldClassName="field"
          value={projectId}
          disabled={projects.data === undefined}
          aria-describedby={projects.data === undefined || projects.error ? 'projects-source-status' : undefined}
          onChange={(e) => setFilter('project', e.target.value)}
        >
            <option value="">{projects.data ? 'All projects' : 'Project options unavailable'}</option>
            {projectId && !selectedProject && <option value={projectId}>Selected project: {projectId}</option>}
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </NativeSelectField>
        <NativeSelectField id="f-state" label="State" fieldClassName="field"
          value={group} onChange={(e) => setFilter('state', e.target.value)}>
            {Object.entries(JOB_STATE_GROUPS).map(([key, g]) => (
              <option key={key} value={key}>
                {g.label}
              </option>
            ))}
        </NativeSelectField>
        <NativeSelectField id="f-kind" label="Kind" fieldClassName="field"
          value={kind} onChange={(e) => setFilter('kind', e.target.value)}>
            <option value="">Any kind</option>
            {JOB_KINDS.map((k) => (
              <option key={k} value={k}>
                {k.replace(/_/g, ' ')}
              </option>
            ))}
        </NativeSelectField>
      </form>
      </details>
      {activeFilters.length > 0 && (
        <div className="jobs-filter-summary" aria-live="polite">
          <p>
            <strong>{activeFilters.length} active {activeFilters.length === 1 ? 'filter' : 'filters'}:</strong>{' '}
            {activeFilters.join('; ')}
          </p>
          <ActionButton onClick={clearFilters}>
            Clear all
          </ActionButton>
        </div>
      )}
      <p className="jobs-bound muted">Showing up to 100 matching entries.</p>
      <ProjectsStatus resource={projects} />
      <SourceStatus name="Jobs" rows={jobRows} resource={jobs} />
      {jobRows?.length === 0 ? (
        <Empty title="No jobs match">
          <p className="muted">
            Jobs appear when issues move on your board, pull requests change, or you trigger one from a
            project. Board sweeps and worktree cleanup show on each project.
          </p>
        </Empty>
      ) : jobRows?.length ? (
        <JobTable jobs={jobRows} grouped={unfiltered} projects={projects.data} originatingJobsHref={originatingJobsHref} />
      ) : null}
      </div>
    </CollectionPage>
  )
}
