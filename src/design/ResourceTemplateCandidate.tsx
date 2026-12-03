import { useState } from 'react'

import { ApiError } from '../api/client'
import { CollectionPage } from '../components/CollectionPage'
import { ItemPage } from '../components/ItemPage'

export function ResourceTemplateCandidate({ state }: { state: string }) {
  const [access, setAccess] = useState<'allowed' | 'revoked'>('allowed')
  const error = state.includes('error') || state === 'stale' || state === 'blocked-stale'
    ? new ApiError(503, 'project refresh failed')
    : undefined
  const dataPresent = ['empty', 'populated', 'stale', 'blocked-stale', 'checking'].includes(state)
  const child = <p>Private retained resource</p>
  if (state === 'revocable' || state === 'item-error') {
    return (
      <main>
        <ItemPage
          title="Private runner header"
          subtitle="Private runner context"
          actions={<button onClick={() => setAccess('revoked')}>Revoke template access</button>}
          navigation={<a href="/runners/private/policies">Private runner policies</a>}
          sourceName="Runner"
          dataPresent
          access={access}
          error={state === 'item-error' ? error : undefined}
          back={{ to: '/runners', label: 'Runners' }}
        >
          <p>Private runner body</p>
        </ItemPage>
      </main>
    )
  }
  if (state === 'unavailable') {
    return (
      <main>
        <ItemPage title="Private runner name" sourceName="Runner" dataPresent={false} unavailable
          back={{ to: '/runners', label: 'Runners' }}>
          {child}
        </ItemPage>
      </main>
    )
  }
  return (
    <main>
      <CollectionPage
        title="Projects"
        subtitle="Private project context"
        actions={<button>Private project action</button>}
        summary={<p>Private project summary</p>}
        sourceName="Projects"
        dataPresent={dataPresent}
        loading={state === 'loading'}
        error={error}
        empty={state === 'empty'}
        emptyTitle="No projects yet"
        access={state === 'checking' ? 'checking' : 'allowed'}
        allowStale={state === 'stale'}
        staleAt={state === 'stale' ? '2026-10-18T12:00:00Z' : undefined}
        onRetry={() => undefined}
        back={{ to: '/orgs', label: 'Organisations' }}
      >
        {child}
      </CollectionPage>
    </main>
  )
}
