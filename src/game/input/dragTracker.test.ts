import { describe, expect, it } from 'vitest'
import type { Command } from '../core/gameState'
import { INITIAL_DRAG, dragStep, type DragSample, type DragState } from './dragTracker'

// Pure reducer for a continuous touch drag: horizontal column stepping (1:1
// finger tracking with 0.6-cell hysteresis) and soft-drop engagement. cellPx
// = 24 throughout; 0.6 cell = 14.4px, 1 cell = 24px.

const CELL = 24

function sample(over: Partial<DragSample>): DragSample {
  return { dx: 0, dy: 0, elapsedMs: 300, cellPx: CELL, ...over }
}

/** Runs samples through the reducer, returning the flat command stream. */
function run(samples: DragSample[]): { state: DragState; commands: Command[] } {
  let state = INITIAL_DRAG
  const commands: Command[] = []
  for (const s of samples) {
    const r = dragStep(state, s)
    state = r.state
    commands.push(...r.commands)
  }
  return { state, commands }
}

describe('dragStep — horizontal 1:1 tracking with hysteresis', () => {
  it('one cell of finger travel = exactly one column step (not 1.67)', () => {
    expect(run([sample({ dx: CELL })]).commands).toEqual(['moveRight'])
    expect(run([sample({ dx: 2 * CELL })]).commands).toEqual(['moveRight', 'moveRight'])
    expect(run([sample({ dx: -CELL })]).commands).toEqual(['moveLeft'])
  })

  it('the first step fires EXACTLY at the 0.6-cell threshold, not before', () => {
    expect(run([sample({ dx: 0.6 * CELL })]).commands).toEqual(['moveRight']) // 14.4 → step
    expect(run([sample({ dx: 0.6 * CELL - 0.01 })]).commands).toEqual([]) // just under → none
  })

  it('retreats EXACTLY at the (col − 0.6)-cell threshold, symmetric to advance', () => {
    // From column 1 (dx ~1 cell), retreat to 0 needs dx <= (1 − 0.6)·cell = 9.6px.
    let state = INITIAL_DRAG
    state = dragStep(state, sample({ dx: CELL })).state // → col 1
    expect(dragStep(state, sample({ dx: 0.4 * CELL })).commands).toEqual(['moveLeft']) // 9.6 → retreat
    expect(dragStep(state, sample({ dx: 0.4 * CELL + 0.01 })).commands).toEqual([]) // just over → none
  })

  it('holds a column across finger jitter inside the deadband (no chatter)', () => {
    // Step to column 1 (dx ~1 cell), then jitter within [0.4, 1.6] cells: no steps.
    const { commands } = run([
      sample({ dx: CELL }), // → col 1
      sample({ dx: CELL + 3 }),
      sample({ dx: CELL - 3 }),
      sample({ dx: 1.5 * CELL }), // still < 1.6 cell → no second step
    ])
    expect(commands).toEqual(['moveRight'])
  })

  it('reverses cleanly: out to +2 columns then back to origin retreats by 2', () => {
    const { state, commands } = run([
      sample({ dx: 2 * CELL }), // col 0 → 2
      sample({ dx: 0 }), // back to origin → col 2 → 0
    ])
    expect(commands).toEqual(['moveRight', 'moveRight', 'moveLeft', 'moveLeft'])
    expect(state.col).toBe(0)
  })
})

describe('dragStep — soft-drop engagement (partitioned at the flick window)', () => {
  it('engages soft drop on a slow, vertically-dominant downward drag', () => {
    expect(run([sample({ dy: 60, dx: 0, elapsedMs: 300 })]).commands).toEqual(['softDropOn'])
  })

  it('engages EXACTLY at TOUCH_FLICK_MAX_MS (180), not before', () => {
    // Widened from 130 (phase 8 task 1): soft-drop-follow is the SAME split point
    // as the hard-drop flick window, so extending the window pushes soft drop out
    // to 180ms too — a fast downward flick stays a hard drop, never starts soft.
    expect(run([sample({ dy: 60, elapsedMs: 180 })]).commands).toEqual(['softDropOn'])
    expect(run([sample({ dy: 60, elapsedMs: 179 })]).commands).toEqual([]) // still flick window
  })

  it('does not engage soft drop on a horizontal drag (dominance fails)', () => {
    // dy 20, dx 40 → |dy| < 2·|dx|: horizontal, so only column steps.
    const { commands } = run([sample({ dy: 20, dx: 40, elapsedMs: 300 })])
    expect(commands.includes('softDropOn')).toBe(false)
  })

  it('never engages soft drop on an UPWARD drag (pins the dy > 0 guard)', () => {
    const { commands } = run([sample({ dy: -60, dx: 0, elapsedMs: 300 })])
    expect(commands.includes('softDropOn')).toBe(false)
  })

  it('engages at EXACTLY 2:1 vertical dominance, not below', () => {
    expect(run([sample({ dy: 60, dx: 30, elapsedMs: 300 })]).commands).toContain('softDropOn') // 60 >= 2·30
    expect(run([sample({ dy: 60, dx: 31, elapsedMs: 300 })]).commands).not.toContain('softDropOn') // 60 < 2·31
  })

  // Coverage gap found by mutation (pre-release audit): every dominance test
  // above uses a RIGHTWARD drag, where |dx| === dx, so dropping the Math.abs
  // changes nothing there — while every LEFTWARD drag would then be compared
  // against a negative bound and always pass, engaging soft drop on a diagonal.
  it('dominance is judged on |dx|: the LEFTWARD mirror behaves identically', () => {
    expect(run([sample({ dy: 60, dx: -30, elapsedMs: 300 })]).commands).toContain('softDropOn')
    expect(run([sample({ dy: 60, dx: -31, elapsedMs: 300 })]).commands).not.toContain('softDropOn')
  })

  it('never engages soft drop on a down-LEFT diagonal (|dy| == |dx|)', () => {
    const { commands, state } = run([sample({ dy: 90, dx: -90, elapsedMs: 300 })])
    expect(commands.includes('softDropOn')).toBe(false)
    expect(state.softOn).toBe(false)
  })

  it('guards a transient cellPx <= 0 (phase-6 layout) — no commands, no infinite loop', () => {
    expect(run([sample({ dx: 1000, dy: 1000, cellPx: 0 })]).commands).toEqual([])
  })

  // The guard must be `<= 0`, not `=== 0`: a NEGATIVE transient cellPx inverts
  // every threshold, so the advance loop's condition can never stop being true —
  // the tab hangs. It must also hand back the CARRIED drag state, not a reset
  // one, or the piece jumps when the layout settles.
  it('refuses a NEGATIVE cellPx and preserves the accumulated drag', () => {
    const carried: DragState = { col: 3, softOn: true }
    const r = dragStep(carried, sample({ dx: 1000, dy: 1000, cellPx: -CELL }))
    expect(r.commands).toEqual([])
    expect(r.state).toBe(carried)
  }, 2000)

  it('a zero cellPx also preserves the accumulated drag (no reset to INITIAL_DRAG)', () => {
    const carried: DragState = { col: -2, softOn: true }
    const r = dragStep(carried, sample({ dx: 1000, dy: 1000, cellPx: 0 }))
    expect(r.commands).toEqual([])
    expect(r.state).toBe(carried)
  })

  it('emits softDropOn only once across repeated downward samples', () => {
    const { commands } = run([
      sample({ dy: 60, elapsedMs: 200 }),
      sample({ dy: 80, elapsedMs: 250 }),
      sample({ dy: 100, elapsedMs: 300 }),
    ])
    expect(commands.filter((c) => c === 'softDropOn')).toHaveLength(1)
  })
})

// --- Phase 6 CP4 (user addition 2): FRACTIONAL cellPx from letterbox scale ---
// getCellPx() = CELL_SIZE * scale is fractional on scaled layouts (e.g.
// 24 * 0.833 = 19.992 on a narrow portrait). Same ULP-discipline as the
// phase-4 gravity curve: thresholds must stay LINEAR in cellPx — any hidden
// rounding of cellPx (or of the threshold) would shift the trigger distance.
// Boundaries are computed with the exact same float expressions the reducer
// uses, so equality is bit-exact on both sides.

describe('dragStep — fractional cellPx (letterbox scale 0.833)', () => {
  const FRAC_CELL = 24 * 0.833 // 19.992px per cell on a scaled-down canvas

  it('the first step fires EXACTLY at 0.6 of the FRACTIONAL cell, not before', () => {
    const threshold = 0.6 * FRAC_CELL // same expression as the reducer's frac*cellPx
    expect(run([sample({ dx: threshold, cellPx: FRAC_CELL })]).commands).toEqual(['moveRight'])
    expect(run([sample({ dx: threshold - 0.001, cellPx: FRAC_CELL })]).commands).toEqual([])
  })

  it('N cells of finger travel = exactly N column steps (no rounding drift)', () => {
    // 3 full fractional cells: quantization must not gain or lose a column.
    expect(run([sample({ dx: 3 * FRAC_CELL, cellPx: FRAC_CELL })]).commands).toEqual([
      'moveRight',
      'moveRight',
      'moveRight',
    ])
    // Just under the 3rd step's threshold (2.6 cells − ε): exactly 2 columns.
    expect(
      run([sample({ dx: (2 + 0.6) * FRAC_CELL - 0.001, cellPx: FRAC_CELL })]).commands,
    ).toEqual(['moveRight', 'moveRight'])
  })

  it('retreat boundary is symmetric at the fractional cell size', () => {
    // Advance to column 1, then retreat: fires at (1 − 0.6)·cell inclusive.
    const r = run([
      sample({ dx: FRAC_CELL, cellPx: FRAC_CELL }),
      sample({ dx: (1 - 0.6) * FRAC_CELL, cellPx: FRAC_CELL }),
    ])
    expect(r.commands).toEqual(['moveRight', 'moveLeft'])
    // One ULP-ish above the retreat threshold: stays put (hysteresis band).
    const r2 = run([
      sample({ dx: FRAC_CELL, cellPx: FRAC_CELL }),
      sample({ dx: (1 - 0.6) * FRAC_CELL + 0.001, cellPx: FRAC_CELL }),
    ])
    expect(r2.commands).toEqual(['moveRight'])
  })
})
