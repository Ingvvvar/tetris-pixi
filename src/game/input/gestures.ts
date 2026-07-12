// Touch gesture classification at pointer RELEASE (SPEC §9.2). Pure — the DOM
// adapter (touch.ts) supplies the summarized gesture; continuous horizontal
// drag and soft-drop-follow are handled during the move (dragTracker.ts), not
// here. Boundary convention noted per condition; the strict/inclusive choices
// bias AWAY from an accidental hard drop (the §9.2 headline risk).

import {
  TOUCH_FLICK_MAX_MS,
  TOUCH_FLICK_MIN_VEL,
  TOUCH_HARD_DROP_MIN_FRAC,
  TOUCH_SWIPE_UP_MIN_FRAC,
  TOUCH_TAP_MAX_MS,
  TOUCH_VERT_DOMINANCE,
} from '../core/constants'

export type GestureCommand = 'rotateCW' | 'rotateCCW' | 'hardDrop' | 'hold'

export interface ReleaseGesture {
  /** Net horizontal displacement (px), right positive. */
  dx: number
  /** Net vertical displacement (px), DOWN positive. */
  dy: number
  durationMs: number
  /** True if the finger ever passed the drag/tap threshold (peak, not net). */
  moved: boolean
  /** Which half of the well the touch started in (tap → rotate direction). */
  tapSide: 'left' | 'right'
  /** Cell size in the same px units as dx/dy. */
  cellPx: number
}

/** Classifies a released touch, or null if it maps to no discrete command. */
export function classifyRelease(g: ReleaseGesture): GestureCommand | null {
  // A cellPx <= 0 (transient layout state) collapses every distance threshold
  // to 0 and would misclassify a tiny motion as a hard drop — refuse it.
  if (g.cellPx <= 0) return null
  const absX = Math.abs(g.dx)
  const absY = Math.abs(g.dy)

  // Tap → rotate: never passed the drag threshold, and short (<= TAP_MAX_MS).
  if (!g.moved && g.durationMs <= TOUCH_TAP_MAX_MS) {
    return g.tapSide === 'right' ? 'rotateCW' : 'rotateCCW'
  }

  // Hard drop: downward, SHORT (< FLICK_MAX_MS), fast enough, past the distance
  // floor, and vertically dominant (>= is inclusive). Every guard must hold —
  // the distance floor is what stops a fast micro-twitch from dropping.
  if (
    g.dy > 0 &&
    g.durationMs < TOUCH_FLICK_MAX_MS &&
    absY >= TOUCH_FLICK_MIN_VEL * g.durationMs * g.cellPx &&
    absY >= TOUCH_HARD_DROP_MIN_FRAC * g.cellPx &&
    absY >= TOUCH_VERT_DOMINANCE * absX
  ) {
    return 'hardDrop'
  }

  // Hold: upward swipe past the distance floor, vertically dominant.
  if (
    g.dy < 0 &&
    absY >= TOUCH_SWIPE_UP_MIN_FRAC * g.cellPx &&
    absY >= TOUCH_VERT_DOMINANCE * absX
  ) {
    return 'hold'
  }

  return null
}
