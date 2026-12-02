/** Fit the cap to its selected item, clipping at the track rather than shifting into a neighbour. */
export function getCapBounds(trackWidth: number, targetX: number, targetWidth: number) {
  const safeTrackWidth = Math.max(0, trackWidth)
  const edgeInset = Math.min(2, safeTrackWidth / 2)
  const trackEnd = safeTrackWidth - edgeInset
  const x = Math.min(trackEnd, Math.max(edgeInset, targetX))
  const end = Math.min(trackEnd, Math.max(x, targetX + Math.max(0, targetWidth)))

  return { x, width: end - x }
}
