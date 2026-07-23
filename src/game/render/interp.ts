// Smooth-fall interpolation (phase 8 CP2). Pure: a render-only downward visual
// offset (in ROWS, 0..1) for the active piece between gravity steps. Core stays
// authoritative — the logical row, the ghost and the touch hit-testing are all
// discrete and never see this offset.

/**
 * Fractional row the active piece should be drawn BELOW its logical row this
 * frame. Derived from the gravity accumulator plus the un-applied sub-tick
 * gravity (accumulatorMs into the current tick) for 120 Hz smoothness.
 *
 * Returns 0 (no interpolation) when:
 * - the piece is grounded — under anti-banking the accumulator still climbs
 *   toward a full row while resting, so this guard prevents a resting piece
 *   from jittering;
 * - gravity is ≥ 1 row/tick (high levels, up to ~36 rows/tick at 20) — sub-cell
 *   interpolation between multi-row drops is meaningless.
 */
export function fallOffsetRows(opts: {
  gravityAcc: number
  gravityUnitsPerRow: number
  gravityRatePerTick: number
  accumulatorMs: number
  tickMs: number
  grounded: boolean
}): number {
  if (opts.grounded) return 0
  if (opts.gravityRatePerTick >= opts.gravityUnitsPerRow) return 0
  const subTick = (opts.accumulatorMs / opts.tickMs) * opts.gravityRatePerTick
  return Math.min((opts.gravityAcc + subTick) / opts.gravityUnitsPerRow, 1)
}
