import type { Project, Runner } from '../api/types'

export function configuredProjects(runner: Runner, projects: Project[]): Project[] {
  const repositoryIds = runner.policy.repo_ids
  if (repositoryIds == null) return uniqueProjects(projects)
  if (repositoryIds.length === 0) return []

  const permitted = new Set(repositoryIds)
  return uniqueProjects(projects.filter((project) =>
    permitted.has(project.control_repo_id) || project.repo_ids.some((id) => permitted.has(id)),
  ))
}

function uniqueProjects(projects: Project[]): Project[] {
  const seen = new Set<string>()
  return projects.filter((project) => {
    if (seen.has(project.id)) return false
    seen.add(project.id)
    return true
  })
}
