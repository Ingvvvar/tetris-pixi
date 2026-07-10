import { describe, expect, it } from 'vitest'
import { DEFAULT_SEED } from './constants'
import { refillBag } from './bag'

// Golden sequences below were computed by an INDEPENDENT script implementing
// mulberry32 from its spec plus the canonical shuffle fixed in the phase 2
// plan (start [1..7] in id order, i = 6..1, j = nextIntBelow(state, i + 1),
// swap, draw from index 0) — not by running this implementation.

function drawSequence(seed: number, bags: number): number[] {
  const ids: number[] = []
  let state = seed
  for (let i = 0; i < bags; i++) {
    const r = refillBag(state)
    state = r.state
    ids.push(...r.bag)
  }
  return ids
}

describe('7-bag randomizer', () => {
  it('every refill yields a permutation of the 7 piece ids', () => {
    let state = 424242
    for (let i = 0; i < 50; i++) {
      const r = refillBag(state)
      state = r.state
      expect([...r.bag].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7])
    }
  })

  it('matches the independently computed golden sequence for the default seed', () => {
    expect(drawSequence(DEFAULT_SEED, 3)).toEqual([
      7, 3, 2, 5, 1, 4, 6,
      5, 1, 2, 4, 6, 7, 3,
      5, 2, 4, 3, 7, 6, 1,
    ])
  })

  it('matches the independently computed golden sequence for seed 1', () => {
    expect(drawSequence(1, 3)).toEqual([
      2, 6, 7, 4, 3, 1, 5,
      6, 1, 2, 4, 3, 7, 5,
      6, 4, 5, 7, 2, 3, 1,
    ])
  })

  it('advances the rng state on every refill', () => {
    const first = refillBag(DEFAULT_SEED)
    expect(first.state).not.toBe(DEFAULT_SEED)
    // From the same independent script as the sequences above: the mulberry32
    // state after the 6 draws of one shuffle, starting at DEFAULT_SEED.
    expect(first.state).toBe(-1887220269)
    const second = refillBag(first.state)
    expect(second.state).not.toBe(first.state)
  })

  it('is a pure function of the rng state', () => {
    expect(refillBag(777)).toEqual(refillBag(777))
  })
})
