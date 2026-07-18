// Line-clear shard simulation (phase 7 CP3). Pure & unit-tested: no Pixi.
// Data-oriented pool — every array is preallocated at capacity, so a burst
// allocates nothing (the render layer maps slot i to pooled sprite i each
// frame). Screen coordinates: y grows down, so "up" is negative vy and
// gravity is positive. Tuning values are effect-local, not gameplay
// constants; the rng draw order per particle ([vx, vy, size, ttl]) is
// pinned by particles.test.ts.

export const SHARD_LIFE_MS = 450
/** Downward pull, px/s² (screen y grows down). */
const GRAVITY_PX_S2 = 900
/** Fraction of speed available as horizontal spread. */
const HORIZONTAL_SPREAD = 0.8

export interface BurstCell {
  x: number
  y: number
  /** Hex tint applied to every shard of this cell. */
  color: number
}

export interface BurstOpts {
  perCell: number
  speedPxS: number
  lifeMs?: number
}

export interface ParticleSim {
  readonly capacity: number
  readonly count: number
  /** Live slots are [0, count); the render layer reads these by index. */
  readonly x: Float32Array
  readonly y: Float32Array
  readonly size: Float32Array
  readonly color: Uint32Array
  alphaOf(index: number): number
  spawnBurst(cells: readonly BurstCell[], opts: BurstOpts): void
  update(deltaMs: number): void
  reset(): void
}

export function createParticleSim(
  capacity: number,
  rng: () => number = Math.random,
): ParticleSim {
  const x = new Float32Array(capacity)
  const y = new Float32Array(capacity)
  const vx = new Float32Array(capacity)
  const vy = new Float32Array(capacity)
  const age = new Float32Array(capacity)
  const ttl = new Float32Array(capacity)
  const size = new Float32Array(capacity)
  const color = new Uint32Array(capacity)
  let count = 0

  return {
    capacity,
    get count() {
      return count
    },
    x,
    y,
    size,
    color,

    alphaOf(index) {
      return Math.max(0, 1 - age[index] / ttl[index])
    },

    spawnBurst(cells, opts) {
      const lifeMs = opts.lifeMs ?? SHARD_LIFE_MS
      for (const cell of cells) {
        for (let n = 0; n < opts.perCell; n++) {
          if (count >= capacity) return // pool full: drop the excess silently
          const i = count++
          x[i] = cell.x
          y[i] = cell.y
          vx[i] = (rng() * 2 - 1) * opts.speedPxS * HORIZONTAL_SPREAD
          vy[i] = -(0.4 + 0.6 * rng()) * opts.speedPxS
          size[i] = 2 + rng() * 2.5
          ttl[i] = lifeMs * (0.6 + 0.5 * rng())
          age[i] = 0
          color[i] = cell.color
        }
      }
    },

    update(deltaMs) {
      if (deltaMs <= 0) return // timer glitch: never advance nor rewind
      const dt = deltaMs / 1000
      for (let i = 0; i < count; i++) {
        age[i] += deltaMs
        if (age[i] >= ttl[i]) {
          // Swap-remove: pull the last live slot into i, retest this index.
          const last = --count
          x[i] = x[last]
          y[i] = y[last]
          vx[i] = vx[last]
          vy[i] = vy[last]
          age[i] = age[last]
          ttl[i] = ttl[last]
          size[i] = size[last]
          color[i] = color[last]
          i--
          continue
        }
        x[i] += vx[i] * dt
        y[i] += vy[i] * dt
        vy[i] += GRAVITY_PX_S2 * dt
      }
    },

    reset() {
      count = 0
    },
  }
}
