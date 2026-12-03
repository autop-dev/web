import { Button, type ButtonProps } from 'antd'
import {
  forwardRef,
  type ReactNode,
} from 'react'

export type ActionButtonVariant = 'primary' | 'secondary' | 'danger'

type ActionButtonProps = Omit<ButtonProps, 'children' | 'danger' | 'htmlType' | 'loading' | 'size' | 'type' | 'variant'> & {
  children: ReactNode
  variant?: ActionButtonVariant
  emphasis?: 'solid' | 'outline'
  pending?: boolean
  pendingLabel?: ReactNode
  size?: 'small' | 'default' | 'large'
  htmlType?: 'button' | 'submit' | 'reset'
}

/** The admitted Ant Button behind the console's established action semantics. */
export const ActionButton = forwardRef<HTMLButtonElement, ActionButtonProps>(function ActionButton({
  children,
  variant = 'secondary',
  emphasis = variant === 'secondary' ? 'outline' : 'solid',
  pending = false,
  pendingLabel,
  size = 'default',
  htmlType = 'button',
  className,
  disabled,
  ...rest
}, ref) {
  const solid = emphasis === 'solid'
  const classes = [
    'btn',
    variant === 'primary' && solid && 'btn--primary',
    variant === 'danger' && (solid ? 'btn--danger' : 'btn--danger-outline'),
    size !== 'default' && `btn--${size}`,
    className,
  ].filter(Boolean).join(' ')

  return (
    <Button
      {...rest}
      ref={ref}
      className={classes}
      type={solid ? 'primary' : 'default'}
      danger={variant === 'danger'}
      size={size === 'default' ? 'middle' : size}
      htmlType={htmlType}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      aria-live={pendingLabel ? 'polite' : undefined}
    >
      {pending ? (pendingLabel ?? children) : children}
    </Button>
  )
})
