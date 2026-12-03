import { type ReactNode } from 'react'

import { ApiError, describeError } from '../api/client'
import { absoluteTime, dateTime } from '../lib/format'
import { ActionButton } from './ActionButton'
import { Empty, Loading } from './ui'

export type ResourceAccess = 'allowed' | 'checking' | 'revoked'

export type ResourceStateProps = {
  sourceName: string
  dataPresent: boolean
  loading?: boolean
  error?: unknown
  empty?: boolean
  unavailable?: boolean
  access?: ResourceAccess
  allowStale?: boolean
  staleAt?: string
  onRetry?: () => void
  emptyTitle?: string
  emptyDescription?: ReactNode
  children?: ReactNode
}

function Problem({ sourceName, error, onRetry }: Pick<ResourceStateProps, 'sourceName' | 'error' | 'onRetry'>) {
  const problems = error instanceof ApiError ? error.problems : []
  return (
    <section className="panel panel--error resource-state" role="alert">
      <h2>{sourceName} unavailable</h2>
      <p>{describeError(error)}</p>
      {problems.length > 1 && <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      {onRetry && <ActionButton onClick={onRetry}>Retry {sourceName}</ActionButton>}
    </section>
  )
}

export function ResourceState({
  sourceName,
  dataPresent,
  loading = false,
  error,
  empty = false,
  unavailable = false,
  access = 'allowed',
  allowStale = false,
  staleAt,
  onRetry,
  emptyTitle = `No ${sourceName.toLowerCase()}`,
  emptyDescription,
  children,
}: ResourceStateProps) {
  if (access === 'checking') return <Loading label={`Checking access to ${sourceName}…`} />
  if (access === 'revoked' || unavailable) {
    return (
      <section className="panel panel--notice resource-state" role="status">
        <h2>{sourceName} unavailable</h2>
        <p>This item may have been removed, or it is not available in this workspace.</p>
        {onRetry && <ActionButton onClick={onRetry}>Retry {sourceName}</ActionButton>}
      </section>
    )
  }
  if (!dataPresent) {
    if (error) return <Problem sourceName={sourceName} error={error} onRetry={onRetry} />
    return <Loading label={loading ? `Loading ${sourceName}…` : `Waiting for ${sourceName}…`} />
  }
  if (error && !allowStale) return <Problem sourceName={sourceName} error={error} onRetry={onRetry} />
  const problems = error instanceof ApiError ? error.problems : []

  return (
    <>
      {error && (
        <section className="resource-state resource-state--stale" role="status">
          <p><strong>{sourceName} may be out of date.</strong>{staleAt && <> Last updated <time dateTime={staleAt} title={absoluteTime(staleAt)}>{dateTime(staleAt)}</time>.</>}</p>
          <p>{describeError(error)}</p>
          {problems.length > 1 && <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
          {onRetry && <ActionButton onClick={onRetry}>Retry {sourceName}</ActionButton>}
        </section>
      )}
      {loading && <Loading label={`Refreshing ${sourceName}…`} />}
      {empty ? <Empty title={emptyTitle}>{emptyDescription}</Empty> : children}
    </>
  )
}
