// Smooth-fall interpolation (phase 8 CP2). PURE and heavily pinned: this is a
// render-only visual offset for the active piece; core positions (logical row,
// ghost, hit-testing) stay discrete. The edge cases below are exactly where a
// naive interpolation drifts: a grounded piece (whose gravity accumulator still
// oscillates under anti-banking), high gravity (multi-row drops per tick), and
// the alpha boundaries.

import { describe, expect, it } from 'vitest'
import { fallOffsetRows } from './interp'
import { GRAVITY_UNITS_PER_ROW, TICK_MS } from '../core/constants'

const UPR = GRAVITY_UNITS_PER_ROW // 61440
const L1_RATE = 1024 // level-1 units/tick (60 ticks/row)

const base = {
  gravityUnitsPerRow: UPR,
  gravityRatePerTick: L1_RATE,
  accumulatorMs: 0,
  tickMs: TICK_MS,
  grounded: false,
}

describe('fallOffsetRows (phase 8 CP2) — smooth fall, discrete edges', () => {
  it('is EXACTLY 0 at the start of a row (accumulator 0, no banked gravity)', () => {
    expect(fallOffsetRows({ ...base, gravityAcc: 0 })).toBe(0)
  })

  it('reaches EXACTLY 1 row at the row boundary (clamped, defensive)', () => {
    expect(fallOffsetRows({ ...base, gravityAcc: UPR })).toBe(1)
    // …and never overshoots past a whole row.
    expect(fallOffsetRows({ ...base, gravityAcc: UPR * 2 })).toBe(1)
  })

  it('interpolates linearly across the row from the gravity accumulator', () => {
    expect(fallOffsetRows({ ...base, gravityAcc: UPR / 2 })).toBeCloseTo(0.5, 10)
    expect(fallOffsetRows({ ...base, gravityAcc: UPR / 4 })).toBeCloseTo(0.25, 10)
  })

  it('advances smoothly WITHIN a tick via the accumulator (120 Hz smoothness)', () => {
    // Half a tick of un-applied gravity adds (0.5 · rate) units toward the row.
    const off = fallOffsetRows({ ...base, gravityAcc: 0, accumulatorMs: TICK_MS / 2 })
    expect(off).toBeCloseTo((0.5 * L1_RATE) / UPR, 10)
    // Full tick of sub-tick gravity == what gravityAcc becomes next tick.
    const full = fallOffsetRows({ ...base, gravityAcc: 0, accumulatorMs: TICK_MS })
    expect(full).toBeCloseTo(L1_RATE / UPR, 10)
  })

  it('a GROUNDED piece never budges — no jitter while resting (anti-banking)', () => {
    // Under anti-banking the accumulator climbs toward a full row even while
    // grounded; the offset must stay 0 regardless of its value or sub-tick.
    expect(fallOffsetRows({ ...base, grounded: true, gravityAcc: 0 })).toBe(0)
    expect(fallOffsetRows({ ...base, grounded: true, gravityAcc: UPR - 1 })).toBe(0)
    expect(fallOffsetRows({ ...base, grounded: true, gravityAcc: UPR / 2, accumulatorMs: TICK_MS / 2 })).toBe(0)
  })

  it('DISABLES interpolation at high gravity (≥ 1 row/tick) — multi-row drops', () => {
    // At rate == one row per tick and above, sub-cell interpolation is
    // meaningless (level ~14+, up to ~36 rows/tick at 20): snap to 0.
    expect(fallOffsetRows({ ...base, gravityRatePerTick: UPR, gravityAcc: UPR / 2 })).toBe(0)
    expect(fallOffsetRows({ ...base, gravityRatePerTick: UPR * 36, gravityAcc: UPR / 2 })).toBe(0)
  })

  it('KEEPS interpolation just below the 1-row/tick threshold (boundary)', () => {
    const off = fallOffsetRows({ ...base, gravityRatePerTick: UPR - 1, gravityAcc: UPR / 2 })
    expect(off).toBeCloseTo(0.5, 10)
  })

  it('clamps the combined accumulator + sub-tick to at most one row', () => {
    const off = fallOffsetRows({ ...base, gravityAcc: UPR - 1, accumulatorMs: TICK_MS })
    expect(off).toBe(1)
  })
})
