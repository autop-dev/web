import { type ReactNode, useEffect, useRef } from 'react'

// A "⋯" button for the rare actions of a page or item (delete, re-run): they
// stay one click away without taking the heading's room from the daily ones.
// A native <details> carries the open state; the effect only adds the two
// closings a menu is expected to have, Escape and a click elsewhere.
export function OverflowMenu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const menu = ref.current
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false
    }
    const onKey = (event: KeyboardEvent) => {
      const menu = ref.current
      if (event.key !== 'Escape' || !menu?.open || event.defaultPrevented) return
      menu.open = false
      menu.querySelector<HTMLElement>('summary')?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [])
  return (
    <details ref={ref} className="overflow">
      <summary aria-label={label} title={label}>
        <span aria-hidden="true">⋯</span>
      </summary>
      <div className="overflow__panel">{children}</div>
    </details>
  )
}
