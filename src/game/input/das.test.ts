import { describe, expect, it } from 'vitest'
import { DAS_TICKS } from '../core/constants'
import { INITIAL_DAS, dasRepeat, resolveHeldDir, type Dir } from './das'

// DAS/ARR is the tick-driven REPEAT only. The immediate step on a fresh press
// is edge-latched by the DOM adapter (buffered on keydown like rotate/hardDrop)
// so a tap that falls entirely between two logic ticks is never dropped — so
// dasRepeat itself never emits an immediate. Timeline for a held direction:
// repeats at charge === DAS_TICKS (10), then every ARR_TICKS (2).

/** Feeds a heldDir per tick, returns the emitted move per tick. */
function run(held: readonly Dir[]): Dir[] {
  let state = INITIAL_DAS
  return held.map((dir) => {
    const r = dasRepeat(state, dir)
    state = r.state
    return r.move
  })
}

describe('dasRepeat — auto-repeat only (immediate is edge-latched elsewhere)', () => {
  it('emits no immediate on the tick a direction is first registered', () => {
    // First tick with heldDir = -1: registers the direction, move 0 (the DOM
    // adapter already buffered the immediate on the keydown edge).
    expect(run([-1])).toEqual([0])
  })

  it('fires the first repeat exactly when charge reaches DAS_TICKS (10), not at 9', () => {
    // Tick 1 registers (charge 0); ticks 2..10 charge 1..9 (no move); tick 11
    // makes charge === 10 → first repeat. `charge >= DAS_TICKS` fires ON 10.
    const moves = run(Array(11).fill(-1))
    expect(moves.slice(0, 10)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) // through charge 9
    expect(moves[10]).toBe(-1) // charge === 10 → repeat
  })

  it('repeats every ARR_TICKS (2) after the DAS delay, on the exact boundary', () => {
    const moves = run(Array(17).fill(-1))
    // Repeats at ticks 11, 13, 15, 17 (indices 10, 12, 14, 16): each is the
    // tick where the ARR charge reaches exactly 2.
    const repeatIdx = moves.flatMap((m, i) => (m === -1 ? [i] : []))
    expect(repeatIdx).toEqual([10, 12, 14, 16])
  })

  it('holding right mirrors left', () => {
    const moves = run(Array(11).fill(1))
    expect(moves[10]).toBe(1)
    expect(moves.slice(0, 10).every((m) => m === 0)).toBe(true)
  })

  it('releasing (heldDir 0) resets to idle and stops repeating', () => {
    let state = INITIAL_DAS
    for (const dir of Array(12).fill(-1) as Dir[]) state = dasRepeat(state, dir).state
    expect(state.repeating).toBe(true)
    const released = dasRepeat(state, 0)
    expect(released).toEqual({ state: INITIAL_DAS, move: 0 })
  })

  it('re-pressing the same direction after release charges fresh (DAS delay again)', () => {
    // hold-left → release → hold-left again: the re-press must NOT inherit the
    // old repeating state; its first repeat is a full DAS delay away.
    const moves = run([...Array(12).fill(-1), 0, ...Array(11).fill(-1)] as Dir[])
    const secondPress = moves.slice(13) // 11 ticks after the re-press
    expect(secondPress.slice(0, 10).every((m) => m === 0)).toBe(true)
    expect(secondPress[10]).toBe(-1) // fresh charge reaches 10
  })

  it('direction reversal resets DAS to a fresh charge (SPEC §9.1)', () => {
    // Hold left into ARR, then flip to right: the right direction charges from
    // scratch (its immediate is edge-latched by the adapter, not here).
    const moves = run([...Array(13).fill(-1), ...Array(11).fill(1)] as Dir[])
    const afterFlip = moves.slice(13)
    expect(afterFlip.slice(0, 10).every((m) => m === 0)).toBe(true)
    expect(afterFlip[10]).toBe(1) // right's fresh charge reaches DAS_TICKS
  })

  it('DELIBERATE: reversal back to a still-held key without a keydown edge gets a DAS restart, no immediate', () => {
    // Scenario (user addition 2): Left is held the whole time; Right is tapped
    // (its keydown edge latched an immediate-right in the adapter) then released.
    // resolveHeldDir returns Left again, but Left never had a fresh keydown edge,
    // so NO immediate-left is latched. dasRepeat must therefore emit no move on
    // the resume tick and restart the DAS delay — Left resumes after 10 ticks,
    // NOT instantly. This is a chosen behavior, pinned here.
    const held: Dir[] = [
      ...Array(13).fill(-1), // Left held, now ARR-repeating
      1, // Right wins (both down, last-pressed Right) for one tick
      ...Array(11).fill(-1), // Right released → Left wins again (no L edge)
    ]
    const moves = run(held)
    const resume = moves.slice(14) // the 11 ticks after Left wins again
    expect(resume[0]).toBe(0) // NO immediate on resume — deliberate
    expect(resume.slice(0, 10).every((m) => m === 0)).toBe(true) // fresh DAS delay
    expect(resume[10]).toBe(-1) // Left repeat resumes only after DAS_TICKS
  })

  it('DAS_TICKS matches the SPEC constant used by the timeline', () => {
    expect(DAS_TICKS).toBe(10)
  })
})

describe('resolveHeldDir — last-pressed-wins precedence', () => {
  it('both keys down → the last-pressed direction', () => {
    expect(resolveHeldDir(true, true, 'left')).toBe(-1)
    expect(resolveHeldDir(true, true, 'right')).toBe(1)
  })

  it('exactly one key down → that direction, ignoring a stale lastPressed', () => {
    // The key case: Left still held, Right released, but lastPressed is stale
    // 'right' — the single held key must win, not the stale pointer.
    expect(resolveHeldDir(true, false, 'right')).toBe(-1)
    expect(resolveHeldDir(false, true, 'left')).toBe(1)
  })

  it('no key down → idle (0), whatever lastPressed says', () => {
    expect(resolveHeldDir(false, false, 'left')).toBe(0)
    expect(resolveHeldDir(false, false, 'right')).toBe(0)
  })
})
