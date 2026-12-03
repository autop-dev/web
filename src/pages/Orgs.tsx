import { endpoints } from '../api/endpoints'
import { useState } from 'react'
import type { Org, OrgCandidate, Repo } from '../api/types'
import { ApiError } from '../api/client'
import { ActionButton } from '../components/ActionButton'
import { CollectionPage } from '../components/CollectionPage'
import { ItemPage } from '../components/ItemPage'
import { Link } from '../components/Link'
import { ResourceState } from '../components/ResourceState'
import {
  Badge,
  ConfirmButton,
  FormError,
  GitHubLink,
  Time,
} from '../components/ui'
import { useAction } from '../lib/useAction'
import { APP_KEYS, APP_LABELS, APP_SLUGS, GITHUB_WEB, signInUrl, type AppKey } from '../config'
import { installationSettingsUrl, repoUrl } from '../lib/format'
import { orgReady, selectionLabel, stepState, uncoveredApps } from '../lib/orgs'
import { navigate, useLocation } from '../lib/router'
import { useWorkspace } from '../lib/session'
import { useResource } from '../lib/useResource'
import { OrgGuideLink, SelectionGuidance } from './OrgGuide'
import '../styles/org-list.css'

export function PersonalAccountNote() {
  return (
    <aside className="callout" aria-label="Personal accounts">
      <details>
        <summary>Why is my personal account not listed?</summary>
        <p>
          Autop works only with GitHub organisations you own. Its board is an organisation
          Projects board, which GitHub Apps cannot reach on a personal account, so an installation
          on a personal account is recorded as rejected and never used. Create a free organisation
          on GitHub, move or create your repositories there, and install the three Apps on it.
        </p>
        <p>
          <OrgGuideLink />
        </p>
      </details>
    </aside>
  )
}

export function MissingOrgHelp() {
  return (
    <section className="panel panel--notice" aria-label="Missing an organisation">
      <h2>Missing an organisation?</h2>
      <p>
        GitHub only shows Autop organisations where its ATC App is installed. If you own an
        organisation that is missing here, choose it on GitHub and install Autop ATC first.
      </p>
      <p>
        <GitHubLink href={`${GITHUB_WEB}/apps/${APP_SLUGS.atc}/installations/new`}>
          Choose an organisation and install Autop ATC
        </GitHubLink>
        {' '}Then <a href={signInUrl('/orgs?refreshed=1')}>refresh organisations</a> here. Once it
        appears, finish installing Coder and Reviewer and add it to Autop.
      </p>
      <p className="muted">No organisation yet? <OrgGuideLink />.</p>
      <p><GitHubLink href={`${GITHUB_WEB}/organizations/plan`}>Create a GitHub organisation</GitHubLink></p>
    </section>
  )
}

function SelectedOrgSetup({
  workspaceId, candidate, onChange,
}: { workspaceId: string; candidate: OrgCandidate; onChange: () => void }) {
  const installations = useResource(
    () => endpoints.candidateInstallations(workspaceId, candidate.id),
    [workspaceId, candidate.id],
    15000,
  )
  const action = useAction()
  const ready = installations.data && APP_KEYS.every((app) => installations.data?.[app]?.status === 'active')
  return (
    <div className="org-setup" aria-label={`Set up ${candidate.login}`}>
      <h3>{candidate.login}</h3>
      <ol className="steps">
        <li>
          <strong>Install the Autop Apps</strong>
          <p className="muted">Authorize each App on {candidate.login}, then choose the repositories Autop may work on.</p>
          <ResourceState
            sourceName="App installations"
            dataPresent={installations.data !== undefined}
            loading={installations.loading}
            error={installations.error}
            onRetry={installations.reload}
          >
              <ul className="steps" aria-label={`App installations for ${candidate.login}`}>
                {APP_KEYS.map((app) => {
                  const inst = installations.data?.[app]
                  return <li key={app}>
                    <strong>{APP_LABELS[app]}</strong>{' '}
                    <Badge value={inst?.status ?? 'missing'} label={inst ? undefined : 'not installed'} />{' '}
                    {inst?.status === 'active' ? <span className="muted">Installed</span> : (
                      <GitHubLink href={inst ? installationSettingsUrl(candidate.login, inst.installation_id) :
                        `${GITHUB_WEB}/apps/${APP_SLUGS[app]}/installations/new/permissions?target_id=${candidate.id}`}>
                        {inst ? `Configure ${APP_LABELS[app]}` : `Install ${APP_LABELS[app]}`}
                      </GitHubLink>
                    )}
                  </li>
                })}
              </ul>
          </ResourceState>
          <ActionButton size="small" onClick={installations.reload}>Check app status</ActionButton>
        </li>
        <li>
          <strong>Add to Autop</strong>
          <p className="muted">Available when all three Apps are active. Autop checks your owner role again before linking.</p>
          <ActionButton variant="primary" disabled={!ready}
            pending={action.busy} pendingLabel={`Adding ${candidate.login}…`}
            onClick={() => void action.run(async () => {
              await endpoints.linkOrg(workspaceId, candidate.id)
              onChange()
            })}>
            Add {candidate.login} to Autop
          </ActionButton>
          <FormError error={action.error} />
        </li>
      </ol>
    </div>
  )
}

function OrgChooser({ workspaceId, candidates, onChange }: {
  workspaceId: string; candidates: OrgCandidate[]; onChange: () => void
}) {
  const available = candidates.filter((candidate) => !candidate.linked)
  const [selected, setSelected] = useState<number | null>(null)
  if (available.length === 0) return null
  const chosen = available.find((candidate) => candidate.id === selected)
  return (
    <section className="panel" aria-label="Connect an organisation">
      <h2>Connect an organisation</h2>
      <p className="muted">Choose an organisation GitHub has made available to Autop.</p>
      <div className="org-choice-list" role="group" aria-label="Available organisations">
        {available.map((candidate) => (
          <ActionButton size="small" key={candidate.id}
            aria-pressed={selected === candidate.id} onClick={() => setSelected(candidate.id)}>
            {candidate.login}
          </ActionButton>
        ))}
      </div>
      {chosen && <SelectedOrgSetup key={chosen.id} workspaceId={workspaceId} candidate={chosen}
        onChange={() => { setSelected(null); onChange() }} />}
    </section>
  )
}

/** The three installations as ordered steps; their state comes from the
 * API, so a customer who returns later simply sees where they stopped. */
function ConnectSteps({ org, canManage }: { org: Org; canManage: boolean }) {
  return (
    <ol className="steps" aria-label={`Connect ${org.login}`}>
      {APP_KEYS.map((app) => {
        const inst = org.installations[app]
        const state = stepState(org, app)
        return (
          <li key={app}>
            <strong>{APP_LABELS[app]}</strong>{' '}
            <Badge value={inst?.status ?? 'missing'} label={state === 'todo' ? 'not installed' : undefined} />{' '}
            <span className="step__meta">
              {selectionLabel(state === 'todo' ? null : inst)}
              {inst?.status_reason && ` · ${inst.status_reason}`}
            </span>{' '}
            {canManage && <span className="step__action">
              {state === 'todo' || !inst ? (
                <GitHubLink href={org.install_urls[app]}>Install {APP_LABELS[app]}</GitHubLink>
              ) : (
                <GitHubLink href={installationSettingsUrl(org.login, inst.installation_id)}>
                  Configure {APP_LABELS[app]}
                </GitHubLink>
              )}
            </span>}
          </li>
        )
      })}
    </ol>
  )
}

function CoverageCell({ org, repo, app, canManage }: { org: Org; repo: Repo; app: AppKey; canManage: boolean }) {
  if (repo.coverage[app]) {
    return <span className="tick" aria-label="covered">✓</span>
  }
  const inst = org.installations[app]
  const settings =
    inst && stepState(org, app) !== 'todo' ? installationSettingsUrl(org.login, inst.installation_id) : null
  if (!settings || !canManage) {
    return <span className="cross" aria-label="not covered">✗</span>
  }
  return (
    <span className="cross">
      <GitHubLink href={settings} aria-label={`add ${repo.full_name} to ${APP_LABELS[app]}`}>
        ✗
      </GitHubLink>
    </span>
  )
}

function CoverageGrid({ org, repos, canManage }: { org: Org; repos: Repo[]; canManage: boolean }) {
  if (repos.length === 0) {
    return <p className="muted">No repositories are shared with Autop on this organisation yet.</p>
  }
  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="visually-hidden">Repository coverage by App</caption>
        <thead>
          <tr>
            <th scope="col">Repository</th>
            {APP_KEYS.map((app) => (
              <th key={app} scope="col" className="cell-center">
                {APP_LABELS[app].replace('Autop ', '')}
              </th>
            ))}
            <th scope="col" className="hide-narrow">
              Ready
            </th>
          </tr>
        </thead>
        <tbody>
          {repos.map((repo) => (
            <tr key={repo.id}>
              <th scope="row">
                <GitHubLink href={repoUrl(repo.full_name)}>{repo.full_name}</GitHubLink>
                {repo.archived && <span className="muted"> (archived)</span>}
              </th>
              {APP_KEYS.map((app) => (
                <td key={app} className="cell-center">
                  <CoverageCell org={org} repo={repo} app={app} canManage={canManage} />
                </td>
              ))}
              <td className="hide-narrow">
                {repo.covered ? (
                  <Badge value="covered" />
                ) : (
                  <span className="muted">
                    {canManage ? 'add it to' : 'not covered by'}{' '}
                    {uncoveredApps(repo).map((app) => APP_LABELS[app]).join(', ') || 'every App'}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function OrgCard({ org, onVerify, onUnlink }: {
  org: Org
  onVerify: () => void
  onUnlink: () => void
}) {
  const { workspaceId, canManage } = useWorkspace()
  const repos = useResource(() => endpoints.orgRepos(workspaceId, org.id), [workspaceId, org.id])
  const action = useAction()
  const ready = orgReady(org)
  return (
    <section className="panel org-detail" aria-label={org.login}>
      <header className="panel__header">
        <div>
          <h2>
            <GitHubLink href={`${GITHUB_WEB}/${org.login}`}>{org.login}</GitHubLink>
          </h2>
          <p className="muted">
            {canManage
              ? org.role === 'admin'
                ? 'You are an owner'
                : 'You are not an owner'
              : org.role === 'admin'
                ? 'The workspace owner is verified as an organisation owner'
                : 'The workspace owner is not verified as an organisation owner'}{' '}
            · verified{' '}
            <Time iso={org.verified_at} />
          </p>
        </div>
        <div className="panel__actions">
          {ready ? <Badge value="active" label="ready" /> : <Badge value="suspended" label="setup needed" />}
          {canManage && <>
          <ActionButton
            size="small"
            pending={action.busy}
            pendingLabel="Verifying…"
            onClick={() =>
              void action.run(async () => {
                await endpoints.verifyOrg(workspaceId, org.id)
                onVerify()
                repos.reload()
              })
            }
          >
            Verify ownership
          </ActionButton>
          <ConfirmButton
            label="Unlink"
            confirmLabel={`Unlink ${org.login}`}
            description={
              `Remove ${org.login} from this workspace. Its projects must be deleted first.`
            }
            pendingLabel={
              `Unlinking ${org.login}…`
            }
            danger
            disabled={action.busy}
            onConfirm={async () => {
              await action.run(async () => {
                await endpoints.unlinkOrg(workspaceId, org.id)
                onUnlink()
              })
            }}
          />
          </>}
        </div>
      </header>
      <FormError error={action.error} />
      {org.role !== 'admin' && (
        <p className="panel panel--notice" role="note">
          GitHub no longer lists {canManage ? 'you' : 'the workspace owner'} as an owner of {org.login}.
          Its projects are paused until an owner verifies again.
        </p>
      )}
      <details open={!canManage}>
        <summary>{canManage ? 'Connect the three Apps' : 'App connections'}</summary>
        {canManage && <SelectionGuidance />}
        <ConnectSteps org={org} canManage={canManage} />
      </details>
      <h3>Repository coverage</h3>
      <p className="muted">
        A repository can join a project only when all three Apps cover it.
      </p>
      <ResourceState
        sourceName="Repository coverage"
        dataPresent={repos.data !== undefined}
        loading={repos.loading}
        error={repos.error}
        allowStale
        onRetry={repos.reload}
      >
        <CoverageGrid org={org} repos={repos.data ?? []} canManage={canManage} />
      </ResourceState>
    </section>
  )
}

const orgBack = { to: '/orgs', label: 'Organisations' }

function UnavailableOrg() {
  return <ItemPage title="Organisation" back={orgBack} sourceName="Organisation"
    dataPresent={false} unavailable />
}

function ValidOrgDetail({ id }: { id: number }) {
  const { workspaceId } = useWorkspace()
  const org = useResource(() => endpoints.org(workspaceId, id), [workspaceId, id])
  const unavailable = org.error instanceof ApiError && org.error.kind === 'not_found'
  return (
    <ItemPage
      title={org.data?.login ?? 'Organisation'}
      back={orgBack}
      subtitle={org.data ? 'Ownership, App connections and repository coverage.' : undefined}
      sourceName="Organisation"
      dataPresent={org.data !== undefined}
      loading={org.loading}
      error={unavailable ? undefined : org.error}
      unavailable={unavailable}
      onRetry={unavailable ? undefined : org.reload}
    >
      {org.data && <OrgCard
        org={org.data}
        onVerify={org.reload}
        onUnlink={() => navigate('/orgs')}
      />}
    </ItemPage>
  )
}

export function OrgDetailPage({ id }: { id: string }) {
  if (!/^[1-9]\d*$/.test(id)) return <UnavailableOrg />
  const numericId = Number(id)
  return Number.isSafeInteger(numericId) ? <ValidOrgDetail id={numericId} /> : <UnavailableOrg />
}

export default function OrgsPage() {
  const { workspaceId, me, canManage } = useWorkspace()
  const { search } = useLocation()
  const orgs = useResource(() => endpoints.orgs(workspaceId), [workspaceId])
  const candidates = useResource(
    () => canManage ? endpoints.orgCandidates(workspaceId) : Promise.resolve([] as OrgCandidate[]),
    [workspaceId, canManage],
  )
  function refresh() {
    orgs.reload()
    candidates.reload()
  }
  return (
    <>
      <CollectionPage
        title="Organisations"
        subtitle={canManage ? 'Connect GitHub organisations through the three Autop Apps.' : 'GitHub organisations linked to this workspace.'}
        actions={canManage ? <>
          <a className="btn btn--primary" href={signInUrl('/orgs?refreshed=1')}>
            Link another organisation
          </a>
        </> : undefined}
        sourceName="Organisations"
        dataPresent={orgs.data !== undefined}
        loading={orgs.loading}
        error={orgs.error}
        allowStale
        empty={!canManage && orgs.data?.length === 0}
        emptyTitle="No organisations linked"
        emptyDescription={<p>This shared workspace has no linked organisations yet.</p>}
        onRetry={orgs.reload}
      >
        {orgs.data && (
          <ul className="org-list" aria-label="Linked organisations">
            {orgs.data.map((org) => (
              <li key={org.id} className="org-list__item">
                <Link className="org-list__link" to={`/orgs/${org.id}`}>
                  <span className="org-list__name">{org.login}</span>
                  <span className="org-list__status">
                    {orgReady(org)
                      ? <Badge value="active" label="ready" />
                      : <Badge value="suspended" label="setup needed" />}
                    <span className="org-list__role">
                      {canManage
                        ? org.role === 'admin' ? 'You are an owner' : 'You are not an owner'
                        : org.role === 'admin'
                          ? 'Workspace owner verified as an organisation owner'
                          : 'Workspace owner not verified as an organisation owner'}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CollectionPage>
      {canManage && <div className="org-source">
        <PersonalAccountNote />
        {search.has('refreshed') && candidates.data && (
          <div className="panel panel--notice" role="status">
            GitHub refresh completed for <code>{me.tenant.login}</code>.{' '}
            {candidates.data.length === 0 ? (
              <>No organisations are available to Autop ATC for this account yet. If you own one, use the installation link below.</>
            ) : (
              <>Found {candidates.data.length} organisation{candidates.data.length === 1 ? '' : 's'} available to Autop ATC.</>
            )}
          </div>
        )}
        <ResourceState
          sourceName="Available organisations"
          dataPresent={candidates.data !== undefined}
          loading={candidates.loading}
          error={candidates.error}
          onRetry={candidates.reload}
        >
          <OrgChooser workspaceId={workspaceId} candidates={candidates.data ?? []} onChange={refresh} />
          <MissingOrgHelp />
        </ResourceState>
      </div>}
    </>
  )
}
