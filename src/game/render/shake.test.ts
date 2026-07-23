import { describe, expect, it } from 'vitest'
import { createShake, SHAKE_AMPLITUDE_PX, SHAKE_MS } from './shake'

// Screen shake (phase 7 CP3, Tetris only). The renderer applies it strictly
// as base+offset (wellRoot.position = (PAD+x, PAD+y)), so the CONTRACT here
// is exactness: whenever the shake is inactive both offsets are EXACTLY 0 —
// float drift would permanently displace the well (the plan's acceptance:
// wellRoot at exactly (PAD, PAD) after decay). Jitter: each axis gets
// amplitude × (1 − p) × (rng()×2 − 1), rng injected for determinism (x then y).

const seq = (...values: number[]): (() => number) => {
  let i = 0
  return () => {
    if (i >= values.length) throw new Error('rng exhausted')
    return values[i++]
  }
}

describe('createShake (phase 7 CP3)', () => {
  it('starts inactive with EXACT zero offsets', () => {
    const s = createShake(SHAKE_MS, SHAKE_AMPLITUDE_PX, () => 1)
    expect(s.active).toBe(false)
    expect(s.offsetX).toBe(0)
    expect(s.offsetY).toBe(0)
  })

  it('trigger jitters immediately at full amplitude (render before first update)', () => {
    const s = createShake(300, 3, () => 1) // rng 1 → rand2 = +1 on both axes
    s.trigger()
    expect(s.active).toBe(true)
    expect(s.offsetX).toBe(3)
    expect(s.offsetY).toBe(3)
  })

  it('draws x then y from the rng, signed around zero', () => {
    const s = createShake(300, 3, seq(0.25, 0.75)) // rand2: −0.5, +0.5
    s.trigger()
    expect(s.offsetX).toBe(-1.5)
    expect(s.offsetY).toBe(1.5)
  })

  it('amplitude decays linearly: exactly half at half duration', () => {
    const s = createShake(300, 3, () => 1)
    s.trigger()
    s.update(150) // p = 0.5 → 3 × 0.5 × (+1) = 1.5, bit-exact
    expect(s.offsetX).toBe(1.5)
    expect(s.offsetY).toBe(1.5)
  })

  it('is EXACTLY (0,0) once elapsed reaches the duration', () => {
    const s = createShake(300, 3, () => 1)
    s.trigger()
    s.update(150)
    s.update(150)
    expect(s.active).toBe(false)
    expect(s.offsetX).toBe(0)
    expect(s.offsetY).toBe(0)
    s.update(16) // stays settled
    expect(s.offsetX).toBe(0)
  })

  it('lands on EXACT zero even when one frame overshoots the end', () => {
    const s = createShake(300, 3, () => 1)
    s.trigger()
    s.update(1000)
    expect(s.active).toBe(false)
    expect(s.offsetX).toBe(0)
    expect(s.offsetY).toBe(0)
  })

  it('retrigger mid-decay restarts at full amplitude (back-to-back Tetrises)', () => {
    const s = createShake(300, 3, () => 1)
    s.trigger()
    s.update(200)
    s.trigger()
    expect(s.offsetX).toBe(3)
    s.update(150) // fresh timeline: p = 0.5 again
    expect(s.offsetX).toBe(1.5)
  })

  it('non-positive dt neither advances nor re-jitters', () => {
    let calls = 0
    const s = createShake(300, 3, () => {
      calls++
      return 1
    })
    s.trigger()
    const callsAfterTrigger = calls
    s.update(0)
    s.update(-16)
    expect(calls).toBe(callsAfterTrigger) // no fresh jitter drawn
    expect(s.offsetX).toBe(3) // still the trigger-time offset
  })

  it('reset drops to EXACT zero immediately', () => {
    const s = createShake(300, 3, () => 1)
    s.trigger()
    s.update(100)
    s.reset()
    expect(s.active).toBe(false)
    expect(s.offsetX).toBe(0)
    expect(s.offsetY).toBe(0)
  })

  it('a never-triggered shake stays EXACTLY zero when updated', () => {
    // app.ts calls effects.update() every frame from game start; the shake
    // must not jitter until triggered (kills dropping the `!active` guard).
    const s = createShake(300, 3, () => 1)
    s.update(50)
    expect(s.offsetX).toBe(0)
    expect(s.offsetY).toBe(0)
    expect(s.active).toBe(false)
  })

  it('stays EXACTLY zero when updated AFTER a mid-decay reset', () => {
    // effects.reset() (quit/restart) calls shake.reset() mid-flight; a
    // following frame must not re-jitter the settled well. reset() zeroes
    // the offsets but not the elapsed clock, so only the `!active` guard
    // keeps a mutant's jitter() from firing here.
    const s = createShake(300, 3, () => 1)
    s.trigger()
    s.update(100)
    s.reset()
    s.update(50)
    expect(s.offsetX).toBe(0)
    expect(s.offsetY).toBe(0)
  })

  it('uses Math.random by default within amplitude bounds', () => {
    const s = createShake()
    s.trigger()
    expect(Math.abs(s.offsetX)).toBeLessThanOrEqual(SHAKE_AMPLITUDE_PX)
    expect(Math.abs(s.offsetY)).toBeLessThanOrEqual(SHAKE_AMPLITUDE_PX)
  })
})

// --- per-trigger amplitude (phase 8 CP2: light hard-drop vs full Tetris) ---
describe('createShake — per-trigger amplitude (phase 8 CP2)', () => {
  it('trigger(amplitude) overrides the jitter amplitude for that shake', () => {
    const s = createShake(300, 3, () => 1) // constructor amp 3
    s.trigger(1) // a light hard-drop shake
    expect(s.offsetX).toBe(1)
    expect(s.offsetY).toBe(1)
  })

  it('trigger() with no argument keeps the constructor amplitude (Tetris = full)', () => {
    const s = createShake(300, 3, () => 1)
    s.trigger()
    expect(s.offsetX).toBe(3)
  })

  it('a light shake decays by the same curve and settles to EXACTLY 0', () => {
    const s = createShake(300, 3, () => 1)
    s.trigger(1)
    s.update(150) // half duration → 1 × 0.5
    expect(s.offsetX).toBe(0.5)
    s.update(150)
    expect(s.active).toBe(false)
    expect(s.offsetX).toBe(0)
    expect(s.offsetY).toBe(0)
  })
})
