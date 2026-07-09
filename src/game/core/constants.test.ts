import { describe, expect, it } from 'vitest'
import {
  BOARD_COLS,
  BOARD_ROWS,
  LOGIC_HZ,
  MAX_FRAME_MS,
  TICK_MS,
  VISIBLE_ROWS,
} from './constants'

describe('engine constants (docs/SPEC.md)', () => {
  it('runs logic at a fixed 60 Hz tick', () => {
    expect(LOGIC_HZ).toBe(60)
    expect(TICK_MS).toBe(1000 / LOGIC_HZ)
  })

  it('clamps a frame to a whole number of ticks', () => {
    expect(MAX_FRAME_MS).toBeGreaterThanOrEqual(TICK_MS)
    // Integer arithmetic: MAX_FRAME_MS / TICK_MS is NOT exact in float64.
    expect((MAX_FRAME_MS * LOGIC_HZ) % 1000).toBe(0)
  })

  it('uses the guideline board: 10 columns, 40 rows, bottom 20 visible', () => {
    expect(BOARD_COLS).toBe(10)
    expect(BOARD_ROWS).toBe(40)
    expect(VISIBLE_ROWS).toBe(20)
    expect(BOARD_ROWS).toBe(2 * VISIBLE_ROWS)
  })
})
