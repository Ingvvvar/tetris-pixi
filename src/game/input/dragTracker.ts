// Continuous touch-drag reducer (SPEC §9.2). Pure and stateful-by-value: the
// DOM adapter feeds finger samples (displacement from the drag start), the
// reducer emits column moves and the soft-drop transition. Horizontal tracking
// is 1:1 (finger moves one cell → piece moves one column); TOUCH_DRAG_STEP_FRAC
// is the per-step trigger threshold, which gives a 2·f−1 = 0.2-cell hysteresis
// band at each transition — enough to resist small jitter, tuned on device
// (§9.2). Soft drop engages only after the flick window, so a fast downward
// flick (a hard drop) never starts it.

import {
  TOUCH_DRAG_STEP_FRAC,
  TOUCH_FLICK_MAX_MS,
  TOUCH_VERT_DOMINANCE,
} from '../core/constants'
import type { Command } from '../core/gameState'

export interface DragState {
  /** Committed column offset from the drag start. */
  col: number
  /** Whether soft drop has been engaged during this drag. */
  softOn: boolean
}

export interface DragSample {
  /** Horizontal displacement from drag start (px), right positive. */
  dx: number
  /** Vertical displacement from drag start (px), DOWN positive. */
  dy: number
  /** Time since the drag started (ms). */
  elapsedMs: number
  cellPx: number
}

export const INITIAL_DRAG: DragState = { col: 0, softOn: false }

/** Advances the drag by one sample, returning the next state and the commands. */
export function dragStep(state: DragState, s: DragSample): { state: DragState; commands: Command[] } {
  // A transient cellPx <= 0 (phase-6 layout/resize mid-frame) would make the
  // column thresholds collapse to 0 and the while-loop never terminate.
  if (s.cellPx <= 0) return { state, commands: [] }
  const commands: Command[] = []
  let col = state.col
  // Advance/retreat columns with a ±0.6-cell deadband around the current column.
  while (s.dx >= (col + TOUCH_DRAG_STEP_FRAC) * s.cellPx) {
    col++
    commands.push('moveRight')
  }
  while (s.dx <= (col - TOUCH_DRAG_STEP_FRAC) * s.cellPx) {
    col--
    commands.push('moveLeft')
  }

  // Soft drop: a slow (past the flick window), vertically-dominant descent.
  // Engaged once; the adapter always emits the paired softDropOff on release.
  let softOn = state.softOn
  const wantsSoft =
    s.dy > 0 &&
    s.elapsedMs >= TOUCH_FLICK_MAX_MS &&
    Math.abs(s.dy) >= TOUCH_VERT_DOMINANCE * Math.abs(s.dx)
  if (wantsSoft && !softOn) {
    softOn = true
    commands.push('softDropOn')
  }

  return { state: { col, softOn }, commands }
}
