import { describe, expect, it } from 'vitest'
import { nextIntBelow, nextRandom } from './rng'

function sequence(seed: number, count: number): number[] {
  const out: number[] = []
  let state = seed
  for (let i = 0; i < count; i++) {
    const r = nextRandom(state)
    state = r.state
    out.push(r.value)
  }
  return out
}

describe('seeded PRNG (mulberry32)', () => {
  it('produces the known mulberry32 sequence for a fixed seed', () => {
    expect(sequence(42, 5)).toEqual([
      0.6011037519201636, 0.44829055899754167, 0.8524657934904099,
      0.6697340414393693, 0.17481389874592423,
    ])
  })

  it('produces identical sequences for identical seeds', () => {
    expect(sequence(123456, 20)).toEqual(sequence(123456, 20))
  })

  it('produces different sequences for different seeds', () => {
    expect(sequence(1, 8)).not.toEqual(sequence(2, 8))
  })

  it('is a pure function of its state', () => {
    expect(nextRandom(1234)).toEqual(nextRandom(1234))
  })

  it('keeps values in [0, 1)', () => {
    let state = 7
    for (let i = 0; i < 10_000; i++) {
      const r = nextRandom(state)
      state = r.state
      expect(r.value).toBeGreaterThanOrEqual(0)
      expect(r.value).toBeLessThan(1)
    }
  })

  it('nextIntBelow returns integers covering the full [0, bound) range', () => {
    const seen = new Set<number>()
    let state = 99
    for (let i = 0; i < 10_000; i++) {
      const r = nextIntBelow(state, 7)
      state = r.state
      expect(Number.isInteger(r.value)).toBe(true)
      expect(r.value).toBeGreaterThanOrEqual(0)
      expect(r.value).toBeLessThan(7)
      seen.add(r.value)
    }
    expect(seen.size).toBe(7)
  })
})
