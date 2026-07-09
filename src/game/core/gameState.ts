// Core game state (CLAUDE.md rule 1): pure logic, no Pixi/React/DOM.
// Phase 1 scaffold: tick counting + PRNG state; grows in phases 2-4.

import { DEFAULT_SEED } from './constants'

/** Extended to the full menu/playing/paused/gameover machine in phase 6. */
export type GameStatus = 'playing'

/** Events emitted by a tick; the discriminated union grows in later phases. */
export type TickEvent = { type: 'statusChanged'; status: GameStatus }

export interface GameState {
  status: GameStatus
  tickCount: number
  /** Seeded PRNG state — the only source of randomness in core. */
  rngState: number
}

export function createGame(seed: number = DEFAULT_SEED): GameState {
  return { status: 'playing', tickCount: 0, rngState: seed }
}

/** Advances one 60 Hz logic tick. Mutates the state; returns emitted events. */
export function tickGame(game: GameState): TickEvent[] {
  game.tickCount++
  return []
}
