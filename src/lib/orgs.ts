import type { Installation, Org, Repo } from '../api/types'
import { APP_KEYS, type AppKey } from '../config'

/** An organisation can host projects when the tenant owns it and all three
 * Apps are installed and active on it (decisions D-B, D18). */
export function orgReady(org: Org): boolean {
  return org.role === 'admin' && APP_KEYS.every((app) => org.installations[app]?.status === 'active')
}

export function missingApps(org: Org): string[] {
  return APP_KEYS.filter((app) => org.installations[app]?.status !== 'active')
}

export function selectionLabel(inst: Installation | null): string {
  if (!inst) return '—'
  return inst.repository_selection === 'all' ? 'all repositories' : 'selected repositories'
}

export function uncoveredApps(repo: Repo): AppKey[] {
  return APP_KEYS.filter((app) => !repo.coverage[app])
}

/** One connect step per App: done once its installation is active, todo
 * while it is not installed (or was uninstalled), attention when GitHub suspended it or Autop
 * rejected it. */
export function stepState(org: Org, app: AppKey): 'done' | 'todo' | 'attention' {
  const inst = org.installations[app]
  if (!inst || inst.status === 'deleted') return 'todo'
  return inst.status === 'active' ? 'done' : 'attention'
}
