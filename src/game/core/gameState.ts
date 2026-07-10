// Core game state (CLAUDE.md rule 1): pure logic, no Pixi/React/DOM.
// Phase 2: board, 7-bag, spawn, block out. Movement and gravity are phase 3.

import { refillBag } from './bag'
import { canPlace, createBoard, lockPiece } from './board'
import type { Board } from './board'
import { DEFAULT_SEED, SPAWN_COL, SPAWN_TOP_ROW } from './constants'
import { PIECES } from './pieces'
import type { PieceId, RotationState } from './pieces'

/** Extended to the full menu/playing/paused/gameover machine in phase 6. */
export type GameStatus = 'playing' | 'gameover'

/** Events emitted by state changes; the discriminated union grows in later phases. */
export type TickEvent =
  | { type: 'statusChanged'; status: GameStatus }
  | { type: 'pieceSpawned'; pieceId: PieceId }
  | { type: 'gameOver'; reason: 'blockOut' }

export interface ActivePiece {
  pieceId: PieceId
  rotation: RotationState
  /** Bbox bottom-left corner, board coordinates (row 0 = bottom). */
  col: number
  row: number
}

export interface GameState {
  status: GameStatus
  tickCount: number
  /** Seeded PRNG state — the only source of randomness in core. */
  rngState: number
  board: Board
  active: ActivePiece | null
  /** Remaining pieces of the current 7-bag, drawn from index 0. */
  bag: PieceId[]
}

/** Spawn anchor (SPEC §2): bbox left edge at column 3, top row at row 21. */
export function spawnAnchor(pieceId: PieceId): { col: number; row: number } {
  return { col: SPAWN_COL, row: SPAWN_TOP_ROW - (PIECES[pieceId].size - 1) }
}

export function createGame(seed: number = DEFAULT_SEED): GameState {
  const game: GameState = {
    status: 'playing',
    tickCount: 0,
    rngState: seed,
    board: createBoard(),
    active: null,
    bag: [],
  }
  // The first spawn's event is dropped: nothing subscribes before createGame
  // returns; the phase 2 render reads the state directly.
  spawnPiece(game)
  return game
}

/**
 * Draws the next piece from the bag (refilling it when empty) and places it
 * at the spawn anchor. Block out (SPEC §8): if the spawn overlaps the stack,
 * the game ends, the board stays untouched and the piece is not consumed.
 */
export function spawnPiece(game: GameState): TickEvent[] {
  if (game.status !== 'playing') {
    // The post-game-over freeze is an invariant: even a stray spawn call
    // must not touch the bag or the rng state.
    throw new Error('spawnPiece: game is over')
  }
  if (game.active) {
    throw new Error('spawnPiece: a piece is already active')
  }
  if (game.bag.length === 0) {
    const refill = refillBag(game.rngState)
    game.rngState = refill.state
    game.bag = refill.bag
  }
  const pieceId = game.bag[0]
  const spawnRotation: RotationState = 0
  const { col, row } = spawnAnchor(pieceId)
  if (!canPlace(game.board, pieceId, spawnRotation, col, row)) {
    game.status = 'gameover'
    game.active = null
    return [{ type: 'gameOver', reason: 'blockOut' }]
  }
  game.bag.shift()
  game.active = { pieceId, rotation: spawnRotation, col, row }
  return [{ type: 'pieceSpawned', pieceId }]
}

/**
 * Writes the active piece into the stack and spawns the next one. In phase 2
 * pieces never move, so this is reachable only from tests and the dev debug
 * hook; phases 3-4 wire it to gravity, lock delay and hard drop.
 */
export function lockActivePiece(game: GameState): TickEvent[] {
  if (game.status !== 'playing') {
    throw new Error('lockActivePiece: game is over')
  }
  if (!game.active) {
    throw new Error('lockActivePiece: no active piece')
  }
  const { pieceId, rotation, col, row } = game.active
  lockPiece(game.board, pieceId, rotation, col, row)
  game.active = null
  return spawnPiece(game)
}

/** Advances one 60 Hz logic tick. Mutates the state; returns emitted events. */
export function tickGame(game: GameState): TickEvent[] {
  // Full freeze after game over: the render loop keeps calling, nothing moves.
  if (game.status !== 'playing') return []
  game.tickCount++
  return []
}
