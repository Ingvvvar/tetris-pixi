import { describe, expect, it } from 'vitest'
import { COLLAPSE_MS, createCollapseTracker } from './collapse'

// Row-collapse animation (phase 7 CP3): after a line clear the POST-clear
// board is what redrawPieces draws, so surviving rows are drawn temporarily
// HIGHER (at their pre-clear position) and slide down to rest over
// COLLAPSE_MS. offsetRows(r) returns how many rows HIGHER post-clear row r
// is drawn right now: k(r) × (1 − easeOutCubic(p)) = k(r) × (1−p)³, where
// k(r) = |{cleared cᵢ : cᵢ ≤ pre-clear position of r}| — computed by the
// sorted scan "k++ while cᵢ ≤ r + k" (reviewed plan formula).
//
// Overlapping clears (hard-drop spam) are REAL: the tracker keeps a LIST of
// active collapses and SUMS contributions. Each collapse's cleared rows are
// indices in the board of ITS time, so summation walks newest→oldest and
// chain-maps the row through each newer collapse (mapped += k) — a naive
// per-collapse k(r) uses stale indices and mis-offsets rows near the newer
// clear (pinned below).

describe('createCollapseTracker (phase 7 CP3)', () => {
  it('is inactive with zero offsets before any clear', () => {
    const t = createCollapseTracker()
    expect(t.active).toBe(false)
    expect(t.offsetRows(0)).toBe(0)
    expect(t.offsetRows(19)).toBe(0)
  })

  it('non-adjacent clear [1,4]: k(r) per the sorted scan, full offset at t=0', () => {
    // Pre-clear rows 0,2,3,5,6,… map to post-clear 0,1,2,3,4,… — so post row
    // 0 never moved (below both), rows 1–2 fell 1 (above row 1 only), rows
    // ≥3 fell 2 (above both). The acceptance case from the approved plan.
    const t = createCollapseTracker()
    t.add([1, 4])
    expect(t.active).toBe(true)
    expect(t.offsetRows(0)).toBe(0)
    expect(t.offsetRows(1)).toBe(1)
    expect(t.offsetRows(2)).toBe(1)
    expect(t.offsetRows(3)).toBe(2)
    expect(t.offsetRows(19)).toBe(2)
  })

  it('decays by (1−p)³: exactly k × 0.125 at half duration', () => {
    const t = createCollapseTracker()
    t.add([1, 4])
    t.update(COLLAPSE_MS / 2) // p = 0.5 → (1−p)³ = 0.125, bit-exact in float64
    expect(t.offsetRows(1)).toBe(0.125)
    expect(t.offsetRows(3)).toBe(0.25)
  })

  it('reaches EXACTLY zero at the full duration and deactivates', () => {
    const t = createCollapseTracker()
    t.add([0])
    t.update(COLLAPSE_MS)
    expect(t.offsetRows(0)).toBe(0)
    expect(t.active).toBe(false)
  })

  it('survives an overshooting frame (dt past the end) at exactly zero', () => {
    const t = createCollapseTracker()
    t.add([2])
    t.update(COLLAPSE_MS + 250)
    expect(t.offsetRows(5)).toBe(0)
    expect(t.active).toBe(false)
  })

  it('sums two overlapping collapses (second clear mid-animation)', () => {
    const t = createCollapseTracker()
    t.add([0]) // first clear: bottom row
    t.update(COLLAPSE_MS / 2) // first collapse at contribution ×0.125
    t.add([0]) // second clear of the (new) bottom row, fresh at ×1
    // Post row 0: newest gives k=1 (full), maps to row 1 of the older board,
    // where the older [0] also gives k=1 (×0.125) → 1 + 0.125.
    expect(t.offsetRows(0)).toBe(1.125)
  })

  it('chain-maps rows through newer collapses (stale-index pin)', () => {
    const t = createCollapseTracker()
    t.add([5]) // clears row 5 of the original board
    t.update(COLLAPSE_MS / 2) // ×0.125 remaining
    t.add([0]) // clears row 0 of the SHIFTED board, fresh ×1
    // Current row 3 → newest k=1, maps to old row 4, which is BELOW the old
    // clear at 5 → older contributes 0. Total exactly 1.
    expect(t.offsetRows(3)).toBe(1)
    // Current row 4 → newest k=1, maps to old row 5, which IS the old
    // cleared row (5 ≤ 5) → older contributes 1 × 0.125. A naive k(4)
    // against [5] would give 0 — this pins the chain mapping.
    expect(t.offsetRows(4)).toBe(1.125)
  })

  it('chain-maps a MULTI-row newer collapse (k>=2) through an older one', () => {
    // The hard-drop-spam case the plan names: a double clear lands while an
    // older single is still animating. The row must be mapped through the
    // newer collapse by its FULL shift (mapped += k, not += 1), or the older
    // collapse is sampled at a stale index.
    const t = createCollapseTracker()
    t.add([5])
    t.update(COLLAPSE_MS / 2) // older at ×0.125 remaining
    t.add([0, 1]) // newer double clear, fresh ×1
    // Current row 3: newest shiftFor([0,1],3) = 2 → offset 2, mapped 3+2=5;
    // older shiftFor([5],5) = 1 → +1×0.125. A `mapped += 1` mutant maps
    // 3→4, older shiftFor([5],4)=0 → would give 2.0.
    expect(t.offsetRows(3)).toBe(2.125)
  })

  it('expires collapses independently (staggered lifetimes)', () => {
    const t = createCollapseTracker()
    t.add([0])
    t.update(COLLAPSE_MS / 2)
    t.add([0])
    t.update(COLLAPSE_MS / 2) // first hits its full duration → gone
    // Only the second remains, itself now at half duration: k=1 × 0.125,
    // chain-mapped through nothing newer.
    expect(t.active).toBe(true)
    expect(t.offsetRows(0)).toBe(0.125)
    t.update(COLLAPSE_MS / 2)
    expect(t.active).toBe(false)
    expect(t.offsetRows(0)).toBe(0)
  })

  it('accepts unsorted input without mutating it', () => {
    const rows = [4, 1]
    const t = createCollapseTracker()
    t.add(rows)
    expect(t.offsetRows(3)).toBe(2) // same as sorted [1,4]
    expect(rows).toEqual([4, 1]) // caller's array untouched
  })

  it('ignores an empty clear and non-positive deltas', () => {
    const t = createCollapseTracker()
    t.add([])
    expect(t.active).toBe(false)
    t.add([1])
    t.update(-16) // timer glitch guard: must not advance (nor rewind)
    expect(t.offsetRows(1)).toBe(1)
    t.update(0)
    expect(t.offsetRows(1)).toBe(1)
  })

  it('reset drops all active collapses', () => {
    const t = createCollapseTracker()
    t.add([1, 4])
    t.update(10)
    t.reset()
    expect(t.active).toBe(false)
    expect(t.offsetRows(3)).toBe(0)
  })
})
