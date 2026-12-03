import { useSession } from '../lib/session'
import { NativeSelectField } from './NativeSelectField'

function roleLabel(role: unknown): string {
  if (role === 'owner') return 'owner'
  if (role === 'member') return 'member'
  if (role === 'viewer') return 'viewer'
  return 'unknown role'
}

export function WorkspaceSelector() {
  const { state, selectWorkspace } = useSession()
  if (state.status !== 'signed_in') return null

  return (
    <NativeSelectField
      id="workspace-select"
      aria-label="Workspace"
      label="Workspace"
      fieldClassName="workspace-selector"
      controlClassName="workspace-selector__control"
      value={state.workspace.id}
      onChange={(event) => selectWorkspace(event.currentTarget.value)}
    >
      {state.me.workspaces.map((workspace) => (
        <option key={workspace.id} value={workspace.id}>
          {workspace.name} ({roleLabel(workspace.role)})
        </option>
      ))}
    </NativeSelectField>
  )
}
