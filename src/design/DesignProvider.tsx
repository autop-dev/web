import { ATTR_CACHE_MAP, reset as resetCssCache } from '@ant-design/cssinjs/es/util/cacheMapUtil'
import { ConfigProvider } from 'antd'
import type { ReactNode } from 'react'

import { assertMinimumAntSubsetAdmitted, AUTOP_ANT_THEME } from './theme'

let staticStylesPrepared = false

// oxlint-disable-next-line react/only-export-components -- the entry point must prepare the cache before rendering this provider.
export function prepareDesignSystem(): void {
  assertMinimumAntSubsetAdmitted()
  if (staticStylesPrepared) return
  const marker = document.createElement('span')
  marker.className = ATTR_CACHE_MAP
  marker.setAttribute('aria-hidden', 'true')
  document.body.append(marker)
  const serialized = getComputedStyle(marker).content.replace(/^['"]|['"]$/g, '')
  marker.remove()
  if (!serialized.includes(':')) throw new Error('Ant adoption blocked [static-cache-missing]')
  const cache = Object.fromEntries(serialized.split(';').filter(Boolean).map((entry) => {
    const separator = entry.lastIndexOf(':')
    return [entry.slice(0, separator), entry.slice(separator + 1)]
  }))
  resetCssCache(cache)
  staticStylesPrepared = true
}

export function DesignProvider({ children }: { children: ReactNode }) {
  return <ConfigProvider theme={AUTOP_ANT_THEME} wave={{ disabled: true }}>{children}</ConfigProvider>
}
