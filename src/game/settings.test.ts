// Feel/CRT settings (phase 8). Only the pure config resolution is unit-tested;
// the localStorage persistence and the media-query readers are thin env
// wrappers, browser-verified (the project boundary — like isMutedInitially).

import { describe, expect, it } from 'vitest'
import { resolveCrt, type CrtConfig } from './settings'

const ALL_OFF: CrtConfig = {
  scanlines: false,
  vignette: false,
  chromatic: false,
  bloom: false,
  flicker: false,
  noise: false,
}

describe('resolveCrt (phase 8 CP1)', () => {
  it('is entirely off when the user disabled CRT', () => {
    expect(resolveCrt({ enabled: false, mobile: false, reducedMotion: false })).toEqual(ALL_OFF)
    // …even on desktop with motion allowed.
    expect(resolveCrt({ enabled: false, mobile: true, reducedMotion: true })).toEqual(ALL_OFF)
  })

  it('desktop full mode with motion: every effect on', () => {
    expect(resolveCrt({ enabled: true, mobile: false, reducedMotion: false })).toEqual({
      scanlines: true,
      vignette: true,
      chromatic: true,
      bloom: true,
      flicker: true,
      noise: true,
    })
  })

  it('mobile defaults to LITE: static scanlines + vignette only (no GPU filter, no motion)', () => {
    expect(resolveCrt({ enabled: true, mobile: true, reducedMotion: false })).toEqual({
      scanlines: true,
      vignette: true,
      chromatic: false,
      bloom: false,
      flicker: false,
      noise: false,
    })
  })

  it('reduced motion keeps the STATIC look but kills flicker and noise (a11y)', () => {
    const cfg = resolveCrt({ enabled: true, mobile: false, reducedMotion: true })
    // Static effects survive…
    expect(cfg.scanlines).toBe(true)
    expect(cfg.vignette).toBe(true)
    expect(cfg.chromatic).toBe(true)
    expect(cfg.bloom).toBe(true)
    // …the moving ones do not.
    expect(cfg.flicker).toBe(false)
    expect(cfg.noise).toBe(false)
  })

  it('reduced motion on mobile is still lite (no new effects appear)', () => {
    expect(resolveCrt({ enabled: true, mobile: true, reducedMotion: true })).toEqual({
      scanlines: true,
      vignette: true,
      chromatic: false,
      bloom: false,
      flicker: false,
      noise: false,
    })
  })
})
