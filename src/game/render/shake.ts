// Screen-shake state (phase 7 CP3, Tetris clears). Pure & unit-tested.
// The renderer applies it strictly as base+offset — never `+=` — so the
// hard contract is exactness: inactive ⇒ offsets are EXACTLY 0 (no float
// residue may displace the well). Timings are effect-local constants.

export const SHAKE_MS = 300
export const SHAKE_AMPLITUDE_PX = 3

export interface Shake {
  /**
   * (Re)start the shake; jitters immediately (pre-update render). An optional
   * `amplitude` overrides the constructor default for THIS shake — a light
   * hard-drop bump vs a full Tetris shake (phase 8 CP2).
   */
  trigger(amplitude?: number): void
  update(deltaMs: number): void
  readonly offsetX: number
  readonly offsetY: number
  readonly active: boolean
  reset(): void
}

export function createShake(
  durationMs = SHAKE_MS,
  amplitudePx = SHAKE_AMPLITUDE_PX,
  rng: () => number = Math.random,
): Shake {
  let elapsedMs = 0
  let active = false
  let offsetX = 0
  let offsetY = 0
  let currentAmplitude = amplitudePx // set per trigger (light vs full)

  /** amplitude × (1 − p) × rand[−1, 1], x then y (the test-pinned draw order). */
  const jitter = (): void => {
    const amp = currentAmplitude * (1 - elapsedMs / durationMs)
    offsetX = amp * (rng() * 2 - 1)
    offsetY = amp * (rng() * 2 - 1)
  }

  const settle = (): void => {
    active = false
    offsetX = 0
    offsetY = 0
  }

  return {
    trigger(amplitude = amplitudePx) {
      active = true
      elapsedMs = 0
      currentAmplitude = amplitude
      jitter()
    },

    update(deltaMs) {
      if (!active || deltaMs <= 0) return
      elapsedMs += deltaMs
      if (elapsedMs >= durationMs) settle()
      else jitter()
    },

    get offsetX() {
      return offsetX
    },
    get offsetY() {
      return offsetY
    },
    get active() {
      return active
    },

    reset: settle,
  }
}
