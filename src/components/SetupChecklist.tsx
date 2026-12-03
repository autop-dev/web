import type { ReactNode } from 'react'

import type { SetupFacts } from '../api/types'
import { APP_KEYS, APP_LABELS, APP_SLUGS, GITHUB_WEB } from '../config'
import { installationSettingsUrl, orgBoardUrl, repoUrl } from '../lib/format'
import { Link } from './Link'
import { ErrorPanel, GitHubLink, Loading } from './ui'

type RowState = 'done' | 'missing' | 'unchecked' | 'error'
type Row = { key: string; label: string; detail?: string; state: RowState; action?: ReactNode }
const CONTROL_FILES = ['AGENTS.md', 'CLAUDE.md', 'specs/README.md', '.specify/memory/constitution.md', '.specify/scripts/bash/create-new-feature.sh']

function Mark({ state }: { state: RowState }) {
  return <span className={`setup-checklist__mark setup-checklist__mark--${state}`} aria-label={state}>{state === 'done' ? '✓' : state === 'missing' ? '✗' : '–'}</span>
}

export function SetupChecklist({ facts, error, onRetry }: { facts?: SetupFacts; error?: unknown; onRetry: () => void }) {
  if (error && !facts) return <ErrorPanel error={error} onRetry={onRetry} />
  if (!facts) return <Loading label="Checking project setup…" />
  const settings = `/projects/${encodeURIComponent(facts.project.id)}/settings`
  const advanced = `/projects/${encodeURIComponent(facts.project.id)}/advanced`
  const board = orgBoardUrl(facts.org.login, facts.board.number)
  const rows: Row[] = [{ key: 'signin', label: 'Sign-in and workspace', detail: facts.org.owner ? 'Organisation owner verified' : 'Workspace member', state: 'done', action: <Link to="/orgs">Organisations</Link> }]

  for (const app of APP_KEYS) {
    const installation = facts.installations[app]
    const covered = facts.control_repo.coverage[app] && facts.repos.every((repo) => repo.coverage[app])
    const href = installation
      ? installationSettingsUrl(facts.org.login, installation.installation_id)
      : `${GITHUB_WEB}/apps/${APP_SLUGS[app]}/installations/new/permissions?target_id=${facts.org.id}`
    rows.push({ key: `app-${app}`, label: APP_LABELS[app], detail: installation ? `${installation.repository_selection} repositories${covered ? '' : ' · coverage missing'}` : undefined, state: installation?.status === 'active' && covered ? 'done' : 'missing', action: <GitHubLink href={href}>{installation ? 'Settings' : 'Install'}</GitHubLink> })
  }
  for (const name of ['Status', 'Priority'] as const) {
    const field = facts.board.fields?.[name]
    const state = facts.board.error || !field ? 'error' : field.present && field.missing.length === 0 ? 'done' : 'missing'
    rows.push({ key: `board-${name}`, label: `Board ${name}`, detail: field?.missing.length ? `Missing ${field.missing.join(', ')}` : facts.board.error, state, action: <><GitHubLink href={board}>Board</GitHubLink>{' · '}<Link to={`${settings}#board`}>Settings</Link></> })
  }
  for (const path of CONTROL_FILES) {
    rows.push({ key: `control-${path}`, label: `Control repository: ${path}`, detail: facts.control_repo.error ?? undefined, state: facts.control_repo.error || !facts.control_repo.files ? 'error' : facts.control_repo.files[path] ? 'done' : 'missing', action: <GitHubLink href={repoUrl(facts.control_repo.full_name)}>Repository</GitHubLink> })
  }
  for (const repo of facts.repos) {
    const unknown = repo.error || repo.labels?.unchecked || !repo.labels
    const missing = repo.labels?.missing
    rows.push({ key: `labels-${repo.id}`, label: `${repo.full_name}: labels`, detail: missing?.length ? `Missing ${missing.join(', ')}` : repo.error ?? undefined, state: unknown ? repo.error === 'unchecked' || repo.labels?.unchecked ? 'unchecked' : 'error' : missing?.length ? 'missing' : 'done', action: <GitHubLink href={repoUrl(repo.full_name)}>Repository</GitHubLink> })
  }
  for (const repo of facts.repos) {
    rows.push({ key: `agents-${repo.id}`, label: `${repo.full_name}: AGENTS.md`, detail: repo.error ?? undefined, state: !repo.files ? repo.error === 'unchecked' ? 'unchecked' : 'error' : repo.files['AGENTS.md'] ? 'done' : 'missing', action: <GitHubLink href={repoUrl(repo.full_name)}>Repository</GitHubLink> })
  }
  rows.push({ key: 'project', label: `Project: ${facts.project.name}`, detail: facts.project.paused_reason ?? undefined, state: facts.project.status === 'active' ? 'done' : 'missing', action: <Link to={settings}>Settings</Link> })
  for (const [flow, route] of Object.entries(facts.routes)) rows.push({ key: `route-${flow}`, label: `Route: ${flow.replace(/_/g, ' ')}`, detail: route.ok ? `${route.provider} · ${route.model}` : route.reason ?? undefined, state: route.ok ? 'done' : 'missing', action: <Link to={advanced}>Advanced</Link> })
  if (facts.runners.length === 0) rows.push({ key: 'runner-none', label: 'Runner with a usable coding CLI', state: 'missing', action: <Link to="/runners">Runners</Link> })
  for (const runner of facts.runners) {
    const usable = runner.status === 'online' && runner.serves_project && Object.values(runner.login).includes('ok')
    rows.push({ key: `runner-${runner.id}`, label: `Runner: ${runner.name}`, detail: runner.status, state: usable ? 'done' : 'missing', action: <Link to="/runners">Runners</Link> })
  }
  for (const repo of facts.repos) {
    const control = repoUrl(facts.control_repo.full_name)
    const name = repo.full_name.split('/').at(-1) ?? ''
    const profile = control && repo.profile ? `${control}/blob/${encodeURIComponent(facts.control_repo.default_branch)}/profile/${encodeURIComponent(name)}.md` : control
    rows.push({ key: `profile-${repo.id}`, label: `${repo.full_name}: project profile`, detail: repo.profile ? 'autop-onboard-project complete' : repo.error ?? 'Run autop-onboard-project', state: repo.error ? repo.error === 'unchecked' ? 'unchecked' : 'error' : repo.profile ? 'done' : 'missing', action: <GitHubLink href={profile}>Profile</GitHubLink> })
  }
  rows.push({ key: 'smoke', label: 'Setup conversation smoke test', detail: 'Run the setup smoke test', state: 'missing', action: <Link to={`/projects/${encodeURIComponent(facts.project.id)}/authoring`}>Conversations</Link> })

  return <section className="panel setup-checklist" aria-labelledby="setup-checklist"><h2 id="setup-checklist">Setup checklist</h2>{!!error && <ErrorPanel error={error} onRetry={onRetry} />}<ul>{rows.map((row) => <li key={row.key} className={row.state === 'unchecked' || row.state === 'error' ? 'muted' : undefined}><Mark state={row.state} /><span><strong>{row.label}</strong>{row.detail && <small>{row.detail}</small>}</span><span className="setup-checklist__action">{row.action}</span></li>)}</ul></section>
}
