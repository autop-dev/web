import { createContext, useContext } from 'react'

import type { Project } from '../api/types'
import type { Resource } from './useResource'

export const ProjectContext = createContext<Resource<Project> | null>(null)

/** Shared, workspace-scoped project identity for every project tab. */
export function useProject(): Resource<Project> {
  const project = useContext(ProjectContext)
  if (!project) throw new Error('useProject outside ProjectPage')
  return project
}
