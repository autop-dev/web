import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { reset as resetCssCache } from '@ant-design/cssinjs/es/util/cacheMapUtil'
import {
  Alert, Button, ConfigProvider, Drawer, Modal, Select, Tag, Typography,
} from 'antd'

import { ADMITTED_ANT_COMPONENTS, AUTOP_ANT_THEME, REJECTED_ANT_COMPONENTS } from './theme'
import { ResourceTemplateCandidate } from './ResourceTemplateCandidate'

export function RejectedProbe({ name }: { name: string }) {
  const component = name === 'Select'
    ? <Select aria-label="Ant Select probe" open options={[{ value: 'one', label: 'One' }]} />
    : name === 'Modal'
      ? <Modal title="Ant Modal probe" open getContainer={false}>Probe content</Modal>
      : <Drawer title="Ant Drawer probe" open getContainer={false}>Probe content</Drawer>
  return <main><h1>Ant {name} probe</h1>{component}</main>
}

export function CandidateHarness() {
  const [pending, setPending] = useState(false)
  const [complete, setComplete] = useState(false)
  const [error, setError] = useState(false)
  const inFlight = useRef(false)
  const heading = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const dialogTrigger = useRef<HTMLButtonElement>(null)

  useEffect(() => heading.current?.focus(), [])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!input.current?.value.trim()) {
      setError(true)
      input.current?.focus()
      return
    }
    setError(false)
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    window.setTimeout(() => {
      inFlight.current = false
      setPending(false)
      setComplete(true)
    }, 150)
  }
  const openDialog = () => {
    dialog.current?.showModal()
    dialog.current?.querySelector<HTMLButtonElement>('button')?.focus()
  }
  const trapDialogFocus = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab') return
    const controls = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
    const first = controls.at(0)
    const last = controls.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return <main className="ant-candidate" data-testid="ant-candidate">
    <Typography.Title ref={heading} tabIndex={-1}>Ant compatibility candidate</Typography.Title>
    <Typography.Paragraph>Static, same-origin styles with wave and dynamic motion disabled.</Typography.Paragraph>
    <Alert type="info" showIcon={false} message="Minimum subset compatibility gate" />
    <Tag>Candidate only</Tag>
    <form onSubmit={submit} noValidate>
      <label htmlFor="candidate-name">Candidate name</label>
      <input id="candidate-name" ref={input} aria-invalid={error} aria-describedby={error ? 'candidate-name-error' : undefined} />
      {error && <p id="candidate-name-error" role="alert">Enter a candidate name</p>}
      <Button type="primary" size="large" htmlType="submit" disabled={pending}>
        Run candidate action
      </Button>
    </form>
    {pending && <Typography.Text role="status">Candidate action pending</Typography.Text>}
    {complete && <Alert type="success" message="Candidate action complete" />}
    <label htmlFor="native-candidate-select">Native Select alternative</label>
    <select id="native-candidate-select" defaultValue="native"><option value="native">Native control retained</option></select>
    <button ref={dialogTrigger} type="button" onClick={openDialog}>Open native dialog alternative</button>
    <dialog
      ref={dialog}
      aria-labelledby="native-dialog-title"
      aria-describedby="native-dialog-description"
      onKeyDown={trapDialogFocus}
      onClose={() => dialogTrigger.current?.focus()}
    >
      <h2 id="native-dialog-title">Native dialog alternative</h2>
      <p id="native-dialog-description">This confirmation path remains independent of rejected Ant overlays.</p>
      <button type="button" onClick={() => dialog.current?.close()}>Cancel dialog</button>
      <button type="button" onClick={() => dialog.current?.close()}>Confirm dialog</button>
    </dialog>
    <p className="ant-candidate__admission" data-admitted={ADMITTED_ANT_COMPONENTS.join(',')} data-rejected={Object.keys(REJECTED_ANT_COMPONENTS).join(',')}>
      Rejected Ant controls: Form, Input, List, Descriptions, Select, Modal, Drawer. Native controls remain the adapters.
    </p>
  </main>
}

const root = document.getElementById('ant-candidate-root')
if (root) {
  const cache = Object.fromEntries((root.dataset.antCssCache ?? '').split(';').filter(Boolean).map((entry) => {
    const separator = entry.lastIndexOf(':')
    return [entry.slice(0, separator), entry.slice(separator + 1)]
  }))
  resetCssCache(cache)
  const probe = new URLSearchParams(location.search).get('probe')
  const resource = new URLSearchParams(location.search).get('resource')
  createRoot(root).render(
    <ConfigProvider theme={AUTOP_ANT_THEME} wave={{ disabled: true }}>
      {resource ? <ResourceTemplateCandidate state={resource} /> : probe ? <RejectedProbe name={probe} /> : <CandidateHarness />}
    </ConfigProvider>,
  )
}
