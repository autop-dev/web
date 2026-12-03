import type { ReactNode, SelectHTMLAttributes } from 'react'

type NativeSelectFieldProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & {
  id: string
  label: ReactNode
  help?: ReactNode
  error?: ReactNode
  status?: ReactNode
  fieldClassName?: string
  controlClassName?: string
  statusClassName?: string
}

function classes(...names: Array<string | undefined>): string | undefined {
  const value = names.filter(Boolean).join(' ')
  return value || undefined
}

export function NativeSelectField({
  id,
  label,
  help,
  error,
  status,
  fieldClassName,
  controlClassName,
  statusClassName,
  'aria-describedby': describedBy,
  'aria-errormessage': errorMessage,
  'aria-invalid': invalid,
  children,
  ...selectProps
}: NativeSelectFieldProps) {
  const helpId = help ? `${id}-help` : undefined
  const statusId = status ? `${id}-status` : undefined
  const errorId = error ? `${id}-error` : undefined
  const description = [describedBy, helpId, statusId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className={classes('native-select-field', fieldClassName)}>
      <label htmlFor={id}>{label}</label>
      <div className={classes('native-select-field__control', controlClassName)}>
        <select
          {...selectProps}
          id={id}
          aria-describedby={description}
          aria-errormessage={errorId ?? errorMessage}
          aria-invalid={invalid ?? (error ? true : undefined)}
        >
          {children}
        </select>
        {status && (
          <span id={statusId} className={classes('native-select-field__status', statusClassName)} aria-live="polite">
            {status}
          </span>
        )}
      </div>
      {help && <p id={helpId} className="native-select-field__help help">{help}</p>}
      {error && <div id={errorId} className="native-select-field__error form-error" role="alert">{error}</div>}
    </div>
  )
}
