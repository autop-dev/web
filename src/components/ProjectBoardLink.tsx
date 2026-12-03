import type { Project } from '../api/types'
import { orgBoardUrl } from '../lib/format'
import { GitHubLink } from './ui'

export function ProjectBoardLink({ project }: { project: Project }) {
  return <GitHubLink href={orgBoardUrl(project.org.login, project.board.number)}>GitHub board</GitHubLink>
}
