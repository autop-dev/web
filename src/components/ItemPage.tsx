import { type ReactNode } from 'react'

import { PageHeader } from './ui'
import { ResourceState, type ResourceStateProps } from './ResourceState'

export type ItemPageProps = ResourceStateProps & {
  title: ReactNode
  back: { to: string; label: string }
  subtitle?: ReactNode
  actions?: ReactNode
  navigation?: ReactNode
}

export function ItemPage({
  title, back, subtitle, actions, navigation, ...resource
}: ItemPageProps) {
  const concealed = resource.access === 'checking' || resource.access === 'revoked' || resource.unavailable ||
    Boolean(resource.error && (!resource.dataPresent || !resource.allowStale))
  const safeTitle = resource.access === 'checking' ? resource.sourceName : `${resource.sourceName} unavailable`
  return (
    <>
      <PageHeader
        title={concealed ? safeTitle : title}
        subtitle={concealed ? undefined : subtitle}
        actions={concealed ? undefined : actions}
        back={back}
      />
      {!concealed && navigation && (
        <nav className="resource-navigation" aria-label={`${back.label} sections`}>{navigation}</nav>
      )}
      <ResourceState {...resource} />
    </>
  )
}
