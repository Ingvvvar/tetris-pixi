import { describe, expect, it } from 'vitest'
import { isDifficultClear, levelForLines, lineClearScore } from './scoring'

// Tests written BEFORE the scoring data (CLAUDE.md rule 6). Control values are
// SPEC §7: Single 100, Double 300, Triple 500, Tetris 800 (× level);
// Back-to-Back Tetris × 1.5; level = +1 per 10 lines cleared.

describe('lineClearScore — base table × level (SPEC §7)', () => {
  it('scores Single/Double/Triple/Tetris at level 1', () => {
    expect(lineClearScore(1, 1, false)).toBe(100)
    expect(lineClearScore(2, 1, false)).toBe(300)
    expect(lineClearScore(3, 1, false)).toBe(500)
    expect(lineClearScore(4, 1, false)).toBe(800)
  })

  it('multiplies by the level', () => {
    expect(lineClearScore(1, 3, false)).toBe(300)
    expect(lineClearScore(2, 3, false)).toBe(900)
    expect(lineClearScore(3, 3, false)).toBe(1500)
    expect(lineClearScore(4, 3, false)).toBe(2400)
  })

  it('scores 0 for a no-line lock', () => {
    expect(lineClearScore(0, 5, false)).toBe(0)
    expect(lineClearScore(0, 5, true)).toBe(0)
  })
})

describe('lineClearScore — back-to-back (Tetris only this phase)', () => {
  it('applies ×1.5 to a back-to-back Tetris (integer-exact)', () => {
    expect(lineClearScore(4, 1, true)).toBe(1200) // 800 × 1.5
    expect(lineClearScore(4, 2, true)).toBe(2400) // 1200 × 2 — pins order of ops at level > 1
    expect(lineClearScore(4, 10, true)).toBe(12000)
  })

  it('does NOT apply the bonus to Single/Double/Triple even when B2B is set', () => {
    expect(lineClearScore(1, 1, true)).toBe(100)
    expect(lineClearScore(2, 1, true)).toBe(300)
    expect(lineClearScore(3, 5, true)).toBe(2500) // 500 × 5, no bonus
  })
})

describe('isDifficultClear — only Tetris is difficult this phase', () => {
  it('is true only for a 4-line clear', () => {
    expect(isDifficultClear(4)).toBe(true)
    for (const count of [0, 1, 2, 3]) expect(isDifficultClear(count)).toBe(false)
  })
})

describe('levelForLines — +1 per 10 cleared lines, cumulative (SPEC §7)', () => {
  it('maps cumulative line counts to levels at the boundaries', () => {
    expect(levelForLines(0)).toBe(1)
    expect(levelForLines(9)).toBe(1)
    expect(levelForLines(10)).toBe(2)
    expect(levelForLines(19)).toBe(2)
    expect(levelForLines(20)).toBe(3)
    expect(levelForLines(105)).toBe(11)
  })
})
