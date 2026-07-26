import { describe, expect, it } from 'vitest'
import { classifyRelease, type ReleaseGesture } from './gestures'

// Boundary convention (project theme — 3000ms in phase 1, round-.5 in phase 4,
// touch thresholds here): every test pins behaviour EXACTLY ON the threshold
// and states which side gets what. dy is screen-space: down = positive.
// cellPx = 24 (CELL_SIZE) throughout, so 1 cell = 24px, 2 cells = 48px.

const CELL = 24

function gesture(over: Partial<ReleaseGesture>): ReleaseGesture {
  return { dx: 0, dy: 0, durationMs: 100, moved: false, tapSide: 'right', cellPx: CELL, ...over }
}

describe('classifyRelease — tap → rotate', () => {
  it('a still, short touch rotates by the tapped side', () => {
    expect(classifyRelease(gesture({ moved: false, tapSide: 'right' }))).toBe('rotateCW')
    expect(classifyRelease(gesture({ moved: false, tapSide: 'left' }))).toBe('rotateCCW')
  })

  it('duration EXACTLY at TOUCH_TAP_MAX_MS (200) is still a tap (inclusive)', () => {
    expect(classifyRelease(gesture({ moved: false, durationMs: 200 }))).toBe('rotateCW')
    expect(classifyRelease(gesture({ moved: false, durationMs: 201 }))).toBeNull()
  })

  it('a gesture that moved past the drag threshold is NEVER a tap (out-and-back → null)', () => {
    // Net displacement ~0 but it moved during the drag: not a rotate.
    expect(classifyRelease(gesture({ dx: 0, dy: 0, moved: true }))).toBeNull()
  })
})

describe('classifyRelease — hard drop (the §9.2 accidental-hard-drop guards)', () => {
  const base = { dy: 60, durationMs: 100, moved: true, dx: 0 } // comfortably qualifying

  it('a fast, far, downward, dominant stroke is a hard drop', () => {
    expect(classifyRelease(gesture(base))).toBe('hardDrop')
  })

  it('duration EXACTLY at TOUCH_FLICK_MAX_MS (180) is NOT a hard drop (soft side)', () => {
    // dy 80 clears the velocity floor at both 179ms (51.6px) and 180ms (51.8px),
    // so ONLY the `< 180` duration gate differs between the two. Widened from 130
    // (phase 8 task 1): the earlier narrowing misclassified genuine flicks as soft.
    expect(classifyRelease(gesture({ ...base, dy: 80, durationMs: 180 }))).toBeNull()
    expect(classifyRelease(gesture({ ...base, dy: 80, durationMs: 179 }))).toBe('hardDrop')
  })

  it('|dy| EXACTLY at the distance floor (2 cells = 48px) qualifies; just below does not', () => {
    // dur 100 → velocity floor = 0.012·100·24 = 28.8px, BELOW the 48px distance
    // floor, so the distance floor is the binding gate here.
    expect(classifyRelease(gesture({ ...base, dy: 48 }))).toBe('hardDrop')
    expect(classifyRelease(gesture({ ...base, dy: 47 }))).toBeNull()
  })

  it('vertical dominance EXACTLY 2:1 qualifies; more horizontal does not', () => {
    expect(classifyRelease(gesture({ ...base, dy: 60, dx: 30 }))).toBe('hardDrop') // 60 >= 2·30
    expect(classifyRelease(gesture({ ...base, dy: 60, dx: 31 }))).toBeNull() // 60 < 2·31
  })

  // Coverage gap found by mutation (pre-release audit): every dominance test
  // above uses a RIGHTWARD stroke, where |dx| and dx are the same number. Drop
  // the Math.abs and the guard still passes them — while any leftward-diagonal
  // throw compares against a NEGATIVE bound and always "qualifies", i.e. the
  // §9.2 headline risk (an accidental hard drop) returns for half the screen.
  it('dominance is judged on |dx|: the LEFTWARD mirror behaves identically', () => {
    expect(classifyRelease(gesture({ ...base, dy: 60, dx: -30 }))).toBe('hardDrop') // 60 >= 2·30
    expect(classifyRelease(gesture({ ...base, dy: 60, dx: -31 }))).toBeNull() // 60 < 2·31
  })

  it('a fast down-LEFT diagonal is never a hard drop', () => {
    // |dy| == |dx|: as diagonal as it gets, and fast/far enough on every other
    // gate — only dominance may refuse it, and it must.
    expect(classifyRelease(gesture({ ...base, dy: 80, dx: -80 }))).toBeNull()
    expect(classifyRelease(gesture({ ...base, dy: 80, dx: 80 }))).toBeNull()
  })

  it('a NEGATIVE cellPx is refused like zero (the guard is <= 0, not === 0)', () => {
    // A transient negative cell size would make every distance/velocity floor
    // negative, so a motionless twitch would satisfy them all.
    expect(classifyRelease(gesture({ ...base, dy: 60, cellPx: -CELL }))).toBeNull()
  })

  it('velocity EXACTLY at the floor qualifies; just below does not', () => {
    // dur 175 (inside the < 180 window) → velocity floor = 0.012·175·24 = 50.4px,
    // ABOVE the 48px distance floor, so velocity is the binding gate. Same float
    // expression as the classifier → bit-exact boundary.
    const need = 0.012 * 175 * CELL
    expect(classifyRelease(gesture({ ...base, dy: need, durationMs: 175 }))).toBe('hardDrop')
    expect(classifyRelease(gesture({ ...base, dy: need - 0.001, durationMs: 175 }))).toBeNull()
  })

  it('a SUB-FLOOR fast downward twitch is never a hard drop (accidental-hard-drop guard)', () => {
    // 30px in 20ms: fast and short, but below the 48px distance floor. moved=true
    // (30 > tap threshold 14.4) so it is not a tap either → null, NOT hardDrop.
    expect(classifyRelease(gesture({ dy: 30, dx: 0, durationMs: 20, moved: true }))).toBeNull()
  })

  it('a tiny downward twitch below the tap threshold is a tap-rotate, never a hard drop', () => {
    // 13px < tap threshold (0.6·24 = 14.4) → moved stays false → tap-rotate.
    expect(classifyRelease(gesture({ dy: 13, dx: 0, durationMs: 20, moved: false })))
      .toBe('rotateCW')
  })

  it('an upward stroke is never a hard drop', () => {
    expect(classifyRelease(gesture({ ...base, dy: -60 }))).not.toBe('hardDrop')
  })
})

describe('classifyRelease — hold (swipe up)', () => {
  const base = { dy: -60, durationMs: 100, moved: true, dx: 0 }

  it('a far, dominant upward swipe holds', () => {
    expect(classifyRelease(gesture(base))).toBe('hold')
  })

  it('|dy| EXACTLY at the swipe-up floor (2 cells = 48px) qualifies; just below does not', () => {
    expect(classifyRelease(gesture({ ...base, dy: -48 }))).toBe('hold')
    expect(classifyRelease(gesture({ ...base, dy: -47 }))).toBeNull()
  })

  it('vertical dominance EXACTLY 2:1 qualifies; more horizontal does not', () => {
    expect(classifyRelease(gesture({ ...base, dy: -60, dx: 30 }))).toBe('hold')
    expect(classifyRelease(gesture({ ...base, dy: -60, dx: 31 }))).toBeNull()
  })

  /** Same |dx| gap as the hard-drop branch — this condition is duplicated there. */
  it('dominance is judged on |dx| here too: the LEFTWARD mirror behaves identically', () => {
    expect(classifyRelease(gesture({ ...base, dy: -60, dx: -30 }))).toBe('hold')
    expect(classifyRelease(gesture({ ...base, dy: -60, dx: -31 }))).toBeNull()
  })
})

describe('classifyRelease — defensive cellPx guard', () => {
  it('returns null on a transient cellPx <= 0 instead of misclassifying', () => {
    // With cellPx 0 the distance floors collapse to 0; a would-be hard drop
    // must not fire during a phase-6 layout pass.
    expect(classifyRelease(gesture({ dy: 60, durationMs: 100, moved: true, cellPx: 0 }))).toBeNull()
  })
})

// --- Phase 6 CP4 (user addition 2): FRACTIONAL cellPx from letterbox scale ---
// getCellPx() = CELL_SIZE * scale (e.g. 24 * 0.833 = 19.992 on a narrow
// portrait). The hard-drop distance floor and velocity gate must fire at the
// correct PHYSICAL distance — thresholds stay linear in cellPx, no rounding.
// Boundary values reuse the classifier's own float expressions (bit-exact).

describe('classifyRelease — fractional cellPx (letterbox scale 0.833)', () => {
  const FRAC_CELL = 24 * 0.833 // 19.992px

  it('hard-drop distance floor sits EXACTLY at 2 fractional cells', () => {
    const floor = 2 * FRAC_CELL // 39.984px — same expression as the classifier
    const base = { moved: true, durationMs: 100, dx: 0, cellPx: FRAC_CELL } as const
    // dy exactly on the floor: qualifies (inclusive >=); velocity holds too
    // (0.012 * 100 * 19.992 = 23.99 <= dy — well under the distance floor here).
    expect(classifyRelease(gesture({ ...base, dy: floor }))).toBe('hardDrop')
    // A hair below the floor: NOT a hard drop (the anti-twitch guard).
    expect(classifyRelease(gesture({ ...base, dy: floor - 0.001 }))).toBeNull()
  })

  it('velocity gate scales with the fractional cell (short slow stroke ≠ drop)', () => {
    // Long distance but too slow for its duration: vel = 0.012 cells/ms means
    // dy must be >= 0.012 * dur * cellPx; one ULP under → refused. dur 175 is
    // inside the < 180 window AND past the point where the velocity floor
    // overtakes the 2-cell distance floor, so velocity is the binding gate.
    const dur = 175
    const need = 0.012 * dur * FRAC_CELL // 41.98px (> 2·19.992 = 39.984 distance floor)
    const base = { moved: true, durationMs: dur, dx: 0, cellPx: FRAC_CELL } as const
    expect(classifyRelease(gesture({ ...base, dy: need }))).toBe('hardDrop')
    expect(classifyRelease(gesture({ ...base, dy: need - 0.001 }))).toBeNull()
  })

  it('swipe-up hold floor also tracks the fractional cell', () => {
    const floor = 2 * FRAC_CELL
    const base = { moved: true, durationMs: 180, dx: 0, cellPx: FRAC_CELL } as const
    expect(classifyRelease(gesture({ ...base, dy: -floor }))).toBe('hold')
    expect(classifyRelease(gesture({ ...base, dy: -(floor - 0.001) }))).toBeNull()
  })
})
