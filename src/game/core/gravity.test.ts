import { describe, expect, it } from 'vitest'
import { GRAVITY_MAX_LEVEL, GRAVITY_UNITS_PER_ROW, SOFT_DROP_FACTOR } from './constants'
import { GRAVITY_TABLE, gravityUnitsPerTick } from './gravity'

// Validation tests written BEFORE the table data (CLAUDE.md rule 6).
// The literal GRAVITY_TABLE is the SOURCE OF TRUTH; this recompute checks it
// against the SPEC §4 formula.
//
// Cross-platform note: the recompute uses a TOLERANCE (±1), not strict
// round() equality. Math.pow is not bit-identical across libm builds (macOS
// dev vs Linux CI in phase 8) — its last ULP can differ, and several curve
// values sit within ~1 ULP of an x.5 boundary (L3 = 1657.5051 is only 0.005
// above 1657.5). Strict round() equality would flake red on CI while green
// locally. The literal table pins the exact values; the formula check only
// guarantees each entry is within 1 of the ideal.
function idealUnitsPerTick(level: number): number {
  const L = Math.min(level, GRAVITY_MAX_LEVEL)
  const timePerRow = Math.pow(0.8 - (L - 1) * 0.007, L - 1) // seconds (SPEC §4)
  const ticksPerRow = 60 * timePerRow
  return GRAVITY_UNITS_PER_ROW / ticksPerRow
}

describe('gravity curve — validation against SPEC §4 (before data)', () => {
  it('has one integer entry per level 1..20', () => {
    expect(GRAVITY_TABLE).toHaveLength(GRAVITY_MAX_LEVEL)
    for (const units of GRAVITY_TABLE) {
      expect(Number.isInteger(units)).toBe(true)
      expect(units).toBeGreaterThan(0)
    }
  })

  it('matches the SPEC formula within ±1 (tolerance, not strict round — see note)', () => {
    for (let level = 1; level <= GRAVITY_MAX_LEVEL; level++) {
      const ideal = idealUnitsPerTick(level)
      expect(Math.abs(GRAVITY_TABLE[level - 1] - ideal), `level ${level}`)
        .toBeLessThanOrEqual(1)
    }
  })

  it('pins hand-computed control goldens', () => {
    expect(gravityUnitsPerTick(1)).toBe(1024)
    expect(gravityUnitsPerTick(5)).toBe(2883)
    expect(gravityUnitsPerTick(10)).toBe(15962)
    expect(gravityUnitsPerTick(20)).toBe(2248584)
  })

  it('pins all 20 entries as exact golden literals (catches a typo the ±1 check would miss)', () => {
    // Literal goldens — no Math.pow, so cross-platform stable — guarding the
    // 16 middle values the tolerance check alone would let drift by 1.
    expect(GRAVITY_TABLE).toEqual([
      1024, 1291, 1658, 2166, 2883, 3908, 5399, 7600, 10907, 15962,
      23827, 36289, 56408, 89516, 145071, 240175, 406336, 702747, 1242859, 2248584,
    ])
  })

  it('clamps levels below 1 to the level-1 value (defensive)', () => {
    expect(gravityUnitsPerTick(0)).toBe(gravityUnitsPerTick(1))
    expect(gravityUnitsPerTick(-5)).toBe(gravityUnitsPerTick(1))
  })

  it('is exact at level 1: the accumulator lands on 60 ticks/row and soft drop on 3', () => {
    // Integer-exact by construction (61440 = 1024 × 60), so === is safe here.
    expect(GRAVITY_UNITS_PER_ROW % gravityUnitsPerTick(1)).toBe(0)
    expect(GRAVITY_UNITS_PER_ROW / gravityUnitsPerTick(1)).toBe(60)
    expect(GRAVITY_UNITS_PER_ROW / (gravityUnitsPerTick(1) * SOFT_DROP_FACTOR)).toBe(3)
  })

  it('rises strictly with level (faster gravity each level)', () => {
    for (let level = 2; level <= GRAVITY_MAX_LEVEL; level++) {
      expect(gravityUnitsPerTick(level), `level ${level}`)
        .toBeGreaterThan(gravityUnitsPerTick(level - 1))
    }
  })

  it('caps at level 20 (SPEC §4: higher levels use the level-20 value)', () => {
    const cap = gravityUnitsPerTick(GRAVITY_MAX_LEVEL)
    expect(gravityUnitsPerTick(21)).toBe(cap)
    expect(gravityUnitsPerTick(100)).toBe(cap)
  })

  it('reaches 20G territory by level 20 (more than one row per tick)', () => {
    expect(gravityUnitsPerTick(20)).toBeGreaterThan(GRAVITY_UNITS_PER_ROW)
    expect(gravityUnitsPerTick(13)).toBeLessThan(GRAVITY_UNITS_PER_ROW) // still sub-1G
  })
})
