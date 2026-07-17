import { describe, expect, it } from 'vitest'
import { computeLayout } from './layout'

// Letterbox math: fit-with-aspect + center. Content here is 240x528 (the
// 10-col well + 2 peek rows at CELL_SIZE 24). Float expectations mirror the
// implementation's expressions exactly — no rounding lives in computeLayout
// (rounding to device pixels is the CALLER's job, and the scale must stay
// exact: getCellPx() = CELL_SIZE * scale feeds the touch thresholds).

const W = 240
const H = 528

describe('computeLayout (phase 6 CP4: letterbox)', () => {
  it('fits by width in a tall viewport and centers vertically', () => {
    const l = computeLayout(480, 2000, W, H)
    expect(l.scale).toBe(2)
    expect(l.offsetX).toBe(0)
    expect(l.offsetY).toBe((2000 - H * 2) / 2)
  })

  it('fits by height in a wide viewport and centers horizontally', () => {
    const l = computeLayout(2000, 1056, W, H)
    expect(l.scale).toBe(2)
    expect(l.offsetY).toBe(0)
    expect(l.offsetX).toBe((2000 - W * 2) / 2)
  })

  it('exact fit: scale 1, zero offsets', () => {
    expect(computeLayout(W, H, W, H)).toEqual({ scale: 1, offsetX: 0, offsetY: 0 })
  })

  it('downscales with an EXACT fractional scale (no rounding)', () => {
    const l = computeLayout(200, 2000, W, H)
    expect(l.scale).toBe(200 / W) // 0.8333… kept as-is: bit-exact float, never rounded
    expect(l.offsetX).toBe((200 - W * (200 / W)) / 2) // same float expression → identical
    expect(l.offsetY).toBe((2000 - H * (200 / W)) / 2)
  })

  it('upscales beyond 1 on large screens', () => {
    const l = computeLayout(960, 5000, W, H)
    expect(l.scale).toBe(4)
    expect(l.offsetY).toBe((5000 - H * 4) / 2)
  })

  it('refuses degenerate sizes with a zero layout (display:none, transient 0)', () => {
    const cases: Array<[number, number, number, number]> = [
      [0, 100, W, H],
      [100, 0, W, H],
      [-5, 100, W, H],
      [100, -1, W, H],
      [100, 100, 0, H],
      [100, 100, W, 0],
      [Number.NaN, 100, W, H],
      [100, Number.POSITIVE_INFINITY, W, H],
    ]
    for (const [aw, ah, cw, ch] of cases) {
      expect(computeLayout(aw, ah, cw, ch), `${aw}x${ah} / ${cw}x${ch}`).toEqual({
        scale: 0,
        offsetX: 0,
        offsetY: 0,
      })
    }
  })
})
