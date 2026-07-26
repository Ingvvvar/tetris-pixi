// Core game state (CLAUDE.md rule 1): pure logic, no Pixi/React/DOM.
// Phase 3 CP1: commands, movement, integer gravity, soft/hard drop.
// SRS rotation is CP2, lock delay is CP3, hold/queue are CP4.

import { refillBag } from './bag'
import {
  canPlace,
  clearFullLines,
  createBoard,
  findFullRows,
  getCell,
  lockPiece,
  pieceCells,
} from './board'
import type { Board } from './board'
import {
  BOARD_COLS,
  DEFAULT_SEED,
  GRAVITY_UNITS_PER_ROW,
  HARD_DROP_POINTS_PER_ROW,
  LOCK_DELAY_TICKS,
  MAX_LOCK_RESETS,
  QUEUE_LENGTH,
  SOFT_DROP_FACTOR,
  SOFT_DROP_POINTS_PER_ROW,
  SPAWN_COL,
  SPAWN_TOP_ROW,
  SPRINT_TARGET_LINES,
  ULTRA_LIMIT_TICKS,
  VISIBLE_ROWS,
} from './constants'
import type { GameMode } from './modes'
import { gravityUnitsPerTick } from './gravity'
import {
  comboScore,
  isDifficultClear,
  levelForLines,
  lineClearScore,
  tSpinNoLineScore,
} from './scoring'
import { isPieceId, PIECES } from './pieces'
import type { PieceId, RotationState } from './pieces'
import { tryRotate } from './srs'
import { detectSpin } from './tspin'

/**
 * Session statuses. Deliberately WITHOUT 'menu': in the menu no session
 * exists (the orchestrator models it as `session === null`); the full UI
 * phase lives in machine.ts as GamePhase = 'menu' | GameStatus.
 */
export type GameStatus = 'playing' | 'paused' | 'gameover'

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

/**
 * softDropOn/Off are STATE commands: each mirrors whether the key/finger is
 * currently down, so the two halves must always travel together. Every other
 * command is a one-shot that acts once and is done.
 *
 * This distinction is load-bearing in two places that must agree, which is why
 * the predicate lives here (with the vocabulary itself) rather than in either
 * consumer: `machine.filterCommandsOnPause` keeps the pair across a pause, and
 * `tickGame` replays the pair when a mid-batch abort discards the rest of the
 * input. Dropping either half desyncs `softDropping` from the physical key —
 * On-only through leaves the stack falling at ×20 with nothing held.
 */
export function isSoftDropStateCommand(command: Command): boolean {
  return command === 'softDropOn' || command === 'softDropOff'
}

/**
 * Events emitted by state changes. Since phase 7 they are the ONLY channel
 * feeding audio/effects (CLAUDE.md rule 1: core stays pure, subscribers
 * react); payloads are fresh plain data — never live views into the state.
 */
export type TickEvent =
  | { type: 'statusChanged'; status: GameStatus }
  | { type: 'pieceSpawned'; pieceId: PieceId }
  | { type: 'pieceLocked'; pieceId: PieceId; cells: Array<[number, number]> }
  | { type: 'pieceHeld'; pieceId: PieceId }
  | { type: 'pieceMoved'; dir: -1 | 1 }
  | { type: 'pieceRotated'; rotation: RotationState }
  | { type: 'hardDropped'; rows: number }
  /** ONE aggregate per tick (multi-row under high gravity), soft drop only. */
  | { type: 'softDropped'; rows: number }
  | {
      type: 'linesCleared'
      rows: number[]
      tetris: boolean
      b2bBonus: boolean
      /** Contents of the cleared rows BEFORE the shift, aligned with rows. */
      cellColors: PieceId[][]
    }
  | { type: 'levelChanged'; level: number }
  /** T-spin detected at lock (SPEC §12); `lines` is how many it cleared (0+). */
  | { type: 'tSpin'; variant: 'mini' | 'full'; lines: number }
  /** Combo chain length (SPEC §7); emitted only for a real combo (count ≥ 1). */
  | { type: 'combo'; count: number }
  /**
   * Session end (phase 9). Failures: 'blockOut' / 'lockOut' (top-out). Mode
   * successes: 'complete' (Sprint reached the line target) / 'timeUp' (Ultra
   * time ran out). The Game Over screen frames success vs a failed attempt.
   */
  | { type: 'gameOver'; reason: 'blockOut' | 'lockOut' | 'complete' | 'timeUp' }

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
  /**
   * T-spin tracking (SPEC §12): whether the last successful action was a
   * rotation (set by rotate, cleared by a move or a gravity/soft-drop descent;
   * a hard drop preserves it — it is the lock action, not a movement).
   */
  lastActionRotation: boolean
  /** 1-based kick index of that rotation (srs.ts); test 5 promotes mini→full. */
  lastKickTest: number | null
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
    lastActionRotation: false,
    lastKickTest: null,
  }
}

export interface GameState {
  status: GameStatus
  /** Game mode (phase 9): drives the completion condition below. */
  mode: GameMode
  tickCount: number
  /** Seeded PRNG state — the only source of randomness in core. */
  rngState: number
  board: Board
  active: ActivePiece | null
  /** Remaining pieces of the current 7-bag; feeds the preview queue. */
  bag: PieceId[]
  /** Preview queue (SPEC §3): always exactly QUEUE_LENGTH pieces. */
  queue: PieceId[]
  /** Hold slot; swapped pieces respawn in spawn orientation at the anchor. */
  hold: PieceId | null
  /** One hold per piece (SPEC §3): set by hold, cleared by every lock. */
  holdUsed: boolean
  /** Total score (SPEC §7). */
  score: number
  /** Total lines cleared — drives the level. */
  lines: number
  /** Level: floor(lines/10)+1, unbounded; gravity clamps it at 20 (SPEC §4). */
  level: number
  /** True once a difficult clear (Tetris/T-spin) sets up a back-to-back chain (SPEC §7). */
  backToBack: boolean
  /**
   * Combo counter (SPEC §7): −1 outside a chain, incremented per consecutive
   * line-clearing lock, reset to −1 by any lock that clears nothing. The bonus
   * is 50 × combo × level, so the first clear (combo 0) scores no bonus.
   */
  combo: number
  /** Held soft-drop state (softDropOn/softDropOff commands); survives spawns. */
  softDropping: boolean
  /**
   * Integer gravity accumulator: +1 unit per tick (×SOFT_DROP_FACTOR while
   * soft-dropping); one row per GRAVITY_LEVEL1_TICKS_PER_ROW units. Reset on
   * every spawn and whenever the descent is blocked — resting must never
   * bank a backlog that would teleport the piece off a ledge.
   */
  gravityAcc: number
  // --- End-of-game stats (phase 9): pure counters, incremented in core so they
  // are deterministic and ride structuredClone. Drive the Game Over screen. ---
  /** Total pieces locked — feeds PPS on the stats screen. */
  piecesPlaced: number
  /** Number of 4-line clears. */
  tetrisCount: number
  /** Number of T-spins (any variant, including 0-line). */
  tspinCount: number
  /** Highest combo counter reached this game (0 if never chained). */
  maxCombo: number
}

/** Spawn anchor (SPEC §2): bbox left edge at column 3, top row at row 21. */
export function spawnAnchor(pieceId: PieceId): { col: number; row: number } {
  return { col: SPAWN_COL, row: SPAWN_TOP_ROW - (PIECES[pieceId].size - 1) }
}

export function createGame(seed: number = DEFAULT_SEED, mode: GameMode = 'marathon'): GameState {
  const game: GameState = {
    status: 'playing',
    mode,
    tickCount: 0,
    rngState: seed,
    board: createBoard(),
    active: null,
    bag: [],
    queue: [],
    hold: null,
    holdUsed: false,
    score: 0,
    lines: 0,
    level: 1,
    backToBack: false,
    combo: -1,
    softDropping: false,
    gravityAcc: 0,
    piecesPlaced: 0,
    tetrisCount: 0,
    tspinCount: 0,
    maxCombo: 0,
  }
  // The first spawn's event is dropped: nothing subscribes before createGame
  // returns; the render reads the state directly.
  spawnPiece(game)
  return game
}

/** Tops the preview queue up to QUEUE_LENGTH from the bag (refilling it). */
function fillQueue(game: GameState): void {
  while (game.queue.length < QUEUE_LENGTH) {
    if (game.bag.length === 0) {
      const refill = refillBag(game.rngState)
      game.rngState = refill.state
      game.bag = refill.bag
    }
    const next = game.bag.shift()
    if (next !== undefined) game.queue.push(next)
  }
}

/**
 * Places the GIVEN piece at its spawn anchor — the single spawn path shared
 * by queue spawns and hold swaps. Block out (SPEC §8): the game ends, the
 * board stays untouched; the caller must not have consumed anything yet.
 */
function spawnGivenPiece(game: GameState, pieceId: PieceId): TickEvent[] {
  const spawnRotation: RotationState = 0
  const { col, row } = spawnAnchor(pieceId)
  if (!canPlace(game.board, pieceId, spawnRotation, col, row)) {
    game.status = 'gameover'
    game.active = null
    return [{ type: 'gameOver', reason: 'blockOut' }]
  }
  game.active = makeActivePiece(pieceId, spawnRotation, col, row)
  game.gravityAcc = 0
  return [{ type: 'pieceSpawned', pieceId }]
}

/**
 * Spawns the next piece from the preview queue (peek before consume: on
 * block out neither the queue nor the bag advances).
 */
export function spawnPiece(game: GameState): TickEvent[] {
  if (game.status !== 'playing') {
    // The non-playing freeze (game over AND pause) is an invariant: even a
    // stray spawn call must not touch the queue, the bag or the rng state.
    throw new Error(`spawnPiece: session is not playing (status=${game.status})`)
  }
  if (game.active) {
    throw new Error('spawnPiece: a piece is already active')
  }
  // No-op in normal flow (the queue is kept full); fills it at createGame.
  fillQueue(game)
  const events = spawnGivenPiece(game, game.queue[0])
  if (game.status === 'playing') {
    game.queue.shift()
    fillQueue(game)
  }
  return events
}

/**
 * Writes the active piece into the stack and spawns the next one. Reachable
 * from the hardDrop command, tests and the dev debug hook; CP3 adds the
 * gravity path (lock delay expiry).
 */
export function lockActivePiece(game: GameState): TickEvent[] {
  if (game.status !== 'playing') {
    throw new Error(`lockActivePiece: session is not playing (status=${game.status})`)
  }
  if (!game.active) {
    throw new Error('lockActivePiece: no active piece')
  }
  const { pieceId, rotation, col, row, lastActionRotation, lastKickTest } = game.active
  // T-spin (SPEC §12): classified on the pre-lock board (the corners are the
  // T's empty diagonals, so locking the piece would not change the count, but
  // reading before lockPiece keeps the detection independent of the write).
  const spin = detectSpin(game.board, pieceId, rotation, col, row, lastActionRotation, lastKickTest)
  // Fresh plain arrays for the event payload (phase 7 effects need the
  // locked cells; pieceCells maps a new array per call — no aliasing).
  const cells = pieceCells(pieceId, rotation, col, row).map(
    ([c, r]): [number, number] => [c, r],
  )
  lockPiece(game.board, pieceId, rotation, col, row)
  game.active = null
  game.holdUsed = false // one hold per piece: the budget renews on lock
  game.piecesPlaced++ // phase 9 stat (PPS): every lock counts
  const events: TickEvent[] = [{ type: 'pieceLocked', pieceId, cells }]

  // Lock out (SPEC §8): judged on the ORIGINAL locked cells, BEFORE the clear
  // shifts anything down. Entirely above the visible zone ⟺ min cell row >= 20.
  const lockedOut = row + minCellY(pieceId, rotation) >= VISIBLE_ROWS

  // Snapshot the full rows' contents BEFORE the clear shifts the board:
  // linesCleared.cellColors drives the phase-7 shard colors. findFullRows is
  // the same detection authority clearFullLines uses internally.
  const fullRows = findFullRows(game.board)
  const cellColors = fullRows.map((fullRow) => {
    const colors: PieceId[] = []
    for (let c = 0; c < BOARD_COLS; c++) {
      const id = getCell(game.board, c, fullRow)
      if (!isPieceId(id)) {
        // Unreachable: a FULL row holds piece ids only — fail loudly, not 0s.
        throw new Error(`linesCleared snapshot: cell (${c}, ${fullRow}) is empty`)
      }
      colors.push(id)
    }
    return colors
  })

  // Clear full rows, score with the PRE-increment level, THEN advance the level.
  const cleared = clearFullLines(game.board)
  if (cleared.length > 0) {
    // `tetris` is the geometric fact (4 lines) for the event; `difficult` is the
    // B2B category (Tetris OR any T-spin line clear, SPEC §12) — kept separate
    // so linesCleared.tetris stays "is it a Tetris", not "is it difficult".
    const isTetris = cleared.length === 4
    const difficult = isDifficultClear(cleared.length, spin)
    const b2bBonus = difficult && game.backToBack
    game.score += lineClearScore(cleared.length, game.level, game.backToBack, spin)
    game.combo++
    if (game.combo > game.maxCombo) game.maxCombo = game.combo // phase 9 stat
    if (isTetris) game.tetrisCount++ // phase 9 stat
    game.score += comboScore(game.combo, game.level)
    game.backToBack = difficult // a difficult clear arms B2B; a normal one breaks it
    game.lines += cleared.length
    const newLevel = levelForLines(game.lines)
    const leveledUp = newLevel !== game.level
    game.level = newLevel
    events.push({ type: 'linesCleared', rows: cleared, tetris: isTetris, b2bBonus, cellColors })
    if (leveledUp) events.push({ type: 'levelChanged', level: newLevel })
    if (game.combo >= 1) events.push({ type: 'combo', count: game.combo })
  } else {
    // A lock that clears nothing breaks the combo (even a T-spin). A 0-line
    // T-spin still scores its points and leaves the B2B chain untouched.
    game.combo = -1
    if (spin !== 'none') game.score += tSpinNoLineScore(spin, game.level)
  }

  // T-spin event (SPEC §12): emitted whenever a spin is detected, carrying the
  // lines it cleared, for the phase-7 audio/effects subscribers.
  if (spin !== 'none') {
    game.tspinCount++ // phase 9 stat
    events.push({ type: 'tSpin', variant: spin, lines: cleared.length })
  }

  if (lockedOut) {
    game.status = 'gameover'
    events.push({ type: 'gameOver', reason: 'lockOut' })
    return events
  }
  // Sprint (phase 9): reaching the line target ENDS the run — a success, so no
  // new piece spawns. Judged after the clear updated game.lines; a top-out
  // above already returned (a DNF is lockOut, never 'complete').
  if (game.mode === 'sprint' && game.lines >= SPRINT_TARGET_LINES) {
    game.status = 'gameover'
    events.push({ type: 'gameOver', reason: 'complete' })
    return events
  }
  events.push(...spawnPiece(game))
  return events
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
      const active = game.active
      if (!active) return 'continue'
      const groundedBefore = isGroundedNow(game)
      const dir = command === 'moveLeft' ? -1 : 1
      if (tryMove(game, dir)) {
        noteMoveReset(game, groundedBefore, ctx)
        // A translation is not a spin: it clears the T-spin rotation flag.
        active.lastActionRotation = false
        active.lastKickTest = null
        events.push({ type: 'pieceMoved', dir })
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
      const droppedRows = active.row - targetRow
      game.score += HARD_DROP_POINTS_PER_ROW * droppedRows
      events.push({ type: 'hardDropped', rows: droppedRows })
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
        // The last action is now a rotation (T-spin tracking, SPEC §12); the
        // kick index decides mini→full promotion.
        active.lastActionRotation = true
        active.lastKickTest = result.kickTest
        // A kick shift is part of the rotation — never a pieceMoved.
        events.push({ type: 'pieceRotated', rotation: result.rotation })
      }
      return 'continue'
    }
    case 'hold': {
      const active = game.active
      if (!active || game.holdUsed) return 'continue'
      const goingIn = active.pieceId
      const comingOut = game.hold
      game.active = null
      // Shared spawn path: queue head when the slot is empty, else the swap.
      const spawnEvents =
        comingOut === null ? spawnPiece(game) : spawnGivenPiece(game, comingOut)
      if (game.status !== 'playing') {
        // Block out: the swap never happened — slot and queue stay untouched.
        events.push(...spawnEvents)
        return 'abortTick'
      }
      game.hold = goingIn
      game.holdUsed = true
      events.push({ type: 'pieceHeld', pieceId: goingIn }, ...spawnEvents)
      return 'abortTick'
    }
  }
}

function applyGravity(game: GameState, events: TickEvent[]): void {
  const active = game.active
  if (!active) return
  const rate = gravityUnitsPerTick(game.level)
  game.gravityAcc += game.softDropping ? rate * SOFT_DROP_FACTOR : rate
  let descended = 0
  // Row-by-row with a collision check per row (SPEC §4); multiple rows per
  // tick are legal under the high gravity of phase 4 (level 14+).
  while (game.gravityAcc >= GRAVITY_UNITS_PER_ROW) {
    if (!canPlace(game.board, active.pieceId, active.rotation, active.col, active.row - 1)) {
      game.gravityAcc = 0
      break
    }
    active.row--
    descended++
    game.gravityAcc -= GRAVITY_UNITS_PER_ROW
    // A descent (gravity or soft drop) is not a spin: clear the rotation flag.
    active.lastActionRotation = false
    active.lastKickTest = null
    if (game.softDropping) game.score += SOFT_DROP_POINTS_PER_ROW // +1/row (SPEC §7)
    // Refill check (SPEC §6): only an honest DESCENT below the recorded
    // minimum restores the reset budget; rotations/kicks never reach here.
    const minRow = active.row + minCellY(active.pieceId, active.rotation)
    if (minRow < active.lowestRow) {
      active.lowestRow = minRow
      active.lockResets = 0
    }
  }
  // ONE aggregate per tick (phase 7): per-row emission at 20G would flood
  // both the journals and the audio voice pool.
  if (game.softDropping && descended > 0) {
    events.push({ type: 'softDropped', rows: descended })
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
 * Pauses a running session (SPEC §10). No-op outside 'playing': pause and
 * resume are user-triggered and may legally race a same-frame game over
 * (unlike the programmer contracts of spawnPiece/lockActivePiece, which
 * throw). tickGame's early return then freezes the session for free.
 * statusChanged is emitted ONLY by pauseGame/resumeGame — the gameover
 * transition keeps its dedicated gameOver{reason} event (deliberate
 * asymmetry, pinned by tests; phase 7 audio subscribes to gameOver).
 */
export function pauseGame(game: GameState): TickEvent[] {
  if (game.status !== 'playing') return []
  game.status = 'paused'
  return [{ type: 'statusChanged', status: 'paused' }]
}

/** Resumes a paused session; no-op elsewhere (never resurrects a game over). */
export function resumeGame(game: GameState): TickEvent[] {
  if (game.status !== 'paused') return []
  game.status = 'playing'
  return [{ type: 'statusChanged', status: 'playing' }]
}

/**
 * Advances one 60 Hz logic tick. Pipeline (fixed order): commands in array
 * order, then gravity; the CP3 lock step slots in after gravity. Any spawn
 * or game over mid-tick aborts the remainder — leftover commands are
 * dropped (a fresh piece must not inherit the old piece's input tail) and
 * the fresh piece feels gravity starting from the NEXT tick (documented
 * 1-tick deviation from SPEC §2).
 */
/**
 * Ultra time limit (phase 9), checked AFTER a tick is processed so a clear that
 * lands on the final tick still counts (boundary: tick 7199 plays, 7200 ends).
 * Guarded on status 'playing' so it never overrides a top-out that ended the
 * same tick. Runs at EVERY tickGame return point (including the abortTick path,
 * e.g. a hard drop), so the limit fires exactly on the boundary tick.
 */
function applyUltraLimit(game: GameState, events: TickEvent[]): void {
  if (game.mode === 'ultra' && game.status === 'playing' && game.tickCount >= ULTRA_LIMIT_TICKS) {
    game.status = 'gameover'
    events.push({ type: 'gameOver', reason: 'timeUp' })
  }
}

export function tickGame(game: GameState, commands: readonly Command[]): TickEvent[] {
  // Full freeze after game over: the render loop keeps calling, nothing moves.
  if (game.status !== 'playing') return []
  game.tickCount++
  const events: TickEvent[] = []
  const ctx: TickContext = { timerArmed: false }
  for (let i = 0; i < commands.length; i++) {
    if (applyCommand(game, commands[i], events, ctx) === 'abortTick') {
      // The tick ends here (a spawn or a game over happened mid-batch) and the
      // REST OF THE BATCH IS DISCARDED: a freshly spawned piece must not inherit
      // the tail of the previous piece's input. One exception, and it is the same
      // one machine.filterCommandsOnPause makes on the pause path: soft drop is
      // STATE, not a one-shot. `['hardDrop','softDropOff']` lands in a single
      // batch whenever the player releases ↓ within a frame of pressing Space,
      // and the adapter has already cleared its own mirror, so a discarded Off
      // would leave softDropping stuck true forever — every later piece falling
      // at ×20 with no key held. Replay only the state commands, in order.
      for (const rest of commands.slice(i + 1)) {
        if (isSoftDropStateCommand(rest)) applyCommand(game, rest, events, ctx)
      }
      applyUltraLimit(game, events)
      return events
    }
  }
  applyGravity(game, events)
  applyLockStep(game, ctx, events)
  applyUltraLimit(game, events)
  return events
}
