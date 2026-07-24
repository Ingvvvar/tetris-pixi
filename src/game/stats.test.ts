import { describe, expect, it } from 'vitest'
import { formatTime, pps } from './stats'

describe('pps — pieces per second, guarded', () => {
  it('zero time → 0 (no divide-by-zero)', () => {
    expect(pps(5, 0)).toBe(0)
    expect(pps(0, 0)).toBe(0)
  })
  it('negative/invalid time → 0', () => expect(pps(5, -10)).toBe(0))
  it('zero pieces → 0', () => expect(pps(0, 3600)).toBe(0))
  it('60 pieces in 3600 ticks (60 s) = 1.0 pps', () => expect(pps(60, 3600)).toBeCloseTo(1.0, 10))
  it('120 pieces in 3600 ticks = 2.0 pps', () => expect(pps(120, 3600)).toBeCloseTo(2.0, 10))
})

describe('formatTime — MM:SS.d from ticks (integer math, no float TICK_MS)', () => {
  it('zero', () => expect(formatTime(0)).toBe('0:00.0'))
  it('0.1 s = 6 ticks', () => expect(formatTime(6)).toBe('0:00.1'))
  it('59.9 s boundary = 3594 ticks', () => expect(formatTime(3594)).toBe('0:59.9'))
  it('just under a minute (3599 ticks) floors to 0:59.9, never rounds up', () =>
    expect(formatTime(3599)).toBe('0:59.9'))
  it('60.0 s boundary = 3600 ticks', () => expect(formatTime(3600)).toBe('1:00.0'))
  it('9:59.9 = 35994 ticks', () => expect(formatTime(35994)).toBe('9:59.9'))
  it('negative ticks clamp to 0:00.0', () => expect(formatTime(-5)).toBe('0:00.0'))
})
