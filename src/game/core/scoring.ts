// Scoring and level progression (SPEC §7, §12). Pure functions — the game
// state calls these after a lock. Since phase 7b "difficult" includes T-spin
// line clears (not only Tetris), and combo bonuses reward consecutive clears.

import {
  B2B_DENOMINATOR,
  B2B_NUMERATOR,
  COMBO_POINTS,
  LINE_CLEAR_BASE,
  LINES_PER_LEVEL,
  TSPIN_FULL_LINE_BASE,
  TSPIN_FULL_POINTS,
  TSPIN_MINI_LINE_BASE,
  TSPIN_MINI_POINTS,
} from './constants'
import type { SpinResult } from './tspin'

/**
 * A clear is "difficult" (keeps a back-to-back chain alive, SPEC §7/§12) iff it
 * clears lines AND is either a Tetris or any T-spin. A T-spin that clears no
 * lines is not a CLEAR, so it never counts here.
 */
export function isDifficultClear(count: number, spin: SpinResult = 'none'): boolean {
  if (count === 0) return false
  return count === 4 || spin !== 'none'
}

/**
 * Points for clearing `count` lines at `level` (SPEC §7/§12). `spin` selects the
 * T-spin table; a mini clearing 2+ lines scores as a full T-spin (open Q4). The
 * back-to-back ×3/2 applies to any difficult clear when `isB2B`; all bases are
 * even, so the bonus stays integer-exact.
 */
export function lineClearScore(
  count: number,
  level: number,
  isB2B: boolean,
  spin: SpinResult = 'none',
): number {
  if (count === 0) return 0
  let base: number
  if (spin === 'none') {
    base = LINE_CLEAR_BASE[count] ?? 0
  } else {
    const effective: SpinResult = spin === 'mini' && count >= 2 ? 'full' : spin
    const table = effective === 'mini' ? TSPIN_MINI_LINE_BASE : TSPIN_FULL_LINE_BASE
    base = table[count] ?? 0
  }
  const points = base * level
  if (isB2B && isDifficultClear(count, spin)) {
    return (points * B2B_NUMERATOR) / B2B_DENOMINATOR
  }
  return points
}

/** Points for a T-spin that cleared NO lines (× level; never a B2B bonus). */
export function tSpinNoLineScore(spin: 'mini' | 'full', level: number): number {
  return (spin === 'mini' ? TSPIN_MINI_POINTS : TSPIN_FULL_POINTS) * level
}

/** Combo bonus (SPEC §7): 50 × combo × level; the first clear (combo 0) scores 0. */
export function comboScore(combo: number, level: number): number {
  return COMBO_POINTS * Math.max(0, combo) * level
}

/** Level for a cumulative cleared-line total (SPEC §7: +1 per 10 lines). */
export function levelForLines(lines: number): number {
  return Math.floor(lines / LINES_PER_LEVEL) + 1
}
