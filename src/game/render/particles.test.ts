import { describe, expect, it } from 'vitest'
import { createParticleSim, SHARD_LIFE_MS } from './particles'

// Line-clear shard simulation (phase 7 CP3). Pure & data-oriented: all
// storage is preallocated typed arrays (zero allocations per burst — the
// render layer maps slots to pooled sprites by index). Per-particle rng
// draws, in pinned order: [vx, vy, size, ttl]:
//   vx   = (rng×2−1) × speed × 0.8
//   vy   = −(0.4 + 0.6×rng) × speed        (screen y grows down → up is −)
//   size = 2 + rng × 2.5                    (px)
//   ttl  = lifeMs × (0.6 + 0.5×rng)
// update(dt): age; kill at age ≥ ttl (swap-remove); else x += vx·dt,
// y += vy·dt, then vy += G·dt. alpha = 1 − age/ttl (linear fade).
//
// rng ≡ 0.5 collapses to: vx = 0, vy = −0.7×speed, size = 3.25,
// ttl = 0.85×lifeMs — the deterministic baseline used below.

const half = (): number => 0.5

const seq = (...values: number[]): (() => number) => {
  let i = 0
  return () => {
    if (i >= values.length) throw new Error('rng exhausted')
    return values[i++]
  }
}

describe('createParticleSim (phase 7 CP3)', () => {
  it('starts empty with the requested capacity', () => {
    const sim = createParticleSim(768, half)
    expect(sim.capacity).toBe(768)
    expect(sim.count).toBe(0)
  })

  it('spawns perCell particles per cell at the cell position with its color', () => {
    const sim = createParticleSim(16, half)
    sim.spawnBurst([{ x: 120, y: 240, color: 0x00e5ff }], { perCell: 4, speedPxS: 200 })
    expect(sim.count).toBe(4)
    for (let i = 0; i < 4; i++) {
      expect(sim.x[i]).toBe(120)
      expect(sim.y[i]).toBe(240)
      expect(sim.color[i]).toBe(0x00e5ff)
      expect(sim.size[i]).toBe(3.25)
    }
  })

  it('caps a burst at pool capacity, dropping the excess silently', () => {
    const sim = createParticleSim(6, half)
    sim.spawnBurst(
      [
        { x: 0, y: 0, color: 1 },
        { x: 10, y: 0, color: 2 },
      ],
      { perCell: 4, speedPxS: 200 },
    )
    expect(sim.count).toBe(6) // 8 requested, 6 fit
  })

  it('integrates position and gravity (explicit Euler, velocity after move)', () => {
    const sim = createParticleSim(4, half)
    sim.spawnBurst([{ x: 100, y: 100, color: 1 }], { perCell: 1, speedPxS: 200 })
    // vx = 0, vy = −140 px/s
    sim.update(100) // dt 0.1 s: y += −14; then vy → −140 + 90 = −50
    expect(sim.x[0]).toBeCloseTo(100, 4)
    expect(sim.y[0]).toBeCloseTo(86, 4)
    sim.update(100) // y += −5
    expect(sim.y[0]).toBeCloseTo(81, 4)
  })

  it('spreads vx horizontally from the rng (draw order vx first)', () => {
    const sim = createParticleSim(4, seq(1, 0.5, 0.5, 0.5))
    sim.spawnBurst([{ x: 0, y: 0, color: 1 }], { perCell: 1, speedPxS: 200 })
    sim.update(100) // vx = 1×200×0.8 = 160 px/s → +16 px
    expect(sim.x[0]).toBeCloseTo(16, 4)
  })

  it('kills a particle when its age reaches ttl', () => {
    const sim = createParticleSim(4, half)
    sim.spawnBurst([{ x: 0, y: 0, color: 1 }], { perCell: 1, speedPxS: 200, lifeMs: 100 })
    sim.update(84) // ttl = 85: still alive on the young side of the boundary
    expect(sim.count).toBe(1)
    sim.update(1) // age 85 ≥ ttl 85 → dead
    expect(sim.count).toBe(0)
  })

  it('defaults lifeMs to SHARD_LIFE_MS', () => {
    const sim = createParticleSim(4, half)
    sim.spawnBurst([{ x: 0, y: 0, color: 1 }], { perCell: 1, speedPxS: 200 })
    sim.update(0.85 * SHARD_LIFE_MS)
    expect(sim.count).toBe(0)
  })

  it('swap-removes the dead, compacting survivors to the front', () => {
    const sim = createParticleSim(4, half)
    sim.spawnBurst([{ x: 0, y: 0, color: 111 }], { perCell: 1, speedPxS: 200, lifeMs: 100 })
    sim.spawnBurst([{ x: 50, y: 0, color: 222 }], { perCell: 1, speedPxS: 200, lifeMs: 200 })
    sim.update(100) // first (ttl 85) dies; second (ttl 170) survives
    expect(sim.count).toBe(1)
    expect(sim.color[0]).toBe(222) // survivor swapped into slot 0
  })

  it('swap-remove copies EVERY field of the survivor (not just color)', () => {
    // The survivor has distinct x/y/vx/size/ttl so a dropped field-copy is
    // visible; the death frame also pins SINGLE integration (a dropped
    // `continue` would double-move the swapped-in slot).
    // rng draw order per particle is [vx, vy, size, ttl].
    const sim = createParticleSim(
      4,
      seq(0.5, 0.5, 0.5, 0.5, /* A: vx0, vy-0.7, size3.25, ttl0.85 */ 1, 0, 0.8, 1 /* B */),
    )
    sim.spawnBurst([{ x: 0, y: 0, color: 111 }], { perCell: 1, speedPxS: 100, lifeMs: 100 }) // A ttl 85
    sim.spawnBurst([{ x: 50, y: 60, color: 222 }], { perCell: 1, speedPxS: 100, lifeMs: 200 }) // B ttl 220
    // B: vx = 1×100×0.8 = 80, vy = −0.4×100 = −40, size = 2 + 0.8×2.5 = 4.
    sim.update(100) // A dies; B swaps into slot 0 and integrates ONCE this frame
    expect(sim.count).toBe(1)
    expect(sim.color[0]).toBe(222)
    expect(sim.x[0]).toBeCloseTo(58, 4) // 50 + 80×0.1 — pins x AND vx copy AND single move
    expect(sim.y[0]).toBeCloseTo(56, 4) // 60 + (−40)×0.1 — pins y AND vy copy
    expect(sim.size[0]).toBeCloseTo(4, 4) // pins size copy
    expect(sim.alphaOf(0)).toBeCloseTo(1 - 100 / 220, 4) // pins age AND ttl copy
  })

  it('fades alpha linearly with age', () => {
    const sim = createParticleSim(4, half)
    sim.spawnBurst([{ x: 0, y: 0, color: 1 }], { perCell: 1, speedPxS: 200, lifeMs: 100 })
    expect(sim.alphaOf(0)).toBe(1)
    sim.update(42.5) // age/ttl = 42.5/85 = 0.5 exactly
    expect(sim.alphaOf(0)).toBe(0.5)
  })

  it('never reallocates its storage (burst is allocation-free)', () => {
    const sim = createParticleSim(8, half)
    const xs = sim.x
    const colors = sim.color
    sim.spawnBurst([{ x: 0, y: 0, color: 1 }], { perCell: 8, speedPxS: 200 })
    sim.update(16)
    expect(sim.x).toBe(xs)
    expect(sim.color).toBe(colors)
  })

  it('reuses freed slots after deaths', () => {
    const sim = createParticleSim(4, half)
    sim.spawnBurst([{ x: 0, y: 0, color: 1 }], { perCell: 4, speedPxS: 200, lifeMs: 100 })
    sim.update(85) // all dead
    expect(sim.count).toBe(0)
    sim.spawnBurst([{ x: 0, y: 0, color: 2 }], { perCell: 4, speedPxS: 200 })
    expect(sim.count).toBe(4)
  })

  it('ignores non-positive deltas', () => {
    const sim = createParticleSim(4, half)
    sim.spawnBurst([{ x: 100, y: 100, color: 1 }], { perCell: 1, speedPxS: 200 })
    sim.update(0)
    sim.update(-16)
    expect(sim.count).toBe(1)
    expect(sim.y[0]).toBe(100)
  })

  it('reset empties the pool', () => {
    const sim = createParticleSim(4, half)
    sim.spawnBurst([{ x: 0, y: 0, color: 1 }], { perCell: 4, speedPxS: 200 })
    sim.reset()
    expect(sim.count).toBe(0)
  })
})
