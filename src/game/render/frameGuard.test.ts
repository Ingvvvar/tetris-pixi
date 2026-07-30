// Frame-loop crash guard (phase 10, showcase-pass finding). The scenario that
// motivated it — a TypeError out of Pixi's filter pipeline on a cold GPU
// context — could NOT be reproduced, so nothing here simulates it: these tests
// pin the HANDLER's contract (degrade once, then surface, never re-enter), and
// the wiring that feeds a real frame into it is browser-verified.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardFrame } from './frameGuard'

afterEach(() => {
  vi.restoreAllMocks()
})

/** console.error is deliberately KEPT by the guard; silence it in the suite. */
function silenceConsole() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

describe('guardFrame — a throwing frame must not kill the render loop', () => {
  it('is transparent while the frame is healthy: same argument, no handlers', () => {
    const seen: number[] = []
    const onDegrade = vi.fn()
    const onFatal = vi.fn()
    const guarded = guardFrame((n: number) => seen.push(n), { onDegrade, onFatal })

    guarded(1)
    guarded(2)

    expect(seen).toEqual([1, 2])
    expect(onDegrade).not.toHaveBeenCalled()
    expect(onFatal).not.toHaveBeenCalled()
  })

  it('first throw: degrades (drop the CRT filter) and KEEPS RUNNING the frame', () => {
    const consoleError = silenceConsole()
    const error = new Error('BindGroup.setResource')
    let failing = true
    const frame = vi.fn(() => {
      if (failing) throw error
    })
    const onDegrade = vi.fn(() => {
      failing = false // what the real handler does: the fragile filter is gone
    })
    const onFatal = vi.fn()
    const guarded = guardFrame(frame, { onDegrade, onFatal })

    expect(() => guarded(undefined)).not.toThrow() // never reaches Ticker.update
    expect(onDegrade).toHaveBeenCalledTimes(1)
    expect(onDegrade).toHaveBeenCalledWith(error)
    expect(onFatal).not.toHaveBeenCalled()

    // The loop is alive: the next frames run, and a recovered frame stays silent.
    guarded(undefined)
    guarded(undefined)
    expect(frame).toHaveBeenCalledTimes(3)
    expect(onFatal).not.toHaveBeenCalled()
    // The developer still gets the stack — the defect was the silence for the PLAYER.
    expect(consoleError).toHaveBeenCalledTimes(1)
    expect(consoleError.mock.calls[0]).toContain(error)
  })

  it('second throw: surfaces the failure once and stops calling the frame', () => {
    const consoleError = silenceConsole()
    const first = new Error('first')
    const second = new Error('second')
    const errors = [first, second]
    const frame = vi.fn(() => {
      const next = errors.shift()
      if (next) throw next
    })
    const onDegrade = vi.fn()
    const onFatal = vi.fn()
    const guarded = guardFrame(frame, { onDegrade, onFatal })

    guarded(undefined)
    expect(() => guarded(undefined)).not.toThrow()
    expect(onFatal).toHaveBeenCalledTimes(1)
    expect(onFatal).toHaveBeenCalledWith(second)

    // Dead: a listener that throws 60×/s would flood the console for nothing.
    guarded(undefined)
    guarded(undefined)
    expect(frame).toHaveBeenCalledTimes(2)
    expect(onFatal).toHaveBeenCalledTimes(1)
    expect(onDegrade).toHaveBeenCalledTimes(1)
    expect(consoleError).toHaveBeenCalledTimes(2)
  })

  it('a throwing recovery handler cannot re-break the loop', () => {
    silenceConsole()
    const frame = vi.fn(() => {
      throw new Error('frame')
    })
    const onDegrade = vi.fn(() => {
      throw new Error('handler')
    })
    const onFatal = vi.fn(() => {
      throw new Error('handler')
    })
    const guarded = guardFrame(frame, { onDegrade, onFatal })

    expect(() => guarded(undefined)).not.toThrow()
    expect(() => guarded(undefined)).not.toThrow()
    expect(onFatal).toHaveBeenCalledTimes(1)
  })

  it('passes non-Error throws through to the handlers untouched', () => {
    silenceConsole()
    const onDegrade = vi.fn()
    const guarded = guardFrame(
      () => {
        throw 'ctx lost'
      },
      { onDegrade, onFatal: vi.fn() },
    )

    guarded(undefined)
    expect(onDegrade).toHaveBeenCalledWith('ctx lost')
  })
})
