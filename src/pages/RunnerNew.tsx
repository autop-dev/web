import { useState } from 'react'

import { endpoints } from '../api/endpoints'
import type { Repo, RunnerCreate, RunnerEnrollment } from '../api/types'
import { EnrollmentPanel } from '../components/Enrollment'
import { RunnerForm } from '../components/RunnerForm'
import { PageHeader } from '../components/ui'
import { useAction } from '../lib/useAction'
import { navigate } from '../lib/router'
import { useWorkspace } from '../lib/session'

const BLANK: RunnerCreate = { name: '', repo_ids: null, runtimes: null, max_concurrent_jobs: 1 }

/** Older or test planes may omit or malform the documented identity. */
function completionPath(enrollment: RunnerEnrollment): string {
  const id: unknown = enrollment.id
  if (typeof id !== 'string' || !id.trim()) return '/runners'
  try {
    const encoded = encodeURIComponent(id)
    return encoded === '.' || encoded === '..' ? '/runners' : `/runners/${encoded}`
  } catch {
    return '/runners'
  }
}

export default function RunnerNewPage() {
  const { workspaceId } = useWorkspace()
  const [repos, setRepos] = useState<Repo[]>([])
  const [created, setCreated] = useState<{ enrollment: RunnerEnrollment; repoIds: number[] | null } | null>(null)
  const action = useAction()

  async function submit(value: RunnerCreate) {
    const enrollment = await action.run(() => endpoints.createRunner(workspaceId, value))
    if (enrollment) setCreated({ enrollment, repoIds: value.repo_ids })
  }

  if (created) {
    const byId = new Map(repos.map((r) => [r.id, r.full_name]))
    const names = (created.repoIds ?? [...byId.keys()]).map((id) => byId.get(id)).filter(Boolean) as string[]
    return (
      <div className="runner-task">
        <PageHeader title="Runner created" back={{ to: '/runners', label: 'Runners' }} />
        <EnrollmentPanel enrollment={created.enrollment} repos={names} onDone={() => navigate(completionPath(created.enrollment))} />
      </div>
    )
  }

  return (
    <div className="runner-task">
      <PageHeader
        title="New runner"
        subtitle="Choose what this runner may work on. You will enroll it after creation."
        back={{ to: '/runners', label: 'Runners' }}
      />
      <RunnerForm
        initial={BLANK}
        submitLabel="Create runner"
        busyLabel="Creating…"
        busy={action.busy}
        error={action.error}
        onSubmit={submit}
        onRepos={setRepos}
      />
    </div>
  )
}
