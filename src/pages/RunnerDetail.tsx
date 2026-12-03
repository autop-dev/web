import { useState } from 'react'

import { ApiError } from '../api/client'
import { endpoints } from '../api/endpoints'
import type { RunnerEnrollment } from '../api/types'
import { EnrollmentPanel } from '../components/Enrollment'
import { ItemPage } from '../components/ItemPage'
import { Badge } from '../components/ui'
import { useResource } from '../lib/useResource'
import { useWorkspace } from '../lib/session'
import { RunnerDetails } from './RunnerDetails'
import '../styles/runners.css'

type DetailProps = {
  id: string
  workspaceId: string
  canManage: boolean
}

function Detail({ id, workspaceId, canManage }: DetailProps) {
  const resource = useResource(() => endpoints.runner(workspaceId, id), [workspaceId, id], 15000)
  const [enrollment, setEnrollment] = useState<RunnerEnrollment | null>(null)
  const back = { to: '/runners', label: 'Runners' }
  const unavailable = resource.error instanceof ApiError && resource.error.kind === 'not_found'

  if (resource.error) {
    return (
      <ItemPage title={resource.data?.name ?? 'Runner'} back={back}
        sourceName="Runner" dataPresent={resource.data !== undefined}
        error={unavailable ? undefined : resource.error} unavailable={unavailable}
        allowStale={false} onRetry={resource.reload} />
    )
  }
  if (!resource.data) {
    return (
      <ItemPage title="Runner" back={back} sourceName="Runner"
        dataPresent={false} loading={resource.loading} />
    )
  }

  const runner = resource.data
  return (
    <ItemPage
      title={runner.name} back={back}
      subtitle="Runner capabilities, policy and connection details."
      actions={<Badge value={runner.status} />}
      sourceName="Runner" dataPresent={runner !== undefined} loading={resource.loading}
      onRetry={resource.reload}
    >
      {enrollment && (
        <EnrollmentPanel
          enrollment={enrollment}
          repos={enrollment.capabilities.repos}
          onDone={() => {
            setEnrollment(null)
            resource.reload()
          }}
        />
      )}
      <section className="panel runner-detail" aria-label="Runner details">
        <ul className="cards runner-list">
          <RunnerDetails
            runner={runner}
            canManage={canManage}
            onChange={resource.reload}
            onEnrollment={setEnrollment}
          />
        </ul>
      </section>
    </ItemPage>
  )
}

export default function RunnerDetailPage({ id }: { id: string }) {
  const { workspaceId, canManage } = useWorkspace()
  return <Detail key={`${workspaceId}/${id}`} id={id} workspaceId={workspaceId} canManage={canManage} />
}
