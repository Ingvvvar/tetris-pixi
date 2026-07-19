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

// --- T-spin scoring + combo (phase 7b CP2; SPEC §12/§7) -------------------
// Control values (× level): TS mini 100 · TS mini Single 200 · T-spin 400 ·
// TS Single 800 · TS Double 1200 · TS Triple 1600. All T-spin line clears are
// "difficult"; B2B ×3/2 keeps them integer (even bases). Combo: 50×combo×level.
import { comboScore, tSpinNoLineScore } from './scoring'

describe('T-spin line-clear scoring (SPEC §12)', () => {
  it('mini single = 200, full single/double/triple = 800/1200/1600 (level 1)', () => {
    expect(lineClearScore(1, 1, false, 'mini')).toBe(200)
    expect(lineClearScore(1, 1, false, 'full')).toBe(800)
    expect(lineClearScore(2, 1, false, 'full')).toBe(1200)
    expect(lineClearScore(3, 1, false, 'full')).toBe(1600)
  })

  it('multiplies by the level', () => {
    expect(lineClearScore(1, 3, false, 'mini')).toBe(600)
    expect(lineClearScore(2, 4, false, 'full')).toBe(4800)
  })

  it('B2B applies ×3/2 to T-spin line clears (integer-exact)', () => {
    expect(lineClearScore(1, 1, true, 'mini')).toBe(300) // 200 ×1.5
    expect(lineClearScore(1, 1, true, 'full')).toBe(1200) // 800 ×1.5
    expect(lineClearScore(2, 1, true, 'full')).toBe(1800) // 1200 ×1.5
    expect(lineClearScore(3, 2, true, 'full')).toBe(4800) // 1600 ×2 ×1.5
  })

  it('a mini clearing 2+ lines scores as a full T-spin (open Q4)', () => {
    expect(lineClearScore(2, 1, false, 'mini')).toBe(1200) // = full double
  })
})

describe('tSpinNoLineScore — a spin that clears nothing (× level, no B2B)', () => {
  it('mini = 100, full = 400 at level 1', () => {
    expect(tSpinNoLineScore('mini', 1)).toBe(100)
    expect(tSpinNoLineScore('full', 1)).toBe(400)
  })
  it('multiplies by the level', () => {
    expect(tSpinNoLineScore('mini', 3)).toBe(300)
    expect(tSpinNoLineScore('full', 5)).toBe(2000)
  })
})

describe('isDifficultClear — T-spin line clears are difficult (SPEC §12)', () => {
  it('any T-spin that clears lines is difficult', () => {
    expect(isDifficultClear(1, 'mini')).toBe(true)
    expect(isDifficultClear(1, 'full')).toBe(true)
    expect(isDifficultClear(2, 'full')).toBe(true)
  })
  it('a T-spin that clears NO lines is not a difficult CLEAR (0 lines)', () => {
    expect(isDifficultClear(0, 'full')).toBe(false)
    expect(isDifficultClear(0, 'mini')).toBe(false)
  })
  it('Tetris stays difficult, plain clears do not (default spin none)', () => {
    expect(isDifficultClear(4)).toBe(true)
    expect(isDifficultClear(2)).toBe(false)
  })
})

describe('comboScore — 50 × combo × level (SPEC §7)', () => {
  it('first clear of a chain (combo 0) scores no bonus', () => {
    expect(comboScore(0, 1)).toBe(0)
    expect(comboScore(0, 9)).toBe(0)
  })
  it('scores 50 × combo × level thereafter', () => {
    expect(comboScore(1, 1)).toBe(50)
    expect(comboScore(2, 3)).toBe(300)
    expect(comboScore(5, 2)).toBe(500)
  })
  it('guards a negative combo (no chain) to zero', () => {
    expect(comboScore(-1, 5)).toBe(0)
  })
})
