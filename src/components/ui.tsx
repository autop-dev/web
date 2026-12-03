// Small shared building blocks. Everything here renders values as text nodes;
// nothing in the console renders data as HTML.

import { Alert, Tag, Typography } from 'antd'
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react'

import { ApiError, describeError } from '../api/client'
import type { AuthoringKind, AuthoringLiveTurn } from '../api/types'
import { absoluteTime, dateTime, relativeTime, safeGithubUrl } from '../lib/format'
import { ActionButton } from './ActionButton'
import { ExternalLink } from './ExternalLink'
import { Link } from './Link'
import { NativeDialog } from './NativeDialog'

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  back?: { to: string; label: string }
}) {
  return (
    <header className="page-header">
      <div className="page-header__text">
        {back && (
          <Link className="back-link" to={back.to}>
            ← {back.label}
          </Link>
        )}
        <Typography.Title level={1} tabIndex={-1}>{title}</Typography.Title>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <p className="loading" role="status" aria-live="polite">
      {label}
    </p>
  )
}

export function ErrorPanel({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (error instanceof ApiError && error.kind === 'not_found') {
    return (
      <section className="panel panel--notice" role="alert">
        <h2>Not found</h2>
        <p>It may have been deleted, or it is not part of your workspace.</p>
        <Link to="/">Back to overview</Link>
      </section>
    )
  }
  return (
    <section className="panel panel--error" role="alert">
      <p>{describeError(error)}</p>
      {error instanceof ApiError && error.problems.length > 1 && (
        <ul>
          {error.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {onRetry && (
        <ActionButton onClick={onRetry}>
          Try again
        </ActionButton>
      )}
    </section>
  )
}

/** An inline error under a form or action; shows every server problem. */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null
  const problems = error instanceof ApiError ? error.problems : []
  const message = describeError(error)
  const parts = message.startsWith('invalid project config: ')
    ? message.slice('invalid project config: '.length).split('; ')
    : null
  const listedProblems = problems.length > 1 ? problems : null
  return (
    <Alert
      className="form-error"
      type="error"
      showIcon={false}
      message={parts ? 'The project config was refused:' : message}
      description={(parts || listedProblems) && (
        <>
          {parts && (
            <ul>
              {parts.map((problem) => <li key={problem}>{problem}</li>)}
            </ul>
          )}
          {listedProblems && (
            <ul>
              {listedProblems.map((problem) => <li key={problem}>{problem}</li>)}
            </ul>
          )}
        </>
      )}
    />
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="empty">
      <Typography.Title level={2}>{title}</Typography.Title>
      {children}
    </section>
  )
}

const TONES: Record<string, string> = {
  active: 'ok',
  online: 'ok',
  succeeded: 'ok',
  done: 'ok',
  covered: 'ok',
  admin: 'ok',
  ok: 'ok',
  open: 'ok',
  filed: 'ok',
  queued: 'info',
  turn_queued: 'info',
  turn_running: 'info',
  proposed: 'info',
  filing: 'info',
  leased: 'info',
  running: 'info',
  pending: 'info',
  upgrading: 'info',
  restarting: 'info',
  reconciling: 'warn',
  draining: 'warn',
  paused: 'warn',
  offline: 'warn',
  suspended: 'warn',
  needs_human: 'warn',
  inconclusive: 'warn',
  skipped: 'neutral',
  cancelled: 'neutral',
  closed: 'neutral',
  failed: 'bad',
  exhausted: 'bad',
  revoked: 'bad',
  rejected: 'bad',
  deleted: 'bad',
  missing: 'bad',
}

export function Badge({ value, label }: { value: string; label?: string }) {
  const tone = TONES[value] ?? 'neutral'
  return <Tag className={`badge badge--${tone}`}>{label ?? value.replace(/_/g, ' ')}</Tag>
}

const AUTHORING_LABELS: Record<string, string> = { turn_queued: 'waiting for a runner', turn_running: 'thinking', proposed: 'proposal ready' }
const SETUP_LABELS: Record<string, string> = { turn_queued: 'waiting for a runner', turn_running: 'thinking', proposed: 'plan ready', filing: 'writing', filed: 'done' }

export function stateLabel(state: string, kind: AuthoringKind, live?: AuthoringLiveTurn | null): string {
  if (live?.state === 'running') return 'thinking'
  if (kind !== 'setup' && live?.state === 'queued' && live.runner_available) return 'queued'
  return (kind === 'setup' ? SETUP_LABELS : AUTHORING_LABELS)[state] ?? state.replace(/_/g, ' ')
}

export function Time({ iso }: { iso: string | null | undefined }) {
  if (!iso) return <span className="muted">never</span>
  return (
    <time dateTime={iso} title={absoluteTime(iso)}>
      {relativeTime(iso)}
    </time>
  )
}

/** A date and time followed by its age as of `now`, e.g. `2 Oct 2026, 12:01
 * (2h ago)`; `missing` is shown instead when there is no time. */
export function DateTime({
  iso,
  now,
  missing = 'unavailable',
}: {
  iso: string | null | undefined
  now: number
  missing?: 'never' | 'unavailable'
}) {
  const shown = iso ? dateTime(iso) : ''
  if (!iso || !shown) return <span className="muted">{missing}</span>
  return (
    <time dateTime={iso}>
      <span className="nowrap">{shown}</span> <span className="nowrap">({relativeTime(iso, now)})</span>
    </time>
  )
}

/** A link to GitHub, or plain text when the URL is not a GitHub web URL. */
export function GitHubLink({
  href,
  children,
  'aria-label': ariaLabel,
}: {
  href: string | null | undefined
  children: ReactNode
  'aria-label'?: string
}) {
  const safe = safeGithubUrl(href)
  if (!safe) return <span>{children}</span>
  return (
    <ExternalLink href={safe} aria-label={ariaLabel}>
      {children}
    </ExternalLink>
  )
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (copied === 'idle') return
    const timer = window.setTimeout(() => setCopied('idle'), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])
  return (
    <ActionButton
      size="small"
      onClick={() => {
        navigator.clipboard
          .writeText(text)
          .then(() => setCopied('copied'))
          .catch(() => setCopied('failed'))
      }}
    >
      {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : label}
    </ActionButton>
  )
}

/** A button that asks once more before a destructive action. */
export function ConfirmButton({
  label,
  confirmLabel,
  description,
  pendingLabel,
  completionFocusRef,
  onConfirm,
  danger = false,
  disabled = false,
}: {
  label: string
  confirmLabel: string
  description?: string
  pendingLabel?: string
  completionFocusRef?: RefObject<HTMLElement | null>
  onConfirm: () => void | Promise<void>
  danger?: boolean
  disabled?: boolean
}) {
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const singleFlight = useRef(false)
  const restoreAfterSubmit = useRef(false)
  const invokerRef = useRef<HTMLButtonElement>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  const restoreFocusRef = useMemo<RefObject<HTMLElement | null>>(() => ({
    get current() {
      return restoreAfterSubmit.current
        ? (completionFocusRef?.current ?? invokerRef.current)
        : invokerRef.current
    },
  }), [completionFocusRef])

  function disarm() {
    if (singleFlight.current) return
    setArmed(false)
  }

  if (!armed) {
    return (
      <ActionButton
        ref={invokerRef}
        variant={danger ? 'danger' : 'secondary'}
        emphasis="outline"
        disabled={disabled}
        onClick={() => {
          if (!singleFlight.current) {
            restoreAfterSubmit.current = false
            setArmed(true)
          }
        }}
      >
        {label}
      </ActionButton>
    )
  }
  return (
    <NativeDialog
      open
      title={`${label} confirmation`}
      description={description}
      pending={busy}
      initialFocusRef={keepRef}
      restoreFocusRef={restoreFocusRef}
      onDismiss={disarm}
    >
      <ActionButton
        ref={keepRef}
        disabled={busy}
        onClick={disarm}
      >
        Keep
      </ActionButton>
      <ActionButton
        variant={danger ? 'danger' : 'primary'}
        disabled={disabled}
        pending={busy}
        pendingLabel={pendingLabel ?? `${confirmLabel}…`}
        onClick={async () => {
          if (singleFlight.current || disabled) return
          singleFlight.current = true
          restoreAfterSubmit.current = true
          setBusy(true)
          try {
            await onConfirm()
          } finally {
            singleFlight.current = false
            setBusy(false)
            setArmed(false)
          }
        }}
      >
        {confirmLabel}
      </ActionButton>
    </NativeDialog>
  )
}

