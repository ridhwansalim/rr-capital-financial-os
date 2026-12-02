import { useAnimatedValue } from '../../hooks/useAnimatedValue'

export default function AnimatedSvgNumber({ value, format }: { value: number; format: (value: number) => string }) {
  const exact = format(value)
  const shown = useAnimatedValue(value, undefined, `svg:${exact}`)
  return <tspan aria-label={exact}>{format(shown)}</tspan>
}
