import { describe, expect, it } from 'vitest'
import { TICK_MS } from './constants'
import { advanceFrame } from './loop'

/** Feeds frame deltas through the loop, returning total ticks and the final accumulator. */
function runFrames(deltas: number[]): { ticks: number; accumulatorMs: number } {
  let accumulatorMs = 0
  let ticks = 0
  for (const deltaMs of deltas) {
    const frame = advanceFrame(accumulatorMs, deltaMs)
    accumulatorMs = frame.accumulatorMs
    ticks += frame.ticks
  }
  return { ticks, accumulatorMs }
}

/** Deterministic ragged integer chunks summing exactly to totalMs (all below the clamp). */
function raggedChunks(totalMs: number): number[] {
  const steps = [7, 23, 3, 41, 16, 50, 9, 31]
  const out: number[] = []
  let left = totalMs
  for (let i = 0; left > 0; i++) {
    const d = Math.min(steps[i % steps.length], left)
    out.push(d)
    left -= d
  }
  return out
}

// Deliberately NOT on a k*TICK_MS boundary: 3000 ms is exactly 180 ticks in
// real arithmetic, which makes the count flip between 179/180 in float64.
const TOTAL_MS = 3008
const EXPECTED_TICKS = 180 // floor(3008 * 60 / 1000)

describe('fixed-timestep frame loop', () => {
  it('produces the same total ticks for the same total time under any frame slicing', () => {
    const uniform = runFrames(Array<number>(188).fill(16)) // 188 x 16 = 3008
    const coarse = runFrames([...Array<number>(12).fill(250), 8]) // 12 x 250 + 8 = 3008
    const ragged = runFrames(raggedChunks(TOTAL_MS))
    expect(uniform.ticks).toBe(EXPECTED_TICKS)
    expect(coarse.ticks).toBe(EXPECTED_TICKS)
    expect(ragged.ticks).toBe(EXPECTED_TICKS)
  })

  it('clamps a huge frame delta (background-tab return) to 15 ticks', () => {
    // Behavioral contract of the subtract-loop clamp: MAX_FRAME_MS worth of
    // ticks exactly, even though MAX_FRAME_MS / TICK_MS < 15 in float64.
    expect(advanceFrame(0, 5000).ticks).toBe(15)
  })

  it('does not inflate the accumulator past the clamp', () => {
    const stalled = advanceFrame(0, 5000)
    const next = advanceFrame(stalled.accumulatorMs, TICK_MS)
    expect(next.ticks).toBe(1)
  })

  it('reports alpha as the fractional tick remainder in [0, 1)', () => {
    const frame = advanceFrame(0, 25) // 1.5 ticks worth of time
    expect(frame.ticks).toBe(1)
    expect(frame.alpha).toBeCloseTo(0.5, 12)
    expect(frame.alpha).toBeGreaterThanOrEqual(0)
    expect(frame.alpha).toBeLessThan(1)
  })

  it('carries sub-tick remainders across frames', () => {
    const first = advanceFrame(0, 8)
    expect(first.ticks).toBe(0)
    const second = advanceFrame(first.accumulatorMs, 9) // 8 + 9 > TICK_MS
    expect(second.ticks).toBe(1)
  })

  it('ignores a zero delta', () => {
    const frame = advanceFrame(5, 0)
    expect(frame.ticks).toBe(0)
    expect(frame.accumulatorMs).toBe(5)
  })

  it('ignores a negative delta (browser timer glitch)', () => {
    const frame = advanceFrame(5, -50)
    expect(frame.ticks).toBe(0)
    expect(frame.accumulatorMs).toBe(5)
    expect(Number.isFinite(frame.accumulatorMs)).toBe(true)
    expect(frame.alpha).toBeGreaterThanOrEqual(0)
  })

  it('is a pure function of its inputs', () => {
    expect(advanceFrame(3, 40)).toEqual(advanceFrame(3, 40))
  })

  // Coverage gaps found by mutation (pre-release audit). Two survived here, in
  // the loop every other system is built on.
  it('an accumulator EXACTLY on the tick boundary yields the tick (>=, not >)', () => {
    // Same float expression the drain uses, so this is bit-exact, not "about
    // one tick". With a `>` drain the tick is withheld and the accumulator
    // silently carries a whole tick of debt into the next frame.
    const frame = advanceFrame(0, TICK_MS)
    expect(frame.ticks).toBe(1)
    expect(frame.accumulatorMs).toBe(0)
    expect(frame.alpha).toBe(0)
  })

  it('one float ULP short of the boundary yields no tick', () => {
    expect(advanceFrame(0, TICK_MS - Number.EPSILON * TICK_MS).ticks).toBe(0)
    // NOTE: deliberately no `advanceFrame(0, k * TICK_MS).ticks === k` for k > 1.
    // Measured: 3 * TICK_MS drains only 2 ticks, because k * TICK_MS is not the
    // same float as adding TICK_MS k times. That is the project's standing rule
    // (never put a time total on a k*TICK_MS boundary), not a defect — the
    // contract is total time in, matching total ticks out over a run, which the
    // slicing test above pins with a deliberately off-boundary total.
  })

  it('alpha is the elapsed fraction, NOT its complement', () => {
    // The existing alpha test used 1.5 ticks, whose remainder is 0.5 — a
    // fixed point of `1 - x`, so an inverted alpha (render lerping backwards
    // every frame) passed it. These remainders are asymmetric.
    expect(advanceFrame(0, TICK_MS * 1.25).alpha).toBeCloseTo(0.25, 10)
    expect(advanceFrame(0, TICK_MS * 1.75).alpha).toBeCloseTo(0.75, 10)
  })

  it('alpha rises monotonically as the remainder grows', () => {
    const quarter = advanceFrame(0, TICK_MS * 0.25).alpha
    const half = advanceFrame(0, TICK_MS * 0.5).alpha
    const threeQuarters = advanceFrame(0, TICK_MS * 0.75).alpha
    expect(quarter).toBeLessThan(half)
    expect(half).toBeLessThan(threeQuarters)
  })
})
