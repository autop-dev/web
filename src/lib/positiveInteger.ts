export const POSITIVE_INTEGER_ERROR =
  'Enter a positive whole number using digits only, without leading zeros, up to 9,007,199,254,740,991.'

const POSITIVE_INTEGER_PATTERN = /^[1-9]\d*$/

/** Parse a positive decimal integer only when the complete trimmed value is safe. */
export function parsePositiveInteger(value: string): number | null {
  const trimmed = value.trim()
  if (!POSITIVE_INTEGER_PATTERN.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : null
}
