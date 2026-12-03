import { endpoints } from '../api/endpoints'
import type { Project, Repo } from '../api/types'

/** Every repository of the workspace's projects, by id (the runner policy's
 * repo list is a subset of these). */
export async function projectRepos(workspaceId: string, projects?: Project[]): Promise<Repo[]> {
  projects ??= await endpoints.projects(workspaceId)
  const wanted = new Set(projects.flatMap((p) => [...p.repo_ids, p.control_repo_id]))
  const orgIds = [...new Set(projects.map((p) => p.org.id))]
  const lists = await Promise.all(orgIds.map((id) => endpoints.orgRepos(workspaceId, id)))
  return lists.flat().filter((r) => wanted.has(r.id))
}
