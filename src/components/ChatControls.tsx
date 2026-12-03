import type { AuthoringChoice, AuthoringRouteView, ChatModel } from '../api/types'
import { navigate } from '../lib/router'
import { Link } from './Link'
import { NativeSelectField } from './NativeSelectField'

export function NewChatButton({ projectId, onNavigate }: { projectId?: string; onNavigate?: () => void }) {
  const path = projectId ? `/chat?project=${encodeURIComponent(projectId)}` : '/chat'
  return <Link className="btn chat-new" to={path} onClick={(event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    event.preventDefault()
    navigate(`${path}${projectId ? '&' : '?'}new=${Date.now()}`)
    onNavigate?.()
  }}>＋ <span className="chat-new__label">New Task</span></Link>
}

export function choicesOf(route: AuthoringRouteView | undefined): AuthoringChoice[] {
  if (route?.choices) return route.choices
  return route?.ok
    ? [{ id: '', provider: route.provider, model: route.model, reasoning: null, default: true }]
    : []
}

export function defaultChoice(choices: AuthoringChoice[]): string {
  return choices.find((choice) => choice.default)?.id ?? choices[0]?.id ?? ''
}

export function choiceLabel(choice: AuthoringChoice): string {
  return `${choice.id || 'Project default'} (${[choice.provider, choice.model].filter(Boolean).join(' ')}${choice.reasoning ? `, ${choice.reasoning}` : ''})`
}

export function ModelPicker({ value, choices, onChange, disabled }: { value: ChatModel; choices: AuthoringChoice[]; onChange: (model: ChatModel) => void; disabled?: boolean }) {
  // Applies to the first message; the plane keeps the model from there on.
  return <NativeSelectField id="chat-model" label="Model" fieldClassName="chat-model" aria-label="Chat model"
    title="The model for the first message in this conversation"
    value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as ChatModel)}>
      {choices.map((choice) => <option key={choice.id} value={choice.id}>{choiceLabel(choice)}</option>)}
    </NativeSelectField>
}
