import { type ReactNode } from 'react'

import { ActionButton } from '../components/ActionButton'
import { NAV_ICONS } from '../components/NavIcons'
import { endpoints } from '../api/endpoints'
import type { ControlAction, ControlMode, DiskUsage, LoadSample, Runner, RunnerControl, RunnerEnrollment, RuntimeAuth } from '../api/types'
import { Sparkline } from '../components/Sparkline'
import { ResourceState } from '../components/ResourceState'
import { RunnerMobileToolchain } from '../components/RunnerMobileToolchain'
import {
  Badge,
  ConfirmButton,
  FormError,
  Time,
} from '../components/ui'
import { gb, percent } from '../lib/format'
import { projectRepos } from '../lib/projectRepos'
import { useAction } from '../lib/useAction'
import { Link } from '../components/Link'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import '../styles/runners.css'

const AUTH_LABELS: Record<RuntimeAuth['state'], string> = {
  ok: 'login ok',
  failed: 'login failed',
  inconclusive: 'check inconclusive',
}

// Direct-host sign-in commands, per runtime CLI.
const HOST_LOGIN: Record<string, ReactNode> = {
  claude: <><code>claude</code> then <code>/login</code></>,
  codex: <code>codex login</code>,
  gemini: <code>gemini</code>,
}

/** What the operator runs to restore a failed login; never a credential. */
function remedy(runtime: string, execution: Runner['execution']): ReactNode {
  if (execution === 'container') return <>Run <code>autop agent auth {runtime}</code> on the runner.</>
  if (execution === 'direct-host' && Object.hasOwn(HOST_LOGIN, runtime)) return <>Sign in with {HOST_LOGIN[runtime]} on the runner host.</>
  return <>Sign in again on the runner.</>
}

const INFO_EDGE = new Set(['pending', 'upgrading', 'restarting'])
const PENDING = new Set(['requested', 'waiting', 'running'])
const MANUAL_UPDATE = 'autop runner setup --upgrade'

/** The Build row's suffix (FR-046); nothing without a published version. */
function updateText(runner: Runner) {
  if (!runner.latest_version) return null
  return runner.update_available ? ` · update available: ${runner.latest_version}` : ' · up to date'
}

/** A container runner with the host helper at protocol 20 or later. */
const capable = (r: Runner) => r.execution === 'container' && r.helper && (r.protocol ?? 0) >= 20
const pending = (r: Runner) => !!r.control && PENDING.has(r.control.state)

/** FR-047: the console can ask this runner to update or restart now. */
function canControl(r: Runner) {
  return capable(r) && (r.status === 'online' || r.status === 'offline') && !pending(r)
}

/** The in-progress line for a pending record (FR-049). */
function intentText(c: RunnerControl): ReactNode {
  const up = c.action === 'upgrade'
  const to = up && c.target ? ` to ${c.target}` : ''
  if (c.state === 'running') return <>{up ? `Updating${to}` : 'Restarting'} (started <Time iso={c.updated_at} />)</>
  if (c.state === 'waiting') return `Waiting for the host helper to ${up ? `update${to}` : 'restart'}`
  if (c.mode === 'force') return `Stopping now to ${up ? `update${to}` : 'restart'}`
  return `Finishing current jobs before ${up ? `updating${to}` : 'restarting'}`
}

/** A terminal record's outcome; the reason is plane text, kept a text node.
 * A failure names the requested target: its to_version may be a rollback. */
function outcomeText(c: RunnerControl): ReactNode {
  const up = c.action === 'upgrade'
  const version = c.state === 'failed' ? c.target : (c.to_version ?? c.target)
  const to = up && version ? ` to ${version}` : ''
  if (c.state === 'failed') return `${up ? `Update${to}` : 'Restart'} failed${c.reason ? `: ${c.reason}` : ''}`
  if (c.state !== 'succeeded') return <>{up ? 'Update' : 'Restart'} {c.state} <Time iso={c.updated_at} /></>
  return <>{up ? `Updated${to}` : 'Restarted'} <Time iso={c.updated_at} /></>
}

const LOW_DISK_BYTES = 10 * 1024 ** 3

/** Under 10 GiB or 10 % free (FR-052); a disk without a size is unknown. */
function lowDisk(usage: DiskUsage | undefined): usage is DiskUsage {
  return !!usage && usage.total > 0 && (usage.free < LOW_DISK_BYTES || usage.free < usage.total * 0.1)
}

/** The CPU/RAM sample and the two disks by the S12.1 precedence: the host's
 * sample, its home disk and the container's own engine disk first. */
function loadOf(runner: Runner) {
  const host = runner.load?.host ?? null
  const own = runner.load?.runner ?? null
  return {
    sample: host ?? own,
    hostDisk: host?.disk.home ?? own?.disk.state,
    engineDisk: own?.disk.engine ?? host?.disk.engine,
    hygiene: host?.hygiene ?? null,
  }
}

function lowDisks(runner: Runner) {
  const { hostDisk, engineDisk, hygiene } = loadOf(runner)
  const low = (name: string, usage: DiskUsage | undefined) => (lowDisk(usage) ? [{ name, usage }] : [])
  return { hygiene, lows: [...low('Host', hostDisk), ...low('Engine', engineDisk)] }
}

const cpuRatio = (s: LoadSample) => s.cpu.load1 / Math.max(s.cpu.cores, 1)
const memRatio = (s: LoadSample) => (s.mem && s.mem.total > 0 ? [1 - s.mem.available / s.mem.total] : [])

/** CPU and RAM over the last hour, each from the host's samples when they
 * carry enough of that metric, else the runner's; refreshed every 30 s while
 * the tab is visible, and stopped when the card unmounts. */
function LoadTrend({ runnerId }: { runnerId: string }) {
  const { workspaceId } = useWorkspace()
  const series = useResource(() => endpoints.runnerLoad(workspaceId, runnerId), [workspaceId, runnerId], 30000)
  const samples = series.data?.samples ?? []
  const trend = (ratios: (s: LoadSample) => number[]) => {
    const host = samples.filter((s) => s.source === 'host').flatMap(ratios)
    return host.length >= 2 ? host : samples.filter((s) => s.source === 'runner').flatMap(ratios)
  }
  const trends: [string, number[]][] = [
    ['CPU', trend((s) => [cpuRatio(s)])],
    ['RAM', trend(memRatio)],
  ]
  return (
    <ul className="plain runner__sparks">
      {trends.map(([metric, ratios]) =>
        ratios.length < 2 ? null : (
          <li key={metric}>
            <span className="muted small" aria-hidden="true">
              {metric}
            </span>
            <Sparkline
              className="runner__spark"
              points={ratios}
              max={1}
              label={`${metric} over the last hour, latest ${percent(ratios[ratios.length - 1])} %`}
            />
          </li>
        ),
      )}
    </ul>
  )
}

function LoadRow({ runner, canManage }: { runner: Runner; canManage: boolean }) {
  const { sample, hostDisk, engineDisk } = loadOf(runner)
  const disk = (name: string, usage: DiskUsage | undefined) =>
    usage && (
      <li>
        {name} disk {gb(usage.free)} GB free of {gb(usage.total)} GB
      </li>
    )
  return (
    <>
      <dt>Load</dt>
      <dd>
        {sample ? (
          <>
            <ul className="plain runner__load">
              <li>CPU {percent(cpuRatio(sample))} %</li>
              {sample.mem && (
                <li>
                  RAM {gb(sample.mem.total - sample.mem.available)} / {gb(sample.mem.total)} GB
                </li>
              )}
              {disk('Host', hostDisk)}
              {disk('Engine', engineDisk)}
              <li>Jobs {runner.active_jobs ?? 0}</li>
              <li>
                <Time iso={sample.at} />
              </li>
            </ul>
            {canManage && <LoadTrend runnerId={runner.id} />}
          </>
        ) : (
          <span className="muted">no load data yet</span>
        )}
      </dd>
    </>
  )
}

export function RunnerDetails({
  runner,
  canManage,
  onChange,
  onEnrollment,
}: {
  runner: Runner
  canManage: boolean
  onChange: () => void
  onEnrollment: (e: RunnerEnrollment) => void
}) {
  const { workspaceId } = useWorkspace()
  const action = useAction()
  const attached = runner.attached != null
  const projectData = useResource(async () => {
    const projects = await endpoints.projects(workspaceId)
    return { projects, repos: await projectRepos(workspaceId, projects) }
  }, [workspaceId])
  const revoked = runner.status === 'revoked'
  const caps = runner.capabilities
  const auth = caps.runtime_auth ?? {}
  const failed = Object.keys(auth).filter((rt) => auth[rt].state === 'failed')
  // The policy's runtimes when set, else those reported; a failed login is
  // always listed, so a login escalation's runtime is never hidden here.
  const listed = runner.policy.runtimes?.length ? runner.policy.runtimes : [...caps.runtimes, ...Object.keys(auth)]
  const runtimes = [...new Set([...listed, ...failed])]
  const readyRepos = new Set(caps.repos)
  const configuredData = projectData.data
  const configuredProjects = configuredData?.projects.flatMap((project) => {
    const ids = new Set([...project.repo_ids, project.control_repo_id])
    const readyCount = configuredData.repos
      .filter((repo) => ids.has(repo.id) && readyRepos.has(repo.full_name)).length
    return readyCount ? [{ project, readyCount, repoCount: ids.size }] : []
  })
  const authFailed = failed.length > 0
  const { lows, hygiene } = lowDisks(runner)
  const warned = !attached && (runner.drain_requested || authFailed || lows.length > 0 || runner.control?.state === 'failed')
  // Anything but an online runner that is claiming jobs is unavailable or in
  // transition; it gets the heavier edge so it stands out while scanning. A
  // pending runner's or a pending update's or restart's edge takes the info
  // tone, unless a drain request, a failed runtime login, a low disk or a
  // failed update or restart (all warnings) is also outstanding.
  const control = attached ? null : runner.control
  const busy = !attached && pending(runner)
  const attention = runner.status !== 'online' || warned || busy
  const edge = (INFO_EDGE.has(runner.status) || busy) && !warned ? 'info' : 'warn'
  const controllable = canControl(runner)
  const update = runner.update_available && runner.latest_version
  const ask = (act: ControlAction, mode: ControlMode) => () =>
    action.run(async () => {
      await endpoints.control(workspaceId, runner.id, { action: act, mode })
      onChange()
    })
  const clear = (label: string) => (
    <ActionButton
      size="small"
      className="btn--ghost"
      aria-label={`${label} ${runner.control?.action === 'upgrade' ? 'update' : 'restart'} of ${runner.name}`}
      disabled={action.busy}
      onClick={() =>
        // Reload either way: a refusal means the record moved on.
        void action.run(() => endpoints.dismissControl(workspaceId, runner.id).finally(onChange))
      }
    >
      {label}
    </ActionButton>
  )
  return (
    <li className={attention ? `card runner--edge-${edge}` : 'card'}>
      <div className="entity-caption"><span className="entity-icon"><NAV_ICONS.runners /></span><span>{runner.os ?? 'Runner'}{runner.arch ? ` / ${runner.arch}` : ''}</span></div>
      <div className="card__head runner__head">
        <h2 className="card__title">Health and policy</h2>
        <Badge value={runner.status} />
        {runner.attached && (
          <span className="runner__attached">
            <Badge value="attached" label={`attached · owned by ${runner.attached.owner_login}`} />
          </span>
        )}
      </div>
      {!attached && runner.drain_requested && (
        <p className="runner__intent">Drain requested: claiming no new jobs.</p>
      )}
      {control && busy && (
        <p className="runner__intent runner__intent--info">
          {intentText(control)}
          {canManage && !revoked && control.state !== 'running' && <> {clear('Cancel')}</>}
        </p>
      )}
      {control && !busy && (
        <p className={control.state === 'failed' ? 'runner__intent runner__intent--warn' : 'runner__outcome'}>
          {outcomeText(control)} {canManage && !revoked && clear('Dismiss')}
        </p>
      )}
      {!attached && canManage && update && !capable(runner) && !busy && (
        <p className="runner__manual">
          Update on the machine: <code>{MANUAL_UPDATE}</code>
          {runner.execution === 'container' && !runner.helper && (
            <>; re-run <code>autop runner setup</code> to install the update helper</>
          )}
        </p>
      )}
      {!attached && lows.map(({ name, usage }) => (
        <p key={name} className="runner__lowdisk">
          {name} disk low: {gb(usage.free)} GB free.
          {/* Autop's last cleanup, when the host reports one (FR-052). */}
          {hygiene && (
            <>
              {' '}Autop cleaned {gb(hygiene.freed)} GB <Time iso={hygiene.at} />; the rest belongs to other images,
              containers or volumes on this machine.
            </>
          )}
        </p>
      ))}
      {!attached && runner.enrollment_pending && !revoked && (
        <p className="muted small">An enrollment token is outstanding for this runner.</p>
      )}
      <section aria-labelledby="runner-facts-title">
        <h3 id="runner-facts-title" className="visually-hidden">Reported capabilities and configured policy</h3>
        <dl className="facts facts--compact runner__facts">
        <dt>Reported runtimes</dt>
        <dd>
          {attached ? (
            caps.runtimes.length ? caps.runtimes.join(', ') : <span className="muted">none reported</span>
          ) : runtimes.length ? (
            <ul className="plain runner__runtimes">
              {runtimes.map((rt) => {
                const state = Object.hasOwn(auth, rt) ? auth[rt] : undefined
                return (
                  <li key={rt} className="runner__runtime">
                    <span>{rt}</span>
                    <Badge
                      value={state?.state ?? 'unreported'}
                      label={state ? AUTH_LABELS[state.state] : 'login state not reported'}
                    />
                    {state?.checked_at && <Time iso={state.checked_at} />}
                    {/* A non-ok state's line (FR-019); a failure's remedy (FR-020). */}
                    {state && state.state !== 'ok' && (state.detail || (state.state === 'failed' && canManage)) && (
                      <p className="runner__remedy">
                        {state.detail && <span className="cell-wrap">{state.detail} </span>}
                        {state.state === 'failed' && canManage && remedy(rt, runner.execution)}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <span className="muted">none reported</span>
          )}
        </dd>
        <dt>Configured projects</dt>
        <dd>
          <ResourceState
            sourceName="Configured projects"
            dataPresent={!!configuredProjects}
            loading={projectData.loading}
            error={projectData.error}
            allowStale
            onRetry={projectData.reload}
          >
            {configuredProjects?.length ? (
              <ul className="plain">
                {configuredProjects.map(({ project, readyCount, repoCount }) => (
                  <li key={project.id}>
                    <Link to={`/projects/${project.id}`}>{project.name}</Link>
                    {readyCount < repoCount && (
                      <span className="muted"> — {readyCount} of {repoCount} repositories ready</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="muted">none ready</span>
            )}
          </ResourceState>
        </dd>
        <dt>Reported concurrency</dt>
        <dd>{caps.max_concurrent_jobs ?? <span className="muted">not reported</span>}</dd>
        <dt>Policy concurrency</dt>
        <dd>{runner.max_concurrent_jobs}</dd>
        <dt>Runtime policy</dt>
        <dd>{runner.policy.runtimes?.length ? runner.policy.runtimes.join(', ') : 'any runtime'}</dd>
        <dt>Repository policy</dt>
        <dd>
          {runner.policy.repo_ids == null
            ? 'any project repository'
            : runner.policy.repo_ids.length
              ? `${runner.policy.repo_ids.length} repositories`
              : 'no project repositories'}
        </dd>
        <dt>Build</dt>
        <dd>
          {runner.build_tag ?? '—'}
          {updateText(runner)}
        </dd>
        <dt>Protocol</dt>
        <dd>{runner.protocol ?? '—'}</dd>
        <dt>Platform</dt>
        <dd>{runner.os ? `${runner.os}/${runner.arch ?? '?'}` : '—'}</dd>
        {!attached && <LoadRow runner={runner} canManage={canManage} />}
        <dt>Last seen</dt>
        <dd>
          <Time iso={runner.last_seen_at} />
        </dd>
        </dl>
      </section>
      {'tools' in caps && <RunnerMobileToolchain capabilities={caps} />}
      {canManage && !revoked && !attached && (
        <section className="card__actions" aria-labelledby="runner-actions-title">
          <h3 id="runner-actions-title" className="visually-hidden">Runner controls</h3>
          <Link className="btn btn--small" to={`/runners/${runner.id}/edit`}>
            Edit
          </Link>
          <ActionButton
            size="small"
            disabled={action.busy || busy}
            onClick={() =>
              void action.run(async () => {
                await endpoints.drain(workspaceId, runner.id, !runner.drain_requested)
                onChange()
              })
            }
          >
            {runner.drain_requested ? 'Resume claiming' : 'Drain'}
          </ActionButton>
          <ConfirmButton
            label="Re-enroll"
            confirmLabel="Issue a new token"
            description={`Replace the enrollment token for ${runner.name}.`}
            pendingLabel="Issuing new token…"
            disabled={action.busy}
            onConfirm={async () => {
              const enrollment = await action.run(() => endpoints.reenroll(workspaceId, runner.id))
              if (enrollment) onEnrollment(enrollment)
            }}
          />
          <ConfirmButton
            label="Revoke"
            confirmLabel={`Revoke ${runner.name}`}
            description={`Permanently revoke ${runner.name} from this workspace.`}
            pendingLabel={`Revoking ${runner.name}…`}
            danger
            disabled={action.busy}
            onConfirm={async () => {
              await action.run(async () => {
                await endpoints.revoke(workspaceId, runner.id)
                onChange()
              })
            }}
          />
          {controllable && (
            <ConfirmButton
              label="Restart"
              confirmLabel={`Drain and restart ${runner.name}`}
              description={`Finish current jobs, then restart ${runner.name}.`}
              pendingLabel={`Requesting restart for ${runner.name}…`}
              disabled={action.busy}
              onConfirm={ask('restart', 'safe')}
            />
          )}
          {controllable && update && (
            <ConfirmButton
              label={`Update to ${runner.latest_version}`}
              confirmLabel={`Drain, update and restart ${runner.name}`}
              description={`Finish current jobs, then update ${runner.name} to ${runner.latest_version}.`}
              pendingLabel={`Requesting update for ${runner.name}…`}
              disabled={action.busy}
              onConfirm={ask('upgrade', 'safe')}
            />
          )}
          {controllable && (
            <details className="runner__emergency">
              <summary>Emergency</summary>
              <div className="runner__emergency-actions">
                <ConfirmButton
                  label="Force restart"
                  confirmLabel={`Restart ${runner.name} now — running jobs are lost`}
                  description={`Stop current jobs and restart ${runner.name} immediately.`}
                  pendingLabel={`Requesting forced restart for ${runner.name}…`}
                  danger
                  disabled={action.busy}
                  onConfirm={ask('restart', 'force')}
                />
                {update && (
                  <ConfirmButton
                    label="Force update"
                    confirmLabel={`Stop ${runner.name} now and update — running jobs are lost`}
                    description={`Stop current jobs and update ${runner.name} immediately.`}
                    pendingLabel={`Requesting forced update for ${runner.name}…`}
                    danger
                    disabled={action.busy}
                    onConfirm={ask('upgrade', 'force')}
                  />
                )}
              </div>
            </details>
          )}
        </section>
      )}
      {canManage && !attached && <FormError error={action.error} />}
    </li>
  )
}
