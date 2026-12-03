import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
} from 'react'

import '../styles/dialog.css'

export function NativeDialog({
  open,
  title,
  description,
  body,
  pending,
  initialFocusRef,
  restoreFocusRef,
  onDismiss,
  children,
}: {
  open: boolean
  title: string
  description?: string
  body?: ReactNode
  pending: boolean
  initialFocusRef: RefObject<HTMLElement | null>
  restoreFocusRef: RefObject<HTMLElement | null>
  onDismiss: () => void
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const allowClose = useRef(false)
  const titleId = useId()
  const descriptionId = useId()
  const supported = typeof HTMLDialogElement !== 'undefined'
    && typeof HTMLDialogElement.prototype.showModal === 'function'

  useEffect(() => {
    if (!open) return
    const restoreFocus = () => restoreFocusRef.current?.focus()
    if (!supported) {
      initialFocusRef.current?.focus()
      return () => {
        window.requestAnimationFrame(restoreFocus)
      }
    }
    const dialog = dialogRef.current
    if (!dialog) return
    allowClose.current = false
    if (!dialog.open) dialog.showModal()
    initialFocusRef.current?.focus()
    return () => {
      allowClose.current = true
      if (dialog.open) dialog.close()
      window.requestAnimationFrame(restoreFocus)
    }
  }, [initialFocusRef, open, restoreFocusRef, supported])

  function trapFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab') return
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]',
    )]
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

  function dismissFromBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (!pending && event.target === event.currentTarget) onDismiss()
  }

  if (!supported) {
    return (
      <span
        className="confirm"
        role="group"
        aria-label={title}
        aria-describedby={description ? descriptionId : undefined}
        aria-busy={pending}
        data-native-dialog-fallback=""
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !pending) onDismiss()
        }}
      >
        {description && <span id={descriptionId} className="muted">{description}</span>}
        {body}
        {children}
      </span>
    )
  }

  return (
    <dialog
      ref={dialogRef}
      className="native-dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      aria-busy={pending}
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) onDismiss()
      }}
      onClick={dismissFromBackdrop}
      onClose={(event) => {
        if (pending && !allowClose.current) {
          event.currentTarget.showModal()
          initialFocusRef.current?.focus()
        } else if (!allowClose.current) {
          onDismiss()
        }
      }}
      onKeyDown={trapFocus}
    >
      <h2 id={titleId}>{title}</h2>
      {description && <p id={descriptionId}>{description}</p>}
      {body && <div className="native-dialog__body">{body}</div>}
      <div className="native-dialog__actions confirm">{children}</div>
    </dialog>
  )
}
