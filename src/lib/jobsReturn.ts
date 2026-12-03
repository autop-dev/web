export const JOB_STATE_GROUPS: Record<string, { label: string; states: string[] }> = {
  '': { label: 'Any state', states: [] },
  active: { label: 'Queued or running', states: ['queued', 'leased', 'reconciling'] },
  attention: { label: 'Needs attention', states: ['needs_human', 'failed', 'exhausted'] },
  succeeded: { label: 'Succeeded', states: ['succeeded'] },
  ended: { label: 'Cancelled or skipped', states: ['cancelled', 'skipped'] },
}

export const JOB_KINDS = [
  'implement', 'pr_review', 'pre_review', 'review_arbitration', 'ci_fix', 'conflict_fix',
  'address_review', 'apply_suggestion', 'address_issue_comment', 'epic_finalize', 'retro', 'noop',
]

const KEYS = new Set(['project', 'state', 'kind'])
const STATES = new Set(Object.keys(JOB_STATE_GROUPS).filter(Boolean))
const KINDS = new Set(JOB_KINDS)

function canonical(search: URLSearchParams, strict: boolean): string | null {
  if (strict && [...search.keys()].some((key) => !KEYS.has(key) || search.getAll(key).length !== 1)) return null
  const next = new URLSearchParams()
  const project = search.get('project')
  const state = search.get('state')
  const kind = search.get('kind')
  if (project) next.set('project', project)
  if (state && STATES.has(state)) next.set('state', state)
  if (kind && KINDS.has(kind)) next.set('kind', kind)
  const query = next.toString()
  return `/jobs${query ? `?${query}` : ''}`
}

export function jobsCollectionHref(search: URLSearchParams): string {
  return canonical(search, false) ?? '/jobs'
}

export function validatedJobsReturn(value: string | null): string | null {
  if (!value || value.includes('#')) return null
  const match = /^\/jobs(?:\?([^?]*))?$/.exec(value)
  if (!match) return null
  try {
    for (const part of (match[1] ?? '').split(/[&=]/)) decodeURIComponent(part.replace(/\+/g, ' '))
  } catch {
    return null
  }
  return canonical(new URLSearchParams(match[1] ?? ''), true)
}
