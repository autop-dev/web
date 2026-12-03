import { type ReactNode } from 'react'

import { PageHeader } from './ui'
import { ResourceState, type ResourceStateProps } from './ResourceState'

export type CollectionPageProps = ResourceStateProps & {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  back?: { to: string; label: string }
  /** Section tabs between the heading and the collection, e.g. a project's. */
  navigation?: ReactNode
  summary?: ReactNode
}

export function CollectionPage({
  title, subtitle, actions, back, navigation, summary, ...resource
}: CollectionPageProps) {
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
      {!concealed && navigation}
      {!concealed && summary && <div className="resource-summary">{summary}</div>}
      <ResourceState {...resource} />
    </>
  )
}
