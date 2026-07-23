// Game modes (phase 9) — pure metadata + tick-derived timer helpers. Kept in
// core (a mode changes GameState: completion condition and what counts as the
// result), but deliberately dependency-free: these helpers take primitives
// (mode, tickCount), NOT GameState, so there is no import cycle with gameState.
// RECORDS live OUTSIDE core (records.ts) — this module knows nothing about them.

import { TICK_MS, ULTRA_LIMIT_TICKS } from './constants'

export type GameMode = 'marathon' | 'sprint' | 'ultra'

/** Marathon first — it is the default. Order drives the menu (phase 9 CP3). */
export const GAME_MODES: readonly GameMode[] = ['marathon', 'sprint', 'ultra']

/**
 * Display time (ms) for a tick count. DERIVED, never stored: the deterministic
 * source of truth is the integer tickCount; ms (a float, since TICK_MS = 1000/60
 * is not exact in float64) is only ever shown, never compared for records.
 */
export function elapsedMs(tickCount: number): number {
  return tickCount * TICK_MS
}

/** Ultra countdown in ticks (0 for the other modes), clamped at 0. */
export function remainingTicks(mode: GameMode, tickCount: number): number {
  if (mode !== 'ultra') return 0
  return Math.max(0, ULTRA_LIMIT_TICKS - tickCount)
}
