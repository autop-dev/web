/** One inline SVG line of `points` scaled to 0..`max`, oldest first; the
 * label names the metric and its latest value for assistive technology.
 * Fewer than two points draw nothing. */
export function Sparkline({
  points,
  label,
  max = 100,
  width = 160,
  height = 32,
  className,
}: {
  points: number[]
  label: string
  max?: number
  width?: number
  height?: number
  className?: string
}) {
  if (points.length < 2) return null
  const step = width / (points.length - 1)
  // Inset by a pixel so the stroke at 0 or `max` is not clipped.
  const y = (p: number) => height - 1 - (Math.min(Math.max(p, 0), max) / max) * (height - 2)
  const line = points.map((p, i) => `${(i * step).toFixed(1)},${y(p).toFixed(1)}`).join(' ')
  return (
    <svg
      className={className}
      role="img"
      aria-label={label}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
    >
      <title>{label}</title>
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
