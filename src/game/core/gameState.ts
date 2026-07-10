// Core game state (CLAUDE.md rule 1): pure logic, no Pixi/React/DOM.
// Phase 3 CP1: commands, movement, integer gravity, soft/hard drop.
// SRS rotation is CP2, lock delay is CP3, hold/queue are CP4.

import { refillBag } from './bag'
import { canPlace, createBoard, lockPiece } from './board'
import type { Board } from './board'
import {
  DEFAULT_SEED,
  GRAVITY_LEVEL1_TICKS_PER_ROW,
  LOCK_DELAY_TICKS,
  MAX_LOCK_RESETS,
  SOFT_DROP_FACTOR,
  SPAWN_COL,
  SPAWN_TOP_ROW,
} from './constants'
import { PIECES } from './pieces'
import type { PieceId, RotationState } from './pieces'
import { tryRotate } from './srs'

/** Extended to the full menu/playing/paused/gameover machine in phase 6. */
export type GameStatus = 'playing' | 'gameover'

/**
 * Input commands consumed by the tick (SPEC §9): core never sees keys or
 * gestures. DAS/ARR lives in the phase 5 input layer, which will EMIT
 * repeated move commands; in phase 3 commands come from tests and the
 * dev debug hook only.
 */
export type Command =
  | 'moveLeft'
  | 'moveRight'
  | 'rotateCW'
  | 'rotateCCW'
  | 'softDropOn'
  | 'softDropOff'
  | 'hardDrop'
  | 'hold'

/** Events emitted by state changes; the discriminated union grows in later phases. */
export type TickEvent =
  | { type: 'statusChanged'; status: GameStatus }
  | { type: 'pieceSpawned'; pieceId: PieceId }
  | { type: 'pieceLocked'; pieceId: PieceId }
  | { type: 'hardDropped'; rows: number }
  | { type: 'gameOver'; reason: 'blockOut' }

export interface ActivePiece {
  pieceId: PieceId
  rotation: RotationState
  /** Bbox bottom-left corner, board coordinates (row 0 = bottom). */
  col: number
  row: number
  /**
   * Lock-delay ticks remaining; null until first armed. Persists (paused)
   * while airborne. Convention (PROGRESS.md): the arming tick does not
   * decrement, so an untouched grounded piece locks on tick G+30.
   */
  lockTimer: number | null
  /** Move resets consumed (cap MAX_LOCK_RESETS); refilled only by lowestRow. */
  lockResets: number
  /**
   * Lowest occupied cell row reached by DESCENT (gravity/soft drop) only —
   * rotations and kicks never update it (SPEC §6 "свободно падает").
   */
  lowestRow: number
  /** Grounded as of the last lock step — detects airborne→grounded arming. */
  grounded: boolean
}

function minCellY(pieceId: PieceId, rotation: RotationState): number {
  let min = Infinity
  for (const [, y] of PIECES[pieceId].cells[rotation]) {
    if (y < min) min = y
  }
  return min
}

/** A fresh active piece with pristine lock-delay state (used by spawns and tests). */
export function makeActivePiece(
  pieceId: PieceId,
  rotation: RotationState,
  col: number,
  row: number,
): ActivePiece {
  return {
    pieceId,
    rotation,
    col,
    row,
    lockTimer: null,
    lockResets: 0,
    lowestRow: row + minCellY(pieceId, rotation),
    grounded: false,
  }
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
  /** Held soft-drop state (softDropOn/softDropOff commands); survives spawns. */
  softDropping: boolean
  /**
   * Integer gravity accumulator: +1 unit per tick (×SOFT_DROP_FACTOR while
   * soft-dropping); one row per GRAVITY_LEVEL1_TICKS_PER_ROW units. Reset on
   * every spawn and whenever the descent is blocked — resting must never
   * bank a backlog that would teleport the piece off a ledge.
   */
  gravityAcc: number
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
    softDropping: false,
    gravityAcc: 0,
  }
  // The first spawn's event is dropped: nothing subscribes before createGame
  // returns; the render reads the state directly.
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
  game.active = makeActivePiece(pieceId, spawnRotation, col, row)
  game.gravityAcc = 0
  return [{ type: 'pieceSpawned', pieceId }]
}

/**
 * Writes the active piece into the stack and spawns the next one. Reachable
 * from the hardDrop command, tests and the dev debug hook; CP3 adds the
 * gravity path (lock delay expiry).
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
  return [{ type: 'pieceLocked', pieceId }, ...spawnPiece(game)]
}

/**
 * The landing row of the active piece (its hard-drop position). Pure and
 * derived (SPEC §4): never stored in the state; the ghost render (CP4) and
 * hardDrop both use it.
 */
export function dropRow(game: GameState): number {
  const active = game.active
  if (!active) {
    throw new Error('dropRow: no active piece')
  }
  let row = active.row
  while (canPlace(game.board, active.pieceId, active.rotation, active.col, row - 1)) {
    row--
  }
  return row
}

function tryMove(game: GameState, dx: number): boolean {
  const active = game.active
  if (!active) return false
  // Judged by cells only: anchors may legally sit outside the field
  // (e.g. vertical I hugging the left wall at anchor col −2) — never clamp.
  if (!canPlace(game.board, active.pieceId, active.rotation, active.col + dx, active.row)) {
    return false
  }
  active.col += dx
  return true
}

/** Command outcome: a mid-tick spawn (or game over) aborts the rest of the tick. */
type CommandOutcome = 'continue' | 'abortTick'

/** Per-tick context: whether the lock timer was (re)armed during this tick. */
interface TickContext {
  timerArmed: boolean
}

function isGroundedNow(game: GameState): boolean {
  const active = game.active
  if (!active) return false
  return !canPlace(game.board, active.pieceId, active.rotation, active.col, active.row - 1)
}

/**
 * Move reset (SPEC §6): a successful move/rotate of a GROUNDED piece re-arms
 * the timer, spending one of the 15 resets. Airborne moves are free; after
 * exhaustion nothing re-arms (anti-stall) until lowestRow refills the budget.
 */
function noteMoveReset(game: GameState, groundedBefore: boolean, ctx: TickContext): void {
  const active = game.active
  if (!active || !groundedBefore) return
  if (active.lockResets >= MAX_LOCK_RESETS) return
  active.lockTimer = LOCK_DELAY_TICKS
  active.lockResets++
  ctx.timerArmed = true
}

function applyCommand(
  game: GameState,
  command: Command,
  events: TickEvent[],
  ctx: TickContext,
): CommandOutcome {
  switch (command) {
    case 'moveLeft':
    case 'moveRight': {
      const groundedBefore = isGroundedNow(game)
      if (tryMove(game, command === 'moveLeft' ? -1 : 1)) {
        noteMoveReset(game, groundedBefore, ctx)
      }
      return 'continue'
    }
    case 'softDropOn':
      game.softDropping = true
      return 'continue'
    case 'softDropOff':
      game.softDropping = false
      return 'continue'
    case 'hardDrop': {
      const active = game.active
      if (!active) return 'continue'
      const targetRow = dropRow(game)
      events.push({ type: 'hardDropped', rows: active.row - targetRow })
      active.row = targetRow
      // Immediate lock, bypassing lock delay (SPEC §6).
      events.push(...lockActivePiece(game))
      return 'abortTick'
    }
    case 'rotateCW':
    case 'rotateCCW': {
      const active = game.active
      if (!active) return 'continue'
      const groundedBefore = isGroundedNow(game)
      const result = tryRotate(
        game.board,
        active.pieceId,
        active.rotation,
        active.col,
        active.row,
        command === 'rotateCW' ? 'cw' : 'ccw',
      )
      if (result) {
        active.rotation = result.rotation
        active.col = result.col
        active.row = result.row
        noteMoveReset(game, groundedBefore, ctx)
      }
      return 'continue'
    }
    case 'hold':
      // Hold lands in CP4.
      return 'continue'
  }
}

function applyGravity(game: GameState): void {
  const active = game.active
  if (!active) return
  game.gravityAcc += game.softDropping ? SOFT_DROP_FACTOR : 1
  // Row-by-row with a collision check per row (SPEC §4); multiple rows per
  // tick are legal under the high gravity of phase 4.
  while (game.gravityAcc >= GRAVITY_LEVEL1_TICKS_PER_ROW) {
    if (!canPlace(game.board, active.pieceId, active.rotation, active.col, active.row - 1)) {
      game.gravityAcc = 0
      return
    }
    active.row--
    game.gravityAcc -= GRAVITY_LEVEL1_TICKS_PER_ROW
    // Refill check (SPEC §6): only an honest DESCENT below the recorded
    // minimum restores the reset budget; rotations/kicks never reach here.
    const minRow = active.row + minCellY(active.pieceId, active.rotation)
    if (minRow < active.lowestRow) {
      active.lowestRow = minRow
      active.lockResets = 0
    }
  }
}

/**
 * Lock step, after gravity. Timer rules (pinned by timeline tests):
 * - active only while grounded; paused (value kept) while airborne;
 * - airborne→grounded transition re-arms to 30 IF resets remain — after
 *   exhaustion the paused remainder resumes instead (anti-stall);
 * - no decrement on the tick the timer was (re)armed;
 * - reaching 0 locks immediately and spawns the next piece.
 */
function applyLockStep(game: GameState, ctx: TickContext, events: TickEvent[]): void {
  const active = game.active
  if (!active) return
  if (!isGroundedNow(game)) {
    active.grounded = false
    return
  }
  const justGrounded = !active.grounded
  active.grounded = true
  if (justGrounded && active.lockResets < MAX_LOCK_RESETS) {
    active.lockTimer = LOCK_DELAY_TICKS
    return
  }
  if (active.lockTimer === null) {
    // Unreachable in real flow (grounding with resets left arms above);
    // hand-poked states land here — arm rather than decrement null.
    active.lockTimer = LOCK_DELAY_TICKS
    return
  }
  if (ctx.timerArmed) return
  active.lockTimer--
  if (active.lockTimer <= 0) {
    events.push(...lockActivePiece(game))
  }
}

/**
 * Advances one 60 Hz logic tick. Pipeline (fixed order): commands in array
 * order, then gravity; the CP3 lock step slots in after gravity. Any spawn
 * or game over mid-tick aborts the remainder — leftover commands are
 * dropped (a fresh piece must not inherit the old piece's input tail) and
 * the fresh piece feels gravity starting from the NEXT tick (documented
 * 1-tick deviation from SPEC §2).
 */
export function tickGame(game: GameState, commands: readonly Command[]): TickEvent[] {
  // Full freeze after game over: the render loop keeps calling, nothing moves.
  if (game.status !== 'playing') return []
  game.tickCount++
  const events: TickEvent[] = []
  const ctx: TickContext = { timerArmed: false }
  for (const command of commands) {
    if (applyCommand(game, command, events, ctx) === 'abortTick') {
      return events
    }
  }
  applyGravity(game)
  applyLockStep(game, ctx, events)
  return events
}
