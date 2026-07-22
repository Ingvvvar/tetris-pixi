// Feel/CRT settings hub (phase 8). Pure config resolution + thin env wrappers
// (localStorage persistence, media-query readers). NOT core — imported by the
// render/UI layers only; it never feeds core, so determinism is untouched.

/** Which CRT effects are active this session (pure derivation, unit-tested). */
export interface CrtConfig {
  scanlines: boolean
  vignette: boolean
  chromatic: boolean
  bloom: boolean
  flicker: boolean
  noise: boolean
}

const CRT_ALL_OFF: CrtConfig = {
  scanlines: false,
  vignette: false,
  chromatic: false,
  bloom: false,
  flicker: false,
  noise: false,
}

/**
 * Resolves the effective CRT effects from the user toggle, the device class and
 * the reduced-motion preference (phase 8 CP1):
 * - disabled → nothing;
 * - mobile → LITE (static scanlines + vignette only — no GPU stage filter, no
 *   motion, for the mobile GPU/battery budget);
 * - desktop → FULL, with the GPU filter (chromatic + bloom) and the MOVING
 *   effects (flicker, noise) — the latter suppressed under reduced motion,
 *   while the static scanlines/vignette/chromatic/bloom stay.
 */
export function resolveCrt(opts: {
  enabled: boolean
  mobile: boolean
  reducedMotion: boolean
}): CrtConfig {
  if (!opts.enabled) return { ...CRT_ALL_OFF }
  const full = !opts.mobile
  return {
    scanlines: true,
    vignette: true,
    chromatic: full,
    bloom: full,
    flicker: full && !opts.reducedMotion,
    noise: full && !opts.reducedMotion,
  }
}

const CRT_STORAGE_KEY = 'tetris-crt'

/** CRT is ON by default (opt-out); a stored '0' disables it. */
export function loadCrtEnabled(): boolean {
  try {
    return localStorage.getItem(CRT_STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

export function saveCrtEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(CRT_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // storage unavailable: the toggle still applies for this session
  }
}

/** True when the OS asks for reduced motion (a11y / weak devices, phase 8). */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * Coarse mobile heuristic (touch-primary, no fine pointer) — drives the CRT
 * LITE default. Errs toward desktop when the query is unavailable.
 */
export function isMobileDevice(): boolean {
  try {
    return window.matchMedia('(pointer: coarse)').matches
  } catch {
    return false
  }
}
