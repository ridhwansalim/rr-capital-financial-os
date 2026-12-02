import { useAnimatedValue } from '../../hooks/useAnimatedValue'

export default function AnimatedNumber({ value, format, duration }: { value: number; format: (value: number) => string; duration?: number }) {
  const exact = format(value)
  const shown = useAnimatedValue(value, duration, `formatted:${exact}`)
  return <span className="rr-motion-number" data-rr-motion-number>
    <span className="rr-motion-sr-only">{exact}</span>
    <span className="rr-motion-number__width" aria-hidden="true">{exact}</span>
    <span className="rr-motion-number__shown" aria-hidden="true">{format(shown)}</span>
  </span>
}
