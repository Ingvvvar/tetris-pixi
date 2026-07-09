// Fixed-timestep frame loop (CLAUDE.md rule 3). Pure math — kept in core so
// it is unit-tested; the render layer feeds it the Pixi ticker's deltaMS.

import { MAX_FRAME_MS, TICK_MS } from './constants'

export interface FrameAdvance {
  /** Leftover time after draining full ticks; feed back into the next call. */
  accumulatorMs: number
  /** Full logic ticks to run this frame. */
  ticks: number
  /** Fraction of the next tick already elapsed, in [0, 1); for render lerp. */
  alpha: number
}

/**
 * Advances the accumulator by a frame's delta and reports how many full
 * ticks to run plus the interpolation alpha.
 *
 * The delta is clamped to MAX_FRAME_MS (background-tab returns drop excess
 * time instead of replaying it) and floored at 0 (browser timer glitches).
 * Ticks are drained by repeated subtraction, NOT floor division: the
 * subtract loop is what makes a clamped frame yield exactly 15 ticks
 * despite MAX_FRAME_MS / TICK_MS being 14.999... in float64.
 */
export function advanceFrame(accumulatorMs: number, deltaMs: number): FrameAdvance {
  let acc = accumulatorMs + Math.min(Math.max(deltaMs, 0), MAX_FRAME_MS)
  let ticks = 0
  while (acc >= TICK_MS) {
    acc -= TICK_MS
    ticks++
  }
  return { accumulatorMs: acc, ticks, alpha: acc / TICK_MS }
}
