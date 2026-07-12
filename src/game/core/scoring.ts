// Scoring and level progression (SPEC §7). Pure functions — the game state
// calls these after a lock. Combo and T-spins are out of scope this phase
// (§7 combo optional, §12 T-spins polish), so "difficult" means Tetris only.

import { B2B_DENOMINATOR, B2B_NUMERATOR, LINE_CLEAR_BASE, LINES_PER_LEVEL } from './constants'

/** A clear is "difficult" (keeps a back-to-back chain alive) iff it is a Tetris. */
export function isDifficultClear(count: number): boolean {
  return count === 4
}

/**
 * Points for clearing `count` lines at `level`. The back-to-back ×1.5 applies
 * only to a difficult clear (Tetris) when `isB2B` — the Tetris base (800) is
 * even, so the bonus stays integer-exact (points/2). Non-difficult clears
 * never take the bonus even if isB2B is set.
 */
export function lineClearScore(count: number, level: number, isB2B: boolean): number {
  const base = LINE_CLEAR_BASE[count] ?? 0
  const points = base * level
  if (isB2B && isDifficultClear(count)) {
    return (points * B2B_NUMERATOR) / B2B_DENOMINATOR
  }
  return points
}

/** Level for a cumulative cleared-line total (SPEC §7: +1 per 10 lines). */
export function levelForLines(lines: number): number {
  return Math.floor(lines / LINES_PER_LEVEL) + 1
}
