// The desktop sidebar's collapsed/expanded choice, the one value the console
// keeps in browser storage (spec 024 US6, at the tenant's request). It is a
// view preference and nothing else: never identity, tokens or plane data.
// Storage may be absent, full or blocked, so every access is guarded and a
// missing or malformed value means expanded.
const KEY = 'autop.sidebar.collapsed.v1'

export function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'true'
  } catch {
    return false
  }
}

/** Called only after an explicit toggle; a failed write keeps the in-page state. */
export function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(KEY, collapsed ? 'true' : 'false')
  } catch {
    // The choice still applies until the page is reloaded.
  }
}
