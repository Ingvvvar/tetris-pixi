// Seeded PRNG (mulberry32), functional style: the state is a plain number
// stored in GameState, so runs are fully deterministic and serializable.
// Core NEVER uses Math.random.

export interface PrngResult<T> {
  state: number
  value: T
}

/** Advances the PRNG one step; value is uniform in [0, 1). */
export function nextRandom(state: number): PrngResult<number> {
  const s = (state + 0x6d2b79f5) | 0
  let t = s
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return { state: s, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** Uniform integer in [0, bound). */
export function nextIntBelow(state: number, bound: number): PrngResult<number> {
  const next = nextRandom(state)
  return { state: next.state, value: Math.floor(next.value * bound) }
}
