// Game modes (phase 9) — pure metadata + tick-derived timer helpers. Kept in
// core (a mode changes GameState: completion condition and what counts as the
// result), but deliberately dependency-free: these helpers take primitives
// (mode, tickCount), NOT GameState, so there is no import cycle with gameState.
// RECORDS live OUTSIDE core (records.ts) — this module knows nothing about them.

import { ULTRA_LIMIT_TICKS } from './constants'

export type GameMode = 'marathon' | 'sprint' | 'ultra'

/** Marathon first — it is the default. Order drives the menu (phase 9 CP3). */
export const GAME_MODES: readonly GameMode[] = ['marathon', 'sprint', 'ultra']

// NOTE: there is deliberately no tick→ms helper here. Display time is formatted
// by stats.formatTime() with INTEGER tick math (6 ticks = 0.1 s); a float ms
// value has no consumer, and reintroducing one would invite float comparison
// where the deterministic source of truth is the integer tickCount.

/** Ultra countdown in ticks (0 for the other modes), clamped at 0. */
export function remainingTicks(mode: GameMode, tickCount: number): number {
  if (mode !== 'ultra') return 0
  return Math.max(0, ULTRA_LIMIT_TICKS - tickCount)
}
