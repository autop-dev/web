import { Link } from './Link'

// The project's tabs lead with pending and recent work, then planning, the
// people and machines serving it, and finally its settings. Every tab keeps
// the project's own heading above it, so the page is always the project.
export type ProjectSection = 'jobs' | 'pulls' | 'chats' | 'runners' | 'members' | 'settings' | 'advanced'

export function ProjectSections({
  projectId,
  active,
  canManage,
  canManageProject,
}: {
  projectId: string
  active: ProjectSection
  canManage: boolean
  canManageProject: boolean
}) {
  const root = `/projects/${encodeURIComponent(projectId)}`
  const sections: { value: ProjectSection; label: string; to: string }[] = [
    { value: 'jobs', label: 'Jobs', to: `${root}/jobs` },
    { value: 'pulls', label: 'Pull requests', to: `${root}/pulls` },
    ...(canManageProject ? [{ value: 'chats' as const, label: 'Chats', to: `${root}/authoring` }] : []),
    ...(canManageProject ? [
      { value: 'runners' as const, label: 'Runners', to: `${root}/runners` },
      ...(canManage ? [{ value: 'members' as const, label: 'Members', to: `${root}/members` }] : []),
      { value: 'settings' as const, label: 'Settings', to: `${root}/settings` },
      { value: 'advanced' as const, label: 'Advanced', to: `${root}/advanced` },
    ] : []),
  ]

  return (
    <nav className="project-sections" aria-label="Project sections">
      <div className="project-sections__links">
        {sections.map((section) => (
          <Link
            key={section.value}
            to={section.to}
            aria-current={section.value === active ? 'page' : undefined}
          >
            {section.label}
          </Link>
        ))}
      </div>
    </nav>
  )
}
