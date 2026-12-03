import type { ThemeConfig } from 'antd'

export const ANT_CANDIDATE_VERSIONS = {
  antd: '5.29.3',
  extractor: '1.0.3',
} as const

export const ADMITTED_ANT_COMPONENTS = ['Button', 'Typography', 'Alert', 'Tag'] as const

export const MINIMUM_ANT_COMPONENTS = ['Button', 'Typography', 'Alert', 'Tag'] as const

export const REJECTED_ANT_COMPONENTS = {
  Form: 'unextracted-responsive-style',
  Input: 'not-proven-by-us1',
  List: 'not-proven-by-us1',
  Descriptions: 'not-proven-by-us1',
  Select: 'inline-overlay-positioning',
  Modal: 'inline-overlay-positioning',
  Drawer: 'inline-overlay-positioning',
} as const

export type AdmittedAntComponent = (typeof ADMITTED_ANT_COMPONENTS)[number]

export function assertMinimumAntSubsetAdmitted(
  admitted: readonly string[] = ADMITTED_ANT_COMPONENTS,
): void {
  const missing = MINIMUM_ANT_COMPONENTS.filter((name) => !admitted.includes(name))
  if (missing.length === 0) return
  throw new Error(
    `Ant adoption blocked [minimum-subset-failed]: ux052_us1 did not admit required components: ${missing.join(', ')}`,
  )
}

export function assertAntComponentAdmitted(name: string): asserts name is AdmittedAntComponent {
  if ((ADMITTED_ANT_COMPONENTS as readonly string[]).includes(name)) return
  const reason = REJECTED_ANT_COMPONENTS[name as keyof typeof REJECTED_ANT_COMPONENTS]
    ?? 'not-admitted-by-us1'
  throw new Error(`Ant adoption blocked [${reason}]: ${name} was not admitted by ux052_us1`)
}

export const AUTOP_ANT_TOKENS = {
  colorBgBase: '#fffefa',
  colorBgLayout: '#f5f5ef',
  colorBgContainer: '#fffefa',
  colorText: '#20241f',
  colorTextSecondary: '#60695a',
  colorTextDisabled: '#60695a',
  colorBorder: '#7c8771',
  colorBorderSecondary: '#d8ddcf',
  colorPrimary: '#6b4f0d',
  colorLink: '#6b4f0d',
  colorLinkHover: '#4d3809',
  colorLinkActive: '#382807',
  colorSuccess: '#3d621e',
  colorInfo: '#345f75',
  colorWarning: '#83550f',
  colorError: '#a43529',
  controlOutline: '#6b4f0d',
  borderRadius: 10,
  controlHeight: 44,
  fontFamily: 'Geist, ui-sans-serif, system-ui, sans-serif',
  fontFamilyCode: "'JetBrains Mono', ui-monospace, monospace",
  fontSize: 16,
  motion: false,
} as const satisfies NonNullable<ThemeConfig['token']>

export const AUTOP_ANT_THEME = {
  token: AUTOP_ANT_TOKENS,
} as const satisfies ThemeConfig
