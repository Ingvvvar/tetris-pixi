// Pure end-of-game stat derivation (phase 9) — OUTSIDE core, display-only.
// Everything is derived from the deterministic integer tickCount; the float
// TICK_MS is deliberately avoided so the displayed time cannot drift a last
// digit (6 ticks = exactly 0.1 s at 60 Hz → integer math throughout).

import { LOGIC_HZ } from './core/constants'

/** Ticks per tenth of a second at 60 Hz (6). Exact — keeps formatTime integer. */
const TICKS_PER_TENTH = LOGIC_HZ / 10

/** Pieces per second, guarded so zero/negative time yields 0 (no divide-by-zero). */
export function pps(piecesPlaced: number, timeTicks: number): number {
  if (timeTicks <= 0) return 0
  const seconds = timeTicks / LOGIC_HZ
  return piecesPlaced / seconds
}

/** MM:SS.d from a tick count, floored to the tenth. Integer math, no float TICK_MS. */
export function formatTime(timeTicks: number): string {
  const totalTenths = Math.floor(Math.max(0, timeTicks) / TICKS_PER_TENTH)
  const tenths = totalTenths % 10
  const totalSeconds = Math.floor(totalTenths / 10)
  const seconds = totalSeconds % 60
  const minutes = Math.floor(totalSeconds / 60)
  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`
}
