import { useEffect, useRef, useState } from 'react'

import { ApiError } from '../api/client'
import { endpoints } from '../api/endpoints'
import { ItemPage } from '../components/ItemPage'
import { ActionButton } from '../components/ActionButton'
import { ImplementDialog } from '../components/ImplementDialog'
import { ProjectBoardLink } from '../components/ProjectBoardLink'
import { ProjectMembers } from '../components/ProjectMembers'
import { ProjectRunners } from '../components/ProjectRunners'
import { ProjectSections, type ProjectSection } from '../components/ProjectSections'
import { Badge, FormError } from '../components/ui'
import { pausedReasonText } from '../lib/format'
import { ProjectContext } from '../lib/project'
import { useWorkspace } from '../lib/session'
import { useAction } from '../lib/useAction'
import { useResource } from '../lib/useResource'
import ProjectAuthoringPage from './ProjectAuthoring'
import ProjectDetailPage from './ProjectDetail'
import ProjectSettingsPage from './ProjectSettings'
import { manualOnly } from './ProjectPlaneWork'

/** Keep identity, tabs and the project request mounted across section changes. */
export default function ProjectPage({ id, section }: { id: string; section: ProjectSection }) {
  const { workspaceId, canManage, canManageProject } = useWorkspace()
  const project = useResource(() => endpoints.project(workspaceId, id), [workspaceId, id])
  const action = useAction()
  const [notice, setNotice] = useState<string | null>(null)
  const [implementing, setImplementing] = useState(false)
  const implementRef = useRef<HTMLButtonElement>(null)
  const p = project.data
  const previousSection = useRef(section)
  useEffect(() => {
    if (previousSection.current === section) return
    previousSection.current = section
    document.querySelector<HTMLElement>('.project-sections [aria-current="page"]')?.focus({ preventScroll: true })
  }, [section])
  const unavailable = project.error instanceof ApiError && project.error.kind === 'not_found'

  async function resume() {
    const updated = await action.run(() => endpoints.patchProject(workspaceId, id, { status: 'active', paused_reason: null }))
    if (updated) {
      project.setData(updated)
      setNotice('Project resumed.')
    }
  }

  async function sweep() {
    const result = await action.run(() => endpoints.sweepNow(workspaceId, id))
    if (result && p) {
      setNotice(
        manualOnly(p)
          ? 'Sweep requested; it runs within about 15 seconds. Automatic sweeps are off for this project, so this runs one sweep.'
          : 'Sweep requested; it runs within about 15 seconds.',
      )
    }
  }

  return (
    <ProjectContext.Provider value={project}>
      <ItemPage
        title={p?.name ?? 'Project'}
        back={{ to: '/projects', label: 'Projects' }}
        subtitle={p && <>
          <Badge value={p.status} /> {p.org.login}
          {p.status === 'paused' && p.paused_reason && <> · {pausedReasonText(p.paused_reason)}</>}
          {' · '}<ProjectBoardLink project={p} />
        </>}
        actions={p && canManageProject ? (
          <>
            {p.status === 'paused' && p.paused_reason !== 'control_repo_uncovered' && (
              <button type="button" className="btn btn--primary" disabled={action.busy} onClick={() => void resume()}>Resume</button>
            )}
            <ActionButton disabled={action.busy || p.status !== 'active'} onClick={() => void sweep()}>
              Sweep now
            </ActionButton>
            <ActionButton
              ref={implementRef}
              variant="primary"
              disabled={p.status !== 'active'}
              onClick={() => setImplementing(true)}
            >
              Implement issue
            </ActionButton>
          </>
        ) : undefined}
        sourceName="Project"
        dataPresent={Boolean(p)}
        loading={project.loading}
        error={unavailable ? undefined : project.error}
        unavailable={unavailable}
        allowStale
        staleAt={p?.updated_at}
        onRetry={project.reload}
      >
        <ProjectSections projectId={id} active={section} canManage={canManage} canManageProject={canManageProject} />
        <div className="project-tab-content">
          <FormError error={action.error} />
          {notice && <p className="panel panel--notice" role="status">{notice}</p>}
          {section === 'chats' ? <ProjectAuthoringPage id={id} /> :
            section === 'members' ? p && <ProjectMembers project={p} /> :
              section === 'runners' ? p && <ProjectRunners project={p} /> :
            section === 'settings' || section === 'advanced' ? <ProjectSettingsPage id={id} section={section} /> :
              <ProjectDetailPage id={id} section={section} />}
        </div>
      </ItemPage>
      {canManageProject && implementing && p && (
        <ImplementDialog
          project={p}
          open
          onClose={() => setImplementing(false)}
          restoreFocusRef={implementRef}
        />
      )}
    </ProjectContext.Provider>
  )
}
