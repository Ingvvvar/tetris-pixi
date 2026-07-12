// Gravity curve (SPEC §4) converted, once, to the integer accumulator units
// (see GRAVITY_UNITS_PER_ROW). GRAVITY_TABLE is the SOURCE OF TRUTH: literal
// integers computed offline from
//   units_per_tick(L) = round(GRAVITY_UNITS_PER_ROW / (60 · (0.8 − (L−1)·0.007)^(L−1)))
// gravity.test.ts checks each entry against the formula within ±1 (Math.pow is
// not bit-identical across platforms, so strict round() equality would flake).

import { GRAVITY_MAX_LEVEL } from './constants'

/** Gravity units gained per tick, indexed by level−1 (levels 1..20). */
export const GRAVITY_TABLE: readonly number[] = [
  1024, 1291, 1658, 2166, 2883, 3908, 5399, 7600, 10907, 15962,
  23827, 36289, 56408, 89516, 145071, 240175, 406336, 702747, 1242859, 2248584,
]

/** Gravity units per tick for a level (clamped to the level-20 cap, SPEC §4). */
export function gravityUnitsPerTick(level: number): number {
  const clamped = Math.min(Math.max(level, 1), GRAVITY_MAX_LEVEL)
  return GRAVITY_TABLE[clamped - 1]
}
