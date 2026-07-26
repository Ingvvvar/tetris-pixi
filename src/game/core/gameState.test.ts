import { describe, expect, it } from 'vitest'
import { refillBag } from './bag'
import { pieceCells, getCell, setCell } from './board'
import {
  DEFAULT_SEED,
  GRAVITY_UNITS_PER_ROW,
  MAX_LOCK_RESETS,
  QUEUE_LENGTH,
  SOFT_DROP_FACTOR,
  SPAWN_COL,
} from './constants'
import { gravityUnitsPerTick } from './gravity'
import { PIECE_IDS } from './pieces'
import type { PieceId } from './pieces'
import {
  createGame,
  dropRow,
  lockActivePiece,
  makeActivePiece,
  pauseGame,
  resumeGame,
  spawnAnchor,
  spawnPiece,
  tickGame,
  type Command,
  type GameState,
  type TickEvent,
} from './gameState'

const SEED = 20260709

/** Runs totalTicks in frame-sized chunks (cycled), snapshotting the final state. */
function chunkedRun(chunkSizes: number[], totalTicks: number): GameState {
  const game = createGame(SEED)
  let done = 0
  for (let i = 0; done < totalTicks; i++) {
    const chunk = Math.min(chunkSizes[i % chunkSizes.length], totalTicks - done)
    for (let t = 0; t < chunk; t++) tickGame(game, [])
    done += chunk
  }
  // tickGame mutates: snapshot by value, never by reference.
  return structuredClone(game)
}

/** Runs n command-less ticks, collecting the emitted events. */
function tickN(game: GameState, n: number): TickEvent[] {
  const events: TickEvent[] = []
  for (let i = 0; i < n; i++) events.push(...tickGame(game, []))
  return events
}

/** Ticks until tickCount reaches untilTick, feeding commands[t] to tick t. */
function runWithCommands(
  game: GameState,
  untilTick: number,
  commands: Record<number, Command[]>,
): TickEvent[] {
  const events: TickEvent[] = []
  while (game.tickCount < untilTick) {
    events.push(...tickGame(game, commands[game.tickCount + 1] ?? []))
  }
  return events
}

/** T resting on a one-cell pillar under its (4,11) cell — lock-delay rig. */
function restingT(): GameState {
  const game = createGame(DEFAULT_SEED)
  game.active = makeActivePiece(3, 0, 3, 10)
  setCell(game.board, 4, 10, 1)
  return game
}

/** L/R-alternating single moves keyed by tick — net column drift of 0..1. */
function alternatingMoves(ticks: readonly number[]): Record<number, Command[]> {
  const out: Record<number, Command[]> = {}
  ticks.forEach((tick, i) => {
    out[tick] = [i % 2 === 0 ? 'moveLeft' : 'moveRight']
  })
  return out
}

/** Ticks 5,10,…,75: fifteen grounded moves — exactly the reset limit. */
const RESET_TICKS: readonly number[] = Array.from({ length: 15 }, (_, k) => 5 * (k + 1))

describe('game state (phase 1: tick-counting scaffold)', () => {
  it('creates an identical, independent initial state for the same seed', () => {
    const a = createGame(SEED)
    const b = createGame(SEED)
    expect(b).toEqual(a)
    expect(b).not.toBe(a)
  })

  it('counts ticks and returns an events array', () => {
    const game = createGame(SEED)
    const events = tickGame(game, [])
    expect(Array.isArray(events)).toBe(true)
    expect(game.tickCount).toBe(1)
    tickGame(game, [])
    expect(game.tickCount).toBe(2)
  })

  it('reaches a deep-equal state after 600 ticks regardless of chunking', () => {
    const oneByOne = chunkedRun([1], 600)
    const bigFrames = chunkedRun([60], 600)
    const ragged = chunkedRun([1, 3, 7, 2, 13, 40], 600)
    expect(bigFrames).toEqual(oneByOne)
    expect(ragged).toEqual(oneByOne)
    expect(oneByOne.tickCount).toBe(600)
  })
})

function sortedAbsoluteCells(id: PieceId): Array<[number, number]> {
  const anchor = spawnAnchor(id)
  return pieceCells(id, 0, anchor.col, anchor.row)
    .map(([c, r]): [number, number] => [c, r])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

describe('spawn geometry (SPEC §2: just above the visible zone)', () => {
  // Hand-written absolute cells for every piece, anchored at SPAWN_COL = 3
  // with the bbox TOP row aligned to row 21 (bottom-based indexing): JLSTZ
  // and O occupy rows 20-21, I occupies row 20 only.
  const goldenSpawnCells: Record<PieceId, Array<[number, number]>> = {
    1: [[3, 20], [4, 20], [5, 20], [6, 20]], // I
    2: [[4, 20], [4, 21], [5, 20], [5, 21]], // O
    3: [[3, 20], [4, 20], [4, 21], [5, 20]], // T
    4: [[3, 20], [4, 20], [4, 21], [5, 21]], // S
    5: [[3, 21], [4, 20], [4, 21], [5, 20]], // Z
    6: [[3, 20], [3, 21], [4, 20], [5, 20]], // J
    7: [[3, 20], [4, 20], [5, 20], [5, 21]], // L
  }

  it('anchors every piece at column 3 with all cells in rows 20-21, lowest at 20', () => {
    for (const id of PIECE_IDS) {
      const cells = sortedAbsoluteCells(id)
      expect(cells, `piece ${id}`).toEqual(goldenSpawnCells[id])
      expect(Math.min(...cells.map(([, r]) => r)), `piece ${id} lowest row`).toBe(20)
      expect(spawnAnchor(id).col).toBe(SPAWN_COL)
    }
  })
})

describe('createGame (phase 2: board, bag, first spawn)', () => {
  it('starts playing on an empty board with the first golden piece active', () => {
    const game = createGame(DEFAULT_SEED)
    expect(game.status).toBe('playing')
    expect(game.board.every((cell) => cell === 0)).toBe(true)
    // First bag for the default seed (bag.test.ts golden): [7,3,2,5,1,4,6] —
    // 7 becomes active, the preview queue holds the next 5, the bag keeps 1.
    expect(game.active).toMatchObject({ pieceId: 7, rotation: 0, ...spawnAnchor(7) })
    expect(game.queue).toEqual([3, 2, 5, 1, 4])
    expect(game.bag).toEqual([6])
  })

  it('defaults to DEFAULT_SEED when called without a seed', () => {
    expect(createGame()).toEqual(createGame(DEFAULT_SEED))
  })

  it('creates fully independent instances: mutating one never leaks into the other', () => {
    const a = createGame(SEED)
    const b = createGame(SEED)
    setCell(a.board, 0, 0, 5)
    a.bag.pop()
    a.queue.pop()
    if (a.active) a.active.col = 9
    expect(b.board.every((cell) => cell === 0)).toBe(true)
    expect(b.queue).toHaveLength(5)
    expect(b.bag).toHaveLength(1)
    expect(b.active?.col).toBe(SPAWN_COL)
  })
})

describe('spawnPiece', () => {
  it('draws pieces in bag order, refilling across bag boundaries (golden)', () => {
    const game = createGame(DEFAULT_SEED)
    const drawn: number[] = []
    for (let i = 0; i < 14; i++) {
      expect(game.active).not.toBeNull()
      if (!game.active) return
      drawn.push(game.active.pieceId)
      // Discard without locking: the board stays empty, so 14 consecutive
      // spawns exercise the refill path without hitting block out.
      game.active = null
      spawnPiece(game)
    }
    expect(drawn).toEqual([7, 3, 2, 5, 1, 4, 6, 5, 1, 2, 4, 6, 7, 3])
  })

  it('emits pieceSpawned with the drawn piece id', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = null
    const events = spawnPiece(game)
    expect(events).toEqual([{ type: 'pieceSpawned', pieceId: 3 }])
  })

  it('block out: an obstructed spawn ends the game without touching the board', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = null
    // Next piece is T; obstruct one of its spawn cells (4, 21).
    setCell(game.board, 4, 21, 1)
    const before = structuredClone(game.board)
    const bagBefore = [...game.bag]
    const queueBefore = [...game.queue]
    const events = spawnPiece(game)
    expect(events).toEqual([{ type: 'gameOver', reason: 'blockOut' }])
    expect(game.status).toBe('gameover')
    expect(game.active).toBeNull()
    expect(game.board).toEqual(before)
    // The blocked piece never entered play: neither queue nor bag consumed.
    expect(game.queue).toEqual(queueBefore)
    expect(game.bag).toEqual(bagBefore)
  })

  it('throws when a piece is already active (callers must lock or clear first)', () => {
    const game = createGame(DEFAULT_SEED)
    expect(game.active).not.toBeNull()
    expect(() => spawnPiece(game)).toThrow()
  })

  it('throws after game over instead of mutating the frozen state', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // lock out (L locks entirely in the buffer at spawn)
    expect(game.status).toBe('gameover')
    const frozen = structuredClone(game)
    expect(() => spawnPiece(game)).toThrow()
    expect(game).toEqual(frozen)
  })
})

describe('lockActivePiece', () => {
  it('happy path: locks away from the spawn area and spawns the next piece', () => {
    const game = createGame(DEFAULT_SEED) // active: L at spawn
    // Move the active piece to the bottom-left corner (tests may poke state;
    // the player gets movement in phase 3), clearing the spawn area.
    if (!game.active) throw new Error('no active piece')
    game.active.col = 0
    game.active.row = 0
    const events = lockActivePiece(game)
    expect(events).toEqual([
      expect.objectContaining({ type: 'pieceLocked', pieceId: 7 }),
      { type: 'pieceSpawned', pieceId: 3 },
    ])
    expect(game.status).toBe('playing')
    // L anchored at (0,0) writes (0,1)(1,1)(2,1)(2,2) with id 7.
    expect(getCell(game.board, 0, 1)).toBe(7)
    expect(getCell(game.board, 1, 1)).toBe(7)
    expect(getCell(game.board, 2, 1)).toBe(7)
    expect(getCell(game.board, 2, 2)).toBe(7)
    // The next piece (T) is live at its spawn anchor and the queue advanced.
    expect(game.active).toMatchObject({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
    expect(game.queue).toEqual([2, 5, 1, 4, 6])
    expect(game.bag).toEqual([])
  })

  it('lock out: a piece locked entirely in the buffer ends the game, no spawn', () => {
    const game = createGame(DEFAULT_SEED) // active: L at spawn (rows 20-21)
    const events = lockActivePiece(game)
    // L's spawn cells are written with its id...
    expect(getCell(game.board, 3, 20)).toBe(7)
    expect(getCell(game.board, 4, 20)).toBe(7)
    expect(getCell(game.board, 5, 20)).toBe(7)
    expect(getCell(game.board, 5, 21)).toBe(7)
    // ...and since every cell sits above the visible zone (row >= 20), the
    // lock is a LOCK OUT (SPEC §8) — checked before the next spawn, so no
    // piece spawns.
    expect(events).toEqual([
      expect.objectContaining({ type: 'pieceLocked', pieceId: 7 }),
      { type: 'gameOver', reason: 'lockOut' },
    ])
    expect(game.status).toBe('gameover')
    expect(game.active).toBeNull()
  })

  it('block out: a visible lock whose stack fills the spawn zone blocks the next piece', () => {
    const game = createGame(DEFAULT_SEED) // active L, next is T (id 3)
    if (!game.active) throw new Error('no active piece')
    game.active.col = 0 // move L down into the visible zone — NOT a lock out
    game.active.row = 0
    // Pre-fill T's spawn cells so the post-lock spawn overlaps the stack.
    for (const [c, r] of [[3, 20], [4, 20], [4, 21], [5, 20]] as const) {
      setCell(game.board, c, r, 1)
    }
    const events = lockActivePiece(game)
    expect(events).toEqual([
      expect.objectContaining({ type: 'pieceLocked', pieceId: 7 }),
      { type: 'gameOver', reason: 'blockOut' },
    ])
    expect(game.status).toBe('gameover')
  })

  it('throws when there is no active piece', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = null
    expect(() => lockActivePiece(game)).toThrow()
  })

  it('throws after game over', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // triggers lock out (L locks in the buffer)
    expect(game.status).toBe('gameover')
    expect(() => lockActivePiece(game)).toThrow()
  })
})

describe('game over freeze', () => {
  it('tickGame after game over changes nothing and emits nothing', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // lock out (L locks entirely in the buffer)
    expect(game.status).toBe('gameover')
    const frozen = structuredClone(game)
    for (let i = 0; i < 120; i++) {
      expect(tickGame(game, [])).toEqual([])
    }
    expect(game).toEqual(frozen)
  })

  it('ignores commands after game over', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // lock out (L locks entirely in the buffer)
    const frozen = structuredClone(game)
    expect(tickGame(game, ['moveLeft', 'hardDrop'])).toEqual([])
    expect(game).toEqual(frozen)
  })
})

describe('commands — movement (CP1)', () => {
  it('moveLeft/moveRight shift the piece and refuse at the walls', () => {
    const game = createGame(DEFAULT_SEED) // L: anchor col 3, cells at cols 3..5
    tickGame(game, ['moveLeft'])
    expect(game.active?.col).toBe(2)
    tickGame(game, ['moveLeft', 'moveLeft'])
    expect(game.active?.col).toBe(0)
    tickGame(game, ['moveLeft'])
    expect(game.active?.col).toBe(0) // leftmost cell already at col 0
    for (let i = 0; i < 10; i++) tickGame(game, ['moveRight'])
    expect(game.active?.col).toBe(7) // cells at cols 7..9
  })

  it('applies same-tick commands in array order', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['moveLeft', 'moveLeft', 'moveRight'])
    expect(game.active?.col).toBe(2)
  })

  it('refuses a move into the stack', () => {
    const game = createGame(DEFAULT_SEED) // L cells (3,20)(4,20)(5,20)(5,21)
    setCell(game.board, 2, 20, 1)
    tickGame(game, ['moveLeft'])
    expect(game.active?.col).toBe(3)
  })

  it('allows negative anchors: vertical I reaches the left wall at anchor −2', () => {
    // Anchors may legally leave the field as long as the CELLS stay inside
    // (canPlace judges cells): tryMove must not clamp col to 0.
    const game = createGame(DEFAULT_SEED)
    game.active = makeActivePiece(1, 1, -1, 5) // I-R: column at bbox x=2
    tickGame(game, ['moveLeft'])
    expect(game.active?.col).toBe(-2) // cells at col 0 — legal
    tickGame(game, ['moveLeft'])
    expect(game.active?.col).toBe(-2) // cells would leave the field — refused
  })
})

describe('commands — rotation (CP2)', () => {
  it('rotateCW/rotateCCW rotate the active piece through the command pipeline', () => {
    const game = createGame(DEFAULT_SEED) // L in open air
    tickGame(game, ['rotateCW'])
    expect(game.active?.rotation).toBe(1)
    tickGame(game, ['rotateCCW'])
    expect(game.active?.rotation).toBe(0)
  })

  it('applies wall kicks through the command pipeline', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = makeActivePiece(3, 1, -1, 10) // T-R at the left wall
    tickGame(game, ['rotateCW']) // R→2 kicks in via test 2 (+1,0)
    expect(game.active).toMatchObject({ rotation: 2, col: 0, row: 10 })
  })

  it('keeps the piece untouched when rotation is refused', () => {
    const game = createGame(DEFAULT_SEED)
    // Vertical I boxed into a width-1 well (see srs.test.ts).
    for (let row = 6; row <= 16; row++) {
      for (let col = 0; col < 10; col++) {
        if (col !== 4) setCell(game.board, col, row, 1)
      }
    }
    game.active = makeActivePiece(1, 1, 2, 9)
    tickGame(game, ['rotateCW'])
    expect(game.active).toMatchObject({ pieceId: 1, rotation: 1, col: 2, row: 9 })
  })
})

describe('gravity (level 1, integer accumulator)', () => {
  it('drops the freshly spawned piece exactly on tick 60, then every 60 ticks', () => {
    const game = createGame(DEFAULT_SEED) // L at row 19
    tickN(game, 59)
    expect(game.active?.row).toBe(19)
    tickN(game, 1)
    expect(game.active?.row).toBe(18)
    tickN(game, 59)
    expect(game.active?.row).toBe(18)
    tickN(game, 1)
    expect(game.active?.row).toBe(17)
  })

  it('drops a piece spawned after a lock exactly 60 ticks after its spawn tick', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['hardDrop']) // tick 1: L locks at the floor, T spawns, tick aborted
    tickN(game, 59) // ticks 2..60
    expect(game.active).toMatchObject({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
    tickN(game, 1) // tick 61 = spawn tick + 60
    expect(game.active?.row).toBe(18)
  })

  it('soft drop multiplies gravity ×20: one row per 3 ticks', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['softDropOn']) // tick 1: acc 20
    tickN(game, 1) // acc 40
    expect(game.active?.row).toBe(19)
    tickN(game, 1) // acc 60 → fall
    expect(game.active?.row).toBe(18)
    tickN(game, 3)
    expect(game.active?.row).toBe(17)
  })

  it('keeps exact integer accounting when soft drop toggles mid-interval', () => {
    const game = createGame(DEFAULT_SEED)
    tickN(game, 20) // acc 20
    tickGame(game, ['softDropOn']) // tick 21: acc 40
    expect(game.active?.row).toBe(19)
    tickN(game, 1) // tick 22: acc 60 → fall
    expect(game.active?.row).toBe(18)
    tickGame(game, ['softDropOff']) // tick 23: acc 1
    tickN(game, 58) // ticks 24..81: acc 59
    expect(game.active?.row).toBe(18)
    tickN(game, 1) // tick 82: acc 60 → fall
    expect(game.active?.row).toBe(17)
  })

  it('soft drop rests on the floor and locks by the regular lock delay', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['softDropOn'])
    tickN(game, 59) // falls every 3 ticks: lands at anchor −1 on tick 60
    expect(game.active).toMatchObject({ pieceId: 7, row: -1 })
    tickN(game, 29) // grounded soft drop neither sinks nor accelerates the lock
    expect(game.active).toMatchObject({ row: -1 })
    const events = tickGame(game, []) // tick 90 = landing (60) + 30
    expect(events[0]).toEqual(expect.objectContaining({ type: 'pieceLocked', pieceId: 7 }))
    expect(getCell(game.board, 3, 0)).toBe(7)
  })

  it('does not bank gravity while resting: stepping off a ledge falls one row at a time', () => {
    const game = restingT()
    // Grounded soft drop hammers the blocked descent every 3 ticks — a banking
    // bug would pile up a backlog instead of zeroing the accumulator.
    runWithCommands(game, 25, { 2: ['softDropOn'], 24: ['softDropOff'] })
    expect(game.active?.row).toBe(10)
    // Step off the pillar: tick 26 stays on it (cols 2..4), tick 27 hangs free.
    runWithCommands(game, 27, { 26: ['moveLeft'], 27: ['moveLeft'] })
    const fallTicks: number[] = []
    let prevRow = 10
    for (let t = 0; t < 130; t++) {
      tickGame(game, [])
      const row = game.active?.row ?? prevRow
      expect(prevRow - row, `tick ${game.tickCount}`).toBeLessThanOrEqual(1) // no teleport
      if (row < prevRow) fallTicks.push(game.tickCount)
      prevRow = row
    }
    expect(fallTicks.length).toBeGreaterThanOrEqual(2)
    expect(fallTicks[1] - fallTicks[0]).toBe(60) // normal 1-row/60-ticks pace resumed
  })
})

describe('hardDrop (CP1)', () => {
  it('teleports to the drop row, locks immediately and spawns the next piece', () => {
    const game = createGame(DEFAULT_SEED)
    const events = tickGame(game, ['hardDrop'])
    expect(events).toEqual([
      { type: 'hardDropped', rows: 20 },
      expect.objectContaining({ type: 'pieceLocked', pieceId: 7 }),
      { type: 'pieceSpawned', pieceId: 3 },
    ])
    // L locked at the floor: anchor (3,−1) → cells (3,0)(4,0)(5,0)(5,1).
    expect(getCell(game.board, 3, 0)).toBe(7)
    expect(getCell(game.board, 4, 0)).toBe(7)
    expect(getCell(game.board, 5, 0)).toBe(7)
    expect(getCell(game.board, 5, 1)).toBe(7)
    expect(game.active).toMatchObject({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
  })

  it('locks with rows=0 when the piece is already resting', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = makeActivePiece(3, 0, 3, 10)
    setCell(game.board, 4, 10, 1)
    const events = tickGame(game, ['hardDrop'])
    expect(events[0]).toEqual({ type: 'hardDropped', rows: 0 })
    expect(getCell(game.board, 3, 11)).toBe(3)
  })

  it('aborts the rest of the tick: commands after hardDrop are dropped', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['hardDrop', 'moveLeft'])
    // The freshly spawned piece must NOT inherit the old piece's input tail.
    expect(game.active).toMatchObject({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
  })
})

describe('dropRow (CP1)', () => {
  it('is a pure function and respects overhangs', () => {
    const game = createGame(DEFAULT_SEED) // L at (3,19), bottom cells at cols 3..5
    setCell(game.board, 3, 5, 1)
    const before = structuredClone(game)
    expect(dropRow(game)).toBe(5) // bottom cells land on row 6, just above (3,5)
    expect(game).toEqual(before)
  })

  it('throws without an active piece', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = null
    expect(() => dropRow(game)).toThrow()
  })

  it('equals the current row when the piece is grounded', () => {
    expect(dropRow(restingT())).toBe(10)
  })
})

describe('hold (CP4, SPEC §3)', () => {
  it('holds into an empty slot: the queue head comes out, the tick aborts', () => {
    const game = createGame(DEFAULT_SEED) // L active, queue [3,2,5,1,4], bag [6]
    const events = tickGame(game, ['hold'])
    expect(events).toEqual([
      { type: 'pieceHeld', pieceId: 7 },
      { type: 'pieceSpawned', pieceId: 3 },
    ])
    expect(game.hold).toBe(7)
    expect(game.holdUsed).toBe(true)
    expect(game.active).toMatchObject({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
    expect(game.queue).toEqual([2, 5, 1, 4, 6])
    expect(game.bag).toEqual([])
  })

  it('swap: the held piece returns at the spawn anchor in spawn orientation', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['hold']) // L → slot, T comes out
    tickGame(game, ['hardDrop']) // T locks; holdUsed resets; O (2) spawns
    expect(game.active?.pieceId).toBe(2)
    tickGame(game, ['rotateCW']) // rotation/position must NOT transfer back
    const events = tickGame(game, ['hold']) // O ↔ L
    expect(events).toEqual([
      { type: 'pieceHeld', pieceId: 2 },
      { type: 'pieceSpawned', pieceId: 7 },
    ])
    expect(game.hold).toBe(2)
    expect(game.active).toMatchObject({ pieceId: 7, rotation: 0, ...spawnAnchor(7) })
  })

  it('allows one hold per piece: the second hold command is ignored', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['hold'])
    const frozen = structuredClone(game.active)
    const events = tickGame(game, ['hold'])
    expect(events.some((e) => e.type === 'pieceHeld')).toBe(false)
    expect(game.active).toMatchObject({ pieceId: frozen?.pieceId ?? -1 })
    expect(game.hold).toBe(7)
  })

  it('hold block out: the game ends and neither slot nor queue is consumed', () => {
    const game = createGame(DEFAULT_SEED)
    setCell(game.board, 4, 21, 1) // obstructs T's spawn cell; L's cells are free of it
    const queueBefore = [...game.queue]
    const events = tickGame(game, ['hold'])
    expect(events).toEqual([{ type: 'gameOver', reason: 'blockOut' }])
    expect(game.status).toBe('gameover')
    expect(game.hold).toBeNull() // the swap never happened
    expect(game.holdUsed).toBe(false)
    expect(game.queue).toEqual(queueBefore)
  })

  it('aborts the rest of the tick: [hold, hardDrop] drops the hardDrop', () => {
    const game = createGame(DEFAULT_SEED)
    const events = tickGame(game, ['hold', 'hardDrop'])
    expect(events.some((e) => e.type === 'hardDropped')).toBe(false)
    expect(game.active).toMatchObject({ pieceId: 3, ...spawnAnchor(3) }) // alive, not locked
  })

  it('the piece spawned by hold starts with pristine lock-delay state', () => {
    const game = restingT()
    runWithCommands(game, 5, { 5: ['moveLeft'] }) // grounded reset: resets 1, timer 30
    expect(game.active?.lockResets).toBe(1)
    tickGame(game, ['hold'])
    expect(game.active).toMatchObject({
      row: 19, lockTimer: null, lockResets: 0, grounded: false,
    })
  })
})

describe('preview queue (CP4, SPEC §3)', () => {
  it('keeps exactly 5 pieces through 21 spawns with spread hard drops and holds', () => {
    const game = createGame(DEFAULT_SEED)
    for (let i = 0; i < 21; i++) {
      expect(game.status, `piece ${i}`).toBe('playing') // anti-vacuous
      expect(game.queue, `piece ${i}`).toHaveLength(5)
      if (i % 5 === 0) {
        tickGame(game, ['hold'])
        expect(game.queue).toHaveLength(5)
      }
      // Spread across the columns so 21 pieces stay ~8 rows high (no block out).
      const moves: Command[] =
        i % 3 === 0
          ? ['moveLeft', 'moveLeft', 'moveLeft', 'moveLeft']
          : i % 3 === 1
            ? ['moveRight', 'moveRight', 'moveRight', 'moveRight']
            : []
      tickGame(game, [...moves, 'hardDrop'])
      expect(game.queue, `piece ${i} after lock`).toHaveLength(5)
    }
    expect(game.status).toBe('playing')
  })
})

// Coverage gaps found by mutation (pre-release audit). Both guard rules the
// phase-3 plan argued for at length, and both survived the suite because every
// existing test happened to reach them with a near-empty accumulator / a fresh
// reset budget.
describe('gravity accumulator is cleared on spawn (anti-banking, phase 3)', () => {
  const RATE = gravityUnitsPerTick(1)

  it('a fresh piece does NOT inherit the previous piece’s banked gravity', () => {
    const game = createGame(DEFAULT_SEED)
    tickN(game, 59) // 59/60 of a row banked; 59 × 1024 < 61440, so no descent yet
    expect(game.gravityAcc).toBe(59 * RATE)
    expect(game.active?.row).toBe(spawnAnchor(game.active!.pieceId).row)

    tickGame(game, ['hardDrop']) // lock + spawn
    expect(game.gravityAcc).toBe(0)

    const spawnRow = game.active?.row
    tickGame(game, []) // one tick on a clean accumulator moves nothing…
    expect(game.active?.row).toBe(spawnRow) // …the piece must not jump a row
  })

  it('the hold swap also starts the incoming piece with a clean accumulator', () => {
    const game = createGame(DEFAULT_SEED)
    tickN(game, 59)
    expect(game.gravityAcc).toBe(59 * RATE)
    tickGame(game, ['hold'])
    expect(game.gravityAcc).toBe(0)
  })
})

describe('lock-reset refill needs a STRICTLY lower descent (SPEC §6 anti-stall)', () => {
  /**
   * A T in spawn orientation has its lowest cell one row ABOVE its anchor
   * (minCellY = 1); in R it sits at the anchor (minCellY = 0). So a piece that
   * rotated R→spawn has "lifted" without lowestRow changing, and the next
   * descent brings its lowest cell back to exactly the recorded minimum — the
   * boundary the `<` guard exists for. Reset budget starts exhausted.
   */
  const liftedT = (lowestRow: number): GameState => {
    const game = createGame(SEED)
    game.active = makeActivePiece(3, 0, 3, 11) // lowest cell at row 12
    const active = game.active
    if (!active) throw new Error('no active piece')
    active.lockResets = MAX_LOCK_RESETS
    active.lowestRow = lowestRow
    game.gravityAcc = GRAVITY_UNITS_PER_ROW // the next tick descends exactly one row
    return game
  }

  it('a descent that only RETURNS to the recorded minimum does not refill', () => {
    const game = liftedT(11)
    tickGame(game, [])
    const active = game.active
    if (!active) throw new Error('no active piece')
    expect(active.row).toBe(10) // it did descend…
    expect(active.lowestRow).toBe(11) // …to lowest cell 11: EQUAL, not below
    expect(active.lockResets).toBe(MAX_LOCK_RESETS) // budget stays spent
  })

  it('a descent STRICTLY below the recorded minimum refills the budget', () => {
    const game = liftedT(12)
    tickGame(game, [])
    const active = game.active
    if (!active) throw new Error('no active piece')
    expect(active.row).toBe(10)
    expect(active.lowestRow).toBe(11) // 11 < 12 → a new minimum is recorded
    expect(active.lockResets).toBe(0) // …and the budget is honestly refilled
  })
})

describe('soft drop flag across spawns (CP4 pin)', () => {
  it('softDropping survives a lock+spawn: the next piece falls at ×20 immediately', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['softDropOn', 'hardDrop']) // tick 1: flag set, then lock+spawn aborts
    expect(game.softDropping).toBe(true)
    tickN(game, 2) // ticks 2-3: acc 20, 40
    expect(game.active?.row).toBe(19)
    tickN(game, 1) // tick 4: acc 60 → the fresh piece falls at soft speed
    expect(game.active?.row).toBe(18)
  })
})

// An aborting command (hardDrop / hold) ends the tick and DISCARDS the rest of
// the batch, so a fresh piece never inherits the previous piece's one-shot input.
// Soft drop is the one exception: it is STATE mirroring the physical key, and the
// input adapter clears its own mirror on keyup, so a discarded softDropOff would
// strand core at ×20 forever. Same rule the pause path already applies via
// machine.filterCommandsOnPause — one predicate, isSoftDropStateCommand.
describe('abortTick preserves soft-drop STATE from the discarded tail', () => {
  it('hardDrop + softDropOff in one batch: the release is NOT swallowed', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['softDropOn'])
    expect(game.softDropping).toBe(true)
    // Player holds ↓, presses Space, releases ↓ within the same frame.
    tickGame(game, ['hardDrop', 'softDropOff'])
    expect(game.softDropping).toBe(false)
  })

  it('hold + softDropOff in one batch: the mirror-image abort path', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['softDropOn'])
    expect(game.softDropping).toBe(true)
    tickGame(game, ['hold', 'softDropOff'])
    expect(game.softDropping).toBe(false)
  })

  it('the ON half is preserved too (release then press within a frame)', () => {
    const game = createGame(DEFAULT_SEED)
    expect(game.softDropping).toBe(false)
    tickGame(game, ['hardDrop', 'softDropOn'])
    expect(game.softDropping).toBe(true)
  })

  it('the LAST state command wins, in order', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['hardDrop', 'softDropOn', 'softDropOff'])
    expect(game.softDropping).toBe(false)
    const game2 = createGame(DEFAULT_SEED)
    tickGame(game2, ['hardDrop', 'softDropOff', 'softDropOn'])
    expect(game2.softDropping).toBe(true)
  })

  it('one-shots in the discarded tail are still dropped (the abort rule holds)', () => {
    const game = createGame(DEFAULT_SEED)
    const spawnCol = game.active?.col
    // moveLeft after the aborting hardDrop must NOT reach the freshly spawned piece.
    const events = tickGame(game, ['hardDrop', 'moveLeft', 'softDropOff'])
    expect(game.active?.col).toBe(spawnCol)
    expect(events.some((e) => e.type === 'pieceMoved')).toBe(false)
    expect(game.softDropping).toBe(false)
  })

  it('a stuck ×20 is impossible after the release: the next piece falls at level speed', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['softDropOn'])
    tickGame(game, ['hardDrop', 'softDropOff'])
    const row = game.active?.row
    tickN(game, 3) // at ×20 this would already be 1 row down (acc 60)
    expect(game.active?.row).toBe(row)
  })
})

// --- Full determinism test (SPEC §13 phase 3) ---

interface ScriptEntry {
  tick: number
  commands: Command[]
}

/**
 * Scripted runner: commands are keyed by ABSOLUTE tick number (tick N =
 * the N-th tickGame call, 1-based), so frame slicing cannot shift them.
 * Collects a journal of {tick, events} — concatenated events would be blind
 * to a same-events-different-tick divergence.
 */
function runScripted(
  seed: number,
  script: readonly ScriptEntry[],
  totalTicks: number,
  chunkSizes: readonly number[],
  seedBoard?: (game: GameState) => void,
): { state: GameState; journal: Array<{ tick: number; events: TickEvent[] }> } {
  const byTick = new Map<number, Command[]>()
  for (const entry of script) {
    if (byTick.has(entry.tick)) throw new Error(`duplicate script tick ${entry.tick}`)
    if (entry.tick < 1 || entry.tick > totalTicks) throw new Error(`tick ${entry.tick} out of range`)
    byTick.set(entry.tick, entry.commands)
  }
  const game = createGame(seed)
  // Identical board seeding across slicings keeps determinism intact while
  // letting a scenario reach line clears / level-ups from a fresh spawn.
  seedBoard?.(game)
  const journal: Array<{ tick: number; events: TickEvent[] }> = []
  let consumed = 0
  let done = 0
  for (let i = 0; done < totalTicks; i++) {
    const chunk = Math.min(chunkSizes[i % chunkSizes.length], totalTicks - done)
    for (let t = 0; t < chunk; t++) {
      const tick = done + 1
      const commands = byTick.get(tick)
      if (commands) consumed++
      const events = tickGame(game, commands ?? [])
      if (events.length > 0) journal.push({ tick, events: structuredClone(events) })
      done++
    }
  }
  expect(consumed).toBe(byTick.size) // every script entry executed exactly once
  return { state: structuredClone(game), journal }
}

/**
 * ~1800 ticks / 12 piece windows: wall-bound moves, rotations, soft drop
 * toggles, holds, hard drops and one natural lock-delay expiry. Windows
 * 0-10 are drift-proof by construction: each locks its piece with a hard
 * drop exactly at base+60 (soft drop off in the same tick, so the next
 * piece falls slowly until its own window). Holds fire BEFORE the spread
 * moves so the swapped-in piece is the one that gets spread. Only the last
 * window lets the lock delay expire naturally — after it no further pieces
 * need spreading, so its looser timing cannot pile the center up.
 */
function buildDeterminismScript(): ScriptEntry[] {
  const entries: ScriptEntry[] = []
  for (let i = 0; i < 12; i++) {
    const base = i * 150
    if (i % 5 === 2) entries.push({ tick: base + 3, commands: ['hold'] })
    const dir: Command = i % 3 === 0 ? 'moveLeft' : 'moveRight'
    if (i % 3 !== 2) {
      for (let k = 0; k < 4; k++) entries.push({ tick: base + 5 + k * 2, commands: [dir] })
    }
    entries.push({ tick: base + 15, commands: ['rotateCW'] })
    if (i % 4 === 1) entries.push({ tick: base + 17, commands: ['rotateCW', 'rotateCCW'] })
    entries.push({ tick: base + 30, commands: ['softDropOn'] })
    if (i < 11) {
      entries.push({ tick: base + 60, commands: ['softDropOff', 'hardDrop'] })
    } else {
      // Final window: land under soft drop (≤ base+96) and let the lock
      // delay expire naturally (≤ base+127) — the anti-vacuity anchor.
      entries.push({ tick: base + 140, commands: ['softDropOff'] })
    }
  }
  return entries
}

describe('full determinism (SPEC §13 phase 3): scripted inputs, any slicing', () => {
  it('reaches deep-equal states AND tick-stamped event journals across three slicings', () => {
    const script = buildDeterminismScript()
    const TOTAL = 1800
    const oneByOne = runScripted(DEFAULT_SEED, script, TOTAL, [1])
    const bigFrames = runScripted(DEFAULT_SEED, script, TOTAL, [60])
    const ragged = runScripted(DEFAULT_SEED, script, TOTAL, [1, 3, 7, 2, 13, 40])

    expect(bigFrames.state).toEqual(oneByOne.state)
    expect(ragged.state).toEqual(oneByOne.state)
    expect(bigFrames.journal).toEqual(oneByOne.journal)
    expect(ragged.journal).toEqual(oneByOne.journal)

    // Anti-vacuity: the script must actually exercise the mechanics.
    // Phase 7 extended the list: the NEW events (pieceMoved/pieceRotated/
    // softDropped) are new journal lines — if any of them depended on
    // wall-clock or subscriber order, the slicing comparison above would
    // catch the divergence. Their presence here proves they are exercised.
    expect(oneByOne.state.status).toBe('playing')
    expect(oneByOne.state.tickCount).toBe(TOTAL)
    // Phase 9: the new state fields (mode + stat counters) ride the full
    // deep-equal above, so they are proven slicing-invariant. Anti-vacuity —
    // the script actually exercises them (many hard-drop locks accumulate).
    expect(oneByOne.state.mode).toBe('marathon')
    expect(oneByOne.state.piecesPlaced).toBeGreaterThan(0)
    const allEvents = oneByOne.journal.flatMap((e) => e.events)
    for (const type of [
      'pieceSpawned',
      'pieceLocked',
      'hardDropped',
      'pieceHeld',
      'pieceMoved',
      'pieceRotated',
      'softDropped',
    ] as const) {
      expect(allEvents.some((e) => e.type === type), type).toBe(true)
    }
    // At least one lock came from a natural lock-delay expiry, not a hard drop.
    const naturalLock = oneByOne.journal.some(
      (e) =>
        e.events.some((ev) => ev.type === 'pieceLocked') &&
        !e.events.some((ev) => ev.type === 'hardDropped'),
    )
    expect(naturalLock).toBe(true)
  })
})

describe('resting behaviour (CP1 contract)', () => {
  it('a resting piece is not locked within the first 29 ticks of contact', () => {
    // Forward-compatible with CP3: lock delay locks no earlier than tick 30.
    const game = createGame(DEFAULT_SEED)
    game.active = makeActivePiece(3, 0, 3, 10)
    setCell(game.board, 4, 10, 1)
    tickN(game, 29)
    expect(game.active).not.toBeNull()
    expect(game.status).toBe('playing')
  })

})

describe('lock delay (CP3) — timeline convention: grounding tick G arms 30 with no decrement, lock at G+30', () => {
  it('locks a untouched resting piece exactly at G+30 (grounding observed on tick 1)', () => {
    const game = restingT()
    tickN(game, 30)
    expect(game.active).toMatchObject({ pieceId: 3, row: 10 }) // alive on tick 30
    const events = tickGame(game, []) // tick 31 = G(1) + 30
    expect(events).toEqual([
      expect.objectContaining({ type: 'pieceLocked', pieceId: 3 }),
      { type: 'pieceSpawned', pieceId: 3 },
    ])
    expect(getCell(game.board, 3, 11)).toBe(3)
  })

  it('a successful move on tick 29 re-arms the timer: lock at 59', () => {
    const game = restingT()
    runWithCommands(game, 58, { 29: ['moveLeft'] })
    expect(game.active).toMatchObject({ pieceId: 3, col: 2 }) // alive on tick 58
    const events = tickGame(game, []) // tick 59 = reset(29) + 30
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })

  it('a successful move on the expiry tick itself prevents the lock', () => {
    const game = restingT()
    runWithCommands(game, 60, { 31: ['moveRight'] })
    expect(game.active).not.toBeNull() // survived tick 31 and is alive on tick 60
    const events = tickGame(game, []) // tick 61 = reset(31) + 30
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })

  it('a rotation also re-arms the timer, and a kick below does NOT refill lowestRow/resets', () => {
    const game = restingT()
    const active = game.active
    expect(active).not.toBeNull()
    if (!active) return
    active.lockResets = 5
    runWithCommands(game, 5, { 5: ['rotateCW'] })
    // Test 1 hits the pillar; kick test 2 (−1,0) applies. T-R's lowest cell
    // sits one row BELOW the old shape — but a rotation is not free fall:
    // lowestRow must stay 11 and resets must NOT refill (they increment).
    expect(game.active).toMatchObject({
      rotation: 1, col: 2, row: 10, lockResets: 6, lowestRow: 11,
    })
  })

  it('consumes at most 15 resets: the 16th successful move no longer re-arms', () => {
    const game = restingT()
    const moves = alternatingMoves(RESET_TICKS) // 15 resets, ticks 5..75
    moves[80] = ['moveRight'] // 16th successful move — must not re-arm
    moves[85] = ['moveLeft'] // 17th — same
    runWithCommands(game, 104, moves)
    expect(game.active?.lockResets).toBe(15)
    expect(game.active).toMatchObject({ pieceId: 3, row: 10 }) // alive on tick 104
    const events = tickGame(game, []) // tick 105 = 15th reset (75) + 30
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })

  it('anti-stall: after exhaustion, stepping off and back onto support does NOT grant fresh 30', () => {
    const game = restingT()
    const moves = alternatingMoves(RESET_TICKS)
    moves[80] = ['moveLeft'] // exhausted piece steps off the pillar (airborne, timer paused at 26)
    moves[81] = ['moveRight'] // and back onto it — must resume, not re-arm
    runWithCommands(game, 105, moves)
    expect(game.active).not.toBeNull() // alive on tick 105
    const events = tickGame(game, []) // tick 106 = expiry by the PAUSED remainder
    // A stall bug (fresh 30 on re-grounding) would keep it alive until 111.
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })

  it('refill (user addition): an exhausted piece that honestly falls below lowestRow gets resets=0 and a full fresh timer', () => {
    const game = restingT()
    const moves = alternatingMoves(RESET_TICKS)
    moves[80] = ['moveLeft'] // exhausted piece steps off the pillar and keeps falling
    runWithCommands(game, 121, moves)
    // First gravity descent below lowestRow (11) happens on tick 120 → refill.
    expect(game.active).toMatchObject({ row: 9, lockResets: 0, lowestRow: 10 })
    runWithCommands(game, 749, {}) // falls to the floor: lands at anchor −1 on tick 720
    expect(game.active).toMatchObject({ pieceId: 3, row: -1 })
    const events = tickGame(game, []) // tick 750 = landing (720) + FULL 30
    // Had the paused remainder (26) wrongly survived the refill, the lock
    // would have fired on tick 746.
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })

  it('leaving and returning to support before exhaustion re-arms 30 and keeps the resets count', () => {
    const game = restingT()
    runWithCommands(game, 12, { 5: ['moveLeft'], 10: ['moveLeft'], 11: ['moveRight'] })
    // Tick 10's move was grounded (2nd reset) and stepped off; tick 11's move
    // was airborne (free) and stepped back over the pillar.
    expect(game.active?.lockResets).toBe(2)
    runWithCommands(game, 40, {})
    expect(game.active).not.toBeNull() // alive on tick 40
    const events = tickGame(game, []) // tick 41 = re-grounding(11) + 30
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })

  it('a refused move does not re-arm the timer', () => {
    const game = restingT()
    setCell(game.board, 2, 11, 1) // blocks moveLeft from col 3
    runWithCommands(game, 30, { 29: ['moveLeft'] })
    expect(game.active?.col).toBe(3) // the move was refused...
    const events = tickGame(game, []) // tick 31: ...and the lock fired on schedule
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })

  it('airborne moves touch neither the timer nor the resets', () => {
    const game = createGame(DEFAULT_SEED) // L falling from row 19
    const dance: Record<number, Command[]> = {}
    for (let t = 1; t <= 16; t++) dance[t] = [t % 2 === 1 ? 'moveLeft' : 'moveRight']
    runWithCommands(game, 17, dance) // 16 successful moves high in the air
    expect(game.active?.lockResets).toBe(0)
    expect(game.active?.lockTimer).toBeNull()
    runWithCommands(game, 79, { 20: ['softDropOn'] }) // lands at anchor −1 on tick 79
    expect(game.active).toMatchObject({ row: -1, lockResets: 0 }) // full budget on arrival
    runWithCommands(game, 114, { 85: ['moveLeft'] }) // grounded reset still available
    expect(game.active?.lockResets).toBe(1)
    const events = tickGame(game, []) // tick 115 = reset(85) + 30
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })

  it('a piece spawned directly onto the stack arms the timer without any gravity step', () => {
    const game = createGame(DEFAULT_SEED) // L spawns at rows 20-21
    for (const col of [3, 4, 5]) setCell(game.board, col, 19, 1) // support just below
    tickN(game, 5)
    expect(game.active).toMatchObject({ row: 19, lowestRow: 20, grounded: true })
    tickN(game, 25)
    expect(game.active).not.toBeNull() // alive on tick 30
    const events = tickGame(game, []) // tick 31 = G(1) + 30
    expect(events).toEqual([
      expect.objectContaining({ type: 'pieceLocked', pieceId: 7 }),
      // L locks with every cell in rows 20-21 (the buffer) — a lock out (§8).
      { type: 'gameOver', reason: 'lockOut' },
    ])
    expect(game.status).toBe('gameover')
  })

  it('grounded soft drop neither sinks the piece nor accelerates the lock', () => {
    const game = restingT()
    runWithCommands(game, 30, { 2: ['softDropOn'] })
    expect(game.active).toMatchObject({ row: 10 }) // alive on tick 30, not sunk
    const events = tickGame(game, []) // tick 31 — the regular timer
    expect(events.some((e) => e.type === 'pieceLocked')).toBe(true)
  })
})

// --- Phase 4: line clears, scoring, progression, lock out ---

/** Fills cols 0..8 of rows 0..rowCount−1, then locks a vertical I in col 9. */
function clearRig(game: GameState, rowCount: number): TickEvent[] {
  for (let r = 0; r < rowCount; r++) {
    for (let c = 0; c < 9; c++) setCell(game.board, c, r, 1)
  }
  game.active = makeActivePiece(1, 1, 7, 0) // I-R: cells at col 9, rows 0..3
  return lockActivePiece(game)
}

describe('line clears & scoring (SPEC §7)', () => {
  it('initial stats are zeroed', () => {
    const game = createGame(DEFAULT_SEED)
    expect(game).toMatchObject({ score: 0, lines: 0, level: 1, backToBack: false })
  })

  it('a Single scores 100 × level and emits linesCleared (no bonus, no level-up)', () => {
    const game = createGame(DEFAULT_SEED)
    const events = clearRig(game, 1)
    expect(game.score).toBe(100)
    expect(game.lines).toBe(1)
    expect(game.backToBack).toBe(false)
    expect(events).toContainEqual(expect.objectContaining({ type: 'linesCleared', rows: [0], tetris: false, b2bBonus: false }))
    expect(events.some((e) => e.type === 'levelChanged')).toBe(false)
  })

  it('a Tetris scores 800 and arms back-to-back', () => {
    const game = createGame(DEFAULT_SEED)
    const events = clearRig(game, 4)
    expect(game.score).toBe(800)
    expect(game.lines).toBe(4)
    expect(game.backToBack).toBe(true)
    expect(events).toContainEqual(expect.objectContaining({ type: 'linesCleared', rows: [0, 1, 2, 3], tetris: true, b2bBonus: false }))
  })

  it('a back-to-back Tetris takes the ×1.5 bonus (1200 at level 1)', () => {
    const game = createGame(DEFAULT_SEED)
    game.backToBack = true
    const events = clearRig(game, 4)
    expect(game.score).toBe(1200)
    expect(events).toContainEqual(expect.objectContaining({ type: 'linesCleared', rows: [0, 1, 2, 3], tetris: true, b2bBonus: true }))
  })

  it('a back-to-back Tetris at level 2 scores 2400 (order of ops)', () => {
    const game = createGame(DEFAULT_SEED)
    game.backToBack = true
    game.level = 2
    game.lines = 10
    clearRig(game, 4)
    expect(game.score).toBe(2400)
  })

  it('a non-Tetris clear during a chain emits b2bBonus=false even while backToBack is set', () => {
    // Pins the `difficult &&` half of the event flag: a Single mid-chain must
    // not signal a back-to-back bonus to the render/audio layer.
    const game = createGame(DEFAULT_SEED)
    game.backToBack = true
    const events = clearRig(game, 1)
    expect(events).toContainEqual(expect.objectContaining({ type: 'linesCleared', rows: [0], tetris: false, b2bBonus: false }))
  })

  it('a normal clear breaks the chain: Tetris → Single → Tetris, the third has no bonus', () => {
    const game = createGame(DEFAULT_SEED)
    game.backToBack = true // a Single now must reset it
    clearRig(game, 1)
    expect(game.backToBack).toBe(false)
    expect(game.score).toBe(100) // no bonus on the Single
    game.active = null
    game.board.fill(0)
    // Rebuild for a Tetris — chain was broken, so no bonus.
    const events = clearRig(game, 4)
    expect(events).toContainEqual(expect.objectContaining({ type: 'linesCleared', rows: [0, 1, 2, 3], tetris: true, b2bBonus: false }))
  })

  it('a lock without a clear leaves the back-to-back chain untouched and emits no linesCleared', () => {
    const game = createGame(DEFAULT_SEED)
    game.backToBack = true
    game.active = makeActivePiece(3, 0, 3, 0) // T low in the field, clears nothing
    const events = lockActivePiece(game)
    expect(game.backToBack).toBe(true)
    expect(events.some((e) => e.type === 'linesCleared')).toBe(false)
  })

  it('back-to-back survives a hold (hold locks nothing)', () => {
    const game = createGame(DEFAULT_SEED)
    game.backToBack = true
    tickGame(game, ['hold'])
    expect(game.backToBack).toBe(true)
  })
})

describe('level progression (SPEC §7) & gravity coupling (SPEC §4)', () => {
  it('crossing 10 cleared lines advances to level 2 and speeds gravity up', () => {
    const game = createGame(DEFAULT_SEED)
    game.lines = 9
    const events = clearRig(game, 1) // 10th line
    expect(game.level).toBe(2)
    expect(events).toContainEqual({ type: 'levelChanged', level: 2 })
  })

  it('a boundary-crossing Tetris is scored at the PRE-increment level (800, not 1600)', () => {
    const game = createGame(DEFAULT_SEED)
    game.lines = 8 // still level 1
    const scoreBefore = game.score
    const events = clearRig(game, 4) // 8 → 12 lines → level 2 afterward
    expect(game.score - scoreBefore).toBe(800) // level 1 rate, NOT 1600
    expect(game.level).toBe(2)
    expect(events).toContainEqual({ type: 'levelChanged', level: 2 })
  })
})

describe('drop scoring (SPEC §7: no × level)', () => {
  it('hard drop scores 2 per row dropped', () => {
    const game = createGame(DEFAULT_SEED) // L at row 19, lands at row −1
    const events = tickGame(game, ['hardDrop'])
    const dropped = events.find((e) => e.type === 'hardDropped')
    expect(dropped).toEqual({ type: 'hardDropped', rows: 20 })
    expect(game.score).toBe(40) // 2 × 20
  })

  it('hard drop points are level-independent (2/row at level 5, no × level)', () => {
    const game = createGame(DEFAULT_SEED)
    game.level = 5
    const events = tickGame(game, ['hardDrop'])
    const dropped = events.find((e) => e.type === 'hardDropped')
    expect(dropped?.type === 'hardDropped' ? dropped.rows : 0).toBe(20)
    expect(game.score).toBe(40) // 2 × 20 — NOT × level 5
  })

  it('soft drop held while grounded scores nothing (blocked descent)', () => {
    const game = restingT() // T grounded on a pillar
    game.softDropping = true
    const scoreBefore = game.score
    tickN(game, 20) // < 30-tick lock delay; grounded, so no descent, no points
    expect(game.score).toBe(scoreBefore)
  })

  it('soft drop scores 1 per row while held', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['softDropOn'])
    tickN(game, 9) // 3 rows over ticks 1..~10 (one row per 3 ticks)
    expect(game.score).toBe(3)
  })

  it('natural gravity with soft drop OFF scores nothing (guards the unguarded score++)', () => {
    const game = createGame(DEFAULT_SEED)
    tickN(game, 120) // falls two rows by gravity alone
    expect(game.active?.row).toBeLessThan(19)
    expect(game.score).toBe(0)
  })

  it('a high-level multi-row soft-drop tick scores one point per row', () => {
    const game = createGame(DEFAULT_SEED)
    game.level = 15 // gravity > 1 row/tick
    const rowBefore = game.active?.row ?? 0
    tickGame(game, ['softDropOn'])
    const rowsFallen = rowBefore - (game.active?.row ?? rowBefore)
    expect(rowsFallen).toBeGreaterThan(1)
    expect(game.score).toBe(rowsFallen)
  })
})

describe('lock out (SPEC §8) — boundary is the LOWEST cell, judged before the clear', () => {
  it('a piece straddling row 20 (lowest cell in the visible zone) is NOT a lock out', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = makeActivePiece(1, 1, 7, 18) // vertical I: cells at col 9, rows 18-21
    const events = lockActivePiece(game)
    expect(game.status).toBe('playing') // lowest cell (row 18) is visible
    expect(events.some((e) => e.type === 'gameOver')).toBe(false)
    expect(events.some((e) => e.type === 'pieceSpawned')).toBe(true)
  })

  it('lowest cell exactly at row 19 is NOT a lock out; exactly at row 20 IS', () => {
    const below = createGame(DEFAULT_SEED)
    below.active = makeActivePiece(1, 1, 7, 19) // cells rows 19-22, lowest 19
    expect(below.status !== 'gameover')
    const belowEvents = lockActivePiece(below)
    expect(below.status).toBe('playing')
    expect(belowEvents.some((e) => e.type === 'pieceSpawned')).toBe(true)

    const at = createGame(DEFAULT_SEED)
    at.active = makeActivePiece(1, 1, 7, 20) // cells rows 20-23, lowest 20
    const atEvents = lockActivePiece(at)
    expect(at.status).toBe('gameover')
    expect(atEvents).toContainEqual({ type: 'gameOver', reason: 'lockOut' })
  })

  it('lock out is judged on ORIGINAL cells: clearing a row below does not rescue it', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = null
    for (let c = 0; c < 10; c++) setCell(game.board, c, 19, 1) // full row just below the buffer
    game.active = makeActivePiece(1, 0, 3, 18) // horizontal I: all four cells at row 20
    const events = lockActivePiece(game)
    // Clearing row 19 would drop the piece's cells into row 19 (visible) — but
    // lock out was decided on the original row-20 cells, so the game still ends.
    expect(game.status).toBe('gameover')
    expect(events).toContainEqual({ type: 'gameOver', reason: 'lockOut' })
    expect(events.some((e) => e.type === 'linesCleared')).toBe(true)
    expect(events.some((e) => e.type === 'pieceSpawned')).toBe(false)
  })

  it('a piece locked entirely in the buffer that also clears a buffer row: clear counts, then game over', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = null
    for (let c = 0; c < 9; c++) setCell(game.board, c, 20, 1) // buffer row 20, cols 0-8
    game.active = makeActivePiece(1, 1, 7, 20) // I-R: col 9, rows 20..23 — all buffer
    const events = lockActivePiece(game)
    expect(game.score).toBe(100) // the buffer row cleared, scored at level 1
    expect(game.lines).toBe(1)
    expect(game.status).toBe('gameover')
    expect(events).toContainEqual(expect.objectContaining({ type: 'linesCleared', rows: [20], tetris: false, b2bBonus: false }))
    expect(events).toContainEqual({ type: 'gameOver', reason: 'lockOut' })
    expect(events.some((e) => e.type === 'pieceSpawned')).toBe(false)
  })
})

describe('phase-4 determinism: scoring & clears are slicing-invariant', () => {
  it('a scenario that clears a Tetris is deep-equal across three slicings', () => {
    // Seed cols 0-8 of rows 0-3 full and drop a vertical I into the col-9 gap:
    // the hard drop completes all four rows. Seeding is identical per slicing,
    // so clears/scoring cannot introduce slicing dependence.
    const seed = (game: GameState): void => {
      for (let r = 0; r < 4; r++) for (let c = 0; c < 9; c++) setCell(game.board, c, r, 1)
      game.active = makeActivePiece(1, 1, 7, 0) // I-R filling col 9, rows 0..3
    }
    const script: ScriptEntry[] = [{ tick: 5, commands: ['hardDrop'] }]
    const TOTAL = 200
    const a = runScripted(DEFAULT_SEED, script, TOTAL, [1], seed)
    const b = runScripted(DEFAULT_SEED, script, TOTAL, [60], seed)
    const c = runScripted(DEFAULT_SEED, script, TOTAL, [1, 3, 7, 2, 13, 40], seed)
    expect(b.state).toEqual(a.state)
    expect(c.state).toEqual(a.state)
    expect(b.journal).toEqual(a.journal)
    expect(c.journal).toEqual(a.journal)
    // Anti-vacuity: the scenario really cleared a Tetris and scored it.
    expect(a.journal.flatMap((e) => e.events)).toContainEqual(
      expect.objectContaining({
        type: 'linesCleared', rows: [0, 1, 2, 3], tetris: true, b2bBonus: false,
      }),
    )
    expect(a.state.score).toBeGreaterThanOrEqual(800)
  })

  it('crossing a level boundary with soft-drop points is slicing-invariant', () => {
    // 9 lines banked; a soft-dropped I clears the 10th → level 2. Seeding and
    // the level-up timing must be identical across slicings.
    const seed = (game: GameState): void => {
      game.lines = 9
      for (let c = 0; c < 9; c++) setCell(game.board, c, 0, 1)
      game.active = makeActivePiece(1, 1, 7, 10) // vertical I high in col 9
    }
    const script: ScriptEntry[] = [
      { tick: 5, commands: ['softDropOn'] },
      { tick: 40, commands: ['hardDrop'] }, // finishes the drop into row 0 → Single → level 2
    ]
    const TOTAL = 200
    const a = runScripted(DEFAULT_SEED, script, TOTAL, [1], seed)
    const b = runScripted(DEFAULT_SEED, script, TOTAL, [60], seed)
    const c = runScripted(DEFAULT_SEED, script, TOTAL, [1, 3, 7, 2, 13, 40], seed)
    expect(b.state).toEqual(a.state)
    expect(c.state).toEqual(a.state)
    expect(b.journal).toEqual(a.journal)
    expect(c.journal).toEqual(a.journal)
    // Anti-vacuity: level advanced and soft-drop points were scored.
    expect(a.state.level).toBe(2)
    expect(a.journal.flatMap((e) => e.events)).toContainEqual({ type: 'levelChanged', level: 2 })
    expect(a.state.score).toBeGreaterThan(100) // Single (100) + soft-drop rows
  })
})

// --- Phase 6 CP1: pause / resume (SPEC §10) ---

describe('pause / resume (phase 6 CP1, SPEC §10)', () => {
  it('pauseGame pauses a playing session and emits exactly statusChanged(paused)', () => {
    const game = createGame(SEED)
    const events = pauseGame(game)
    expect(game.status).toBe('paused')
    expect(events).toEqual([{ type: 'statusChanged', status: 'paused' }])
  })

  it('pauseGame is a no-op on an already paused session', () => {
    const game = createGame(SEED)
    pauseGame(game)
    const frozen = structuredClone(game)
    expect(pauseGame(game)).toEqual([])
    expect(game).toEqual(frozen)
  })

  it('pauseGame is a no-op after game over', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // lock out: the spawned piece locks entirely in the buffer
    expect(game.status).toBe('gameover')
    const frozen = structuredClone(game)
    expect(pauseGame(game)).toEqual([])
    expect(game).toEqual(frozen)
  })

  it('resumeGame resumes a paused session and emits exactly statusChanged(playing)', () => {
    const game = createGame(SEED)
    pauseGame(game)
    const events = resumeGame(game)
    expect(game.status).toBe('playing')
    expect(events).toEqual([{ type: 'statusChanged', status: 'playing' }])
  })

  it('resumeGame is a no-op while playing', () => {
    const game = createGame(SEED)
    const frozen = structuredClone(game)
    expect(resumeGame(game)).toEqual([])
    expect(game).toEqual(frozen)
  })

  it('resumeGame never resurrects a game-over session', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game)
    expect(game.status).toBe('gameover')
    const frozen = structuredClone(game)
    expect(resumeGame(game)).toEqual([])
    expect(game).toEqual(frozen)
  })

  it('tickGame is fully frozen while paused: no tick count, commands ignored', () => {
    const game = createGame(SEED)
    tickN(game, 10)
    pauseGame(game)
    const frozen = structuredClone(game)
    for (let i = 0; i < 90; i++) {
      // hardDrop is the loudest command: if the freeze leaked, it would lock
      // a piece and spawn the next one — deep-equal below would catch it.
      expect(tickGame(game, ['hardDrop', 'moveLeft', 'softDropOn'])).toEqual([])
    }
    expect(game).toEqual(frozen)
    expect(game.tickCount).toBe(10)
  })

  it('a pause window is invisible to determinism: state and journal match a pause-free run', () => {
    // Journal = ONLY tickGame returns, keyed by tickCount (the phase 3
    // runner convention). pauseGame/resumeGame returns are NOT collected:
    // their statusChanged is pinned by the dedicated tests above, and the
    // pause-free run has no counterpart events by construction.
    const script: Record<number, Command[]> = {
      5: ['moveRight'],
      20: ['rotateCW'],
      40: ['softDropOn'],
      55: ['softDropOff'],
      60: ['hardDrop'],
      90: ['moveLeft'],
      150: ['hardDrop'],
    }
    const TOTAL = 200
    const PAUSE_AT = 70 // mid-flight of the second piece

    type Journal = Array<{ tick: number; events: TickEvent[] }>
    const runTo = (game: GameState, untilTick: number, journal: Journal): void => {
      while (game.tickCount < untilTick) {
        const tick = game.tickCount + 1
        const events = tickGame(game, script[tick] ?? [])
        if (events.length > 0) journal.push({ tick, events: structuredClone(events) })
      }
    }

    const plain = createGame(SEED)
    const plainJournal: Journal = []
    runTo(plain, TOTAL, plainJournal)

    const withPause = createGame(SEED)
    const pausedJournal: Journal = []
    runTo(withPause, PAUSE_AT, pausedJournal)
    pauseGame(withPause)
    for (let i = 0; i < 137; i++) {
      // Junk commands during the frozen window must not leak into the session.
      expect(tickGame(withPause, ['hardDrop', 'moveLeft'])).toEqual([])
    }
    resumeGame(withPause)
    runTo(withPause, TOTAL, pausedJournal)

    expect(withPause).toEqual(plain)
    expect(pausedJournal).toEqual(plainJournal)
    // Anti-vacuity: a lock happened on both sides of the pause window.
    const lockAt = (predicate: (tick: number) => boolean): boolean =>
      pausedJournal.some(
        (e) => predicate(e.tick) && e.events.some((ev) => ev.type === 'pieceLocked'),
      )
    expect(lockAt((tick) => tick <= PAUSE_AT)).toBe(true)
    expect(lockAt((tick) => tick > PAUSE_AT)).toBe(true)
  })
})

// --- Phase 6 CP1: restart = createGame(freshSeed) — exhaustive freshness ---

describe('createGame full freshness (phase 6: restart resets everything)', () => {
  it('starts pristine in every field (exhaustive restart-reset contract)', () => {
    const game = createGame(SEED)
    // Key inventory: adding a GameState field forces this test to be revisited.
    expect(Object.keys(game).sort()).toEqual([
      'active',
      'backToBack',
      'bag',
      'board',
      'combo',
      'gravityAcc',
      'hold',
      'holdUsed',
      'level',
      'lines',
      'maxCombo',
      'mode',
      'piecesPlaced',
      'queue',
      'rngState',
      'score',
      'softDropping',
      'status',
      'tetrisCount',
      'tickCount',
      'tspinCount',
    ])
    expect(game.status).toBe('playing')
    expect(game.mode).toBe('marathon')
    expect(game.tickCount).toBe(0)
    expect(game.score).toBe(0)
    expect(game.lines).toBe(0)
    expect(game.level).toBe(1)
    expect(game.backToBack).toBe(false)
    expect(game.combo).toBe(-1)
    expect(game.softDropping).toBe(false)
    expect(game.gravityAcc).toBe(0)
    expect(game.piecesPlaced).toBe(0)
    expect(game.tetrisCount).toBe(0)
    expect(game.tspinCount).toBe(0)
    expect(game.maxCombo).toBe(0)
    expect(game.hold).toBeNull()
    expect(game.holdUsed).toBe(false)
    expect(game.queue).toHaveLength(QUEUE_LENGTH)
    // The stack is empty: the active piece is never written into the board.
    expect([...game.board].every((cell) => cell === 0)).toBe(true)
    // The active piece sits at its spawn anchor with pristine lock state.
    expect(game.active).not.toBeNull()
    if (!game.active) return
    const anchor = spawnAnchor(game.active.pieceId)
    expect(game.active).toEqual(
      makeActivePiece(game.active.pieceId, 0, anchor.col, anchor.row),
    )
    // The whole first 7-bag is dealt without loss or duplication:
    // 1 active + 5 queue + 1 bag remainder = a permutation of all 7 ids.
    expect([game.active.pieceId, ...game.queue, ...game.bag].sort((a, b) => a - b)).toEqual([
      ...PIECE_IDS,
    ])
    // The rng advanced by EXACTLY one bag refill from the given seed.
    expect(game.rngState).toBe(refillBag(SEED).state)
  })

  it('different seeds actually change the opening deal', () => {
    const a = createGame(1)
    const b = createGame(2)
    expect([a.active?.pieceId, ...a.queue]).not.toEqual([b.active?.pieceId, ...b.queue])
  })
})

// --- Phase 7 CP1: new events for audio/effects (written BEFORE the code) ---

describe('pieceMoved (phase 7 CP1)', () => {
  it('emits with the direction on a successful move, and not when blocked', () => {
    const game = createGame(SEED)
    game.active = makeActivePiece(7, 0, 0, 10) // L at the left wall
    expect(tickGame(game, ['moveLeft'])).toEqual([]) // blocked: no event
    const events = tickGame(game, ['moveRight'])
    expect(events).toContainEqual({ type: 'pieceMoved', dir: 1 })
    expect(tickGame(game, ['moveLeft'])).toContainEqual({ type: 'pieceMoved', dir: -1 })
  })

  it('gravity descent emits no pieceMoved and no softDropped without soft drop', () => {
    const game = createGame(SEED)
    const rowBefore = game.active?.row
    // 60 ticks at level 1: exactly one gravity descent happens in there.
    const events = tickN(game, 60)
    expect(events.some((e) => e.type === 'pieceMoved')).toBe(false)
    expect(events.some((e) => e.type === 'softDropped')).toBe(false)
    if (rowBefore === undefined) throw new Error('no active piece')
    expect(game.active?.row).toBe(rowBefore - 1) // it DID descend (anti-vacuous)
  })
})

describe('pieceRotated (phase 7 CP1)', () => {
  it('emits on a successful rotation and not on a blocked one', () => {
    const game = createGame(SEED)
    game.active = makeActivePiece(3, 0, 3, 10) // free-floating T
    expect(tickGame(game, ['rotateCW'])).toContainEqual({ type: 'pieceRotated', rotation: 1 })
    expect(tickGame(game, ['rotateCCW'])).toContainEqual({ type: 'pieceRotated', rotation: 0 })
  })

  it('a kicked rotation emits pieceRotated but NEVER pieceMoved (kick shift ≠ move)', () => {
    const game = createGame(SEED)
    // Vertical I hugging the left wall (anchor col −2): in-place rotation is
    // blocked, SRS kicks it away from the wall (phase 3 CP2 behavioural case).
    game.active = makeActivePiece(1, 1, -2, 10)
    const colBefore = game.active.col
    const events = tickGame(game, ['rotateCW'])
    expect(events.some((e) => e.type === 'pieceRotated')).toBe(true)
    expect(events.some((e) => e.type === 'pieceMoved')).toBe(false)
    expect(game.active?.col).not.toBe(colBefore) // the kick really shifted it
  })

  it('hold emits neither pieceMoved nor pieceRotated', () => {
    const game = createGame(SEED)
    const events = tickGame(game, ['hold'])
    expect(events.some((e) => e.type === 'pieceMoved' || e.type === 'pieceRotated')).toBe(false)
    expect(events.some((e) => e.type === 'pieceHeld')).toBe(true)
  })
})

describe('softDropped (phase 7 CP1): ONE aggregate per tick', () => {
  it('level 1: fires {rows: 1} exactly on the descending tick (every 3rd)', () => {
    const game = createGame(SEED)
    expect(tickGame(game, ['softDropOn']).some((e) => e.type === 'softDropped')).toBe(false)
    expect(tickGame(game, []).some((e) => e.type === 'softDropped')).toBe(false)
    expect(tickGame(game, [])).toContainEqual({ type: 'softDropped', rows: 1 })
  })

  it('high gravity: multiple rows collapse into a SINGLE event with the row count', () => {
    const game = createGame(SEED)
    game.level = 10
    const expectedRows = Math.floor(
      (gravityUnitsPerTick(10) * SOFT_DROP_FACTOR) / GRAVITY_UNITS_PER_ROW,
    )
    expect(expectedRows).toBeGreaterThanOrEqual(2) // anti-vacuous: really multi-row
    const events = tickGame(game, ['softDropOn'])
    const dropEvents = events.filter((e) => e.type === 'softDropped')
    expect(dropEvents).toEqual([{ type: 'softDropped', rows: expectedRows }])
  })
})

describe('pieceLocked.cells & linesCleared.cellColors (phase 7 CP1)', () => {
  it('pieceLocked carries the exact locked cells (golden: L at spawn)', () => {
    const game = createGame(DEFAULT_SEED) // active: L (id 7) at anchor (3,19)
    const events = lockActivePiece(game)
    const locked = events.find((e) => e.type === 'pieceLocked')
    expect(locked).toBeDefined()
    if (locked?.type !== 'pieceLocked') return
    const sorted = [...locked.cells].sort((a, b) => a[0] - b[0] || a[1] - b[1])
    // Independent golden: L spawn cells (see goldenSpawnCells above).
    expect(sorted).toEqual([[3, 20], [4, 20], [5, 20], [5, 21]])
  })

  it('linesCleared carries the cleared rows contents, aligned with rows (non-adjacent)', () => {
    const game = createGame(SEED)
    const p0 = [1, 2, 3, 4, 5, 6, 7, 1, 2, 3]
    const p2 = [7, 6, 5, 4, 3, 2, 1, 7, 6, 5]
    p0.forEach((id, col) => setCell(game.board, col, 0, id))
    p2.forEach((id, col) => setCell(game.board, col, 2, id))
    game.active = makeActivePiece(3, 0, 3, 10) // locks high, completes nothing new
    const events = lockActivePiece(game)
    const cleared = events.find((e) => e.type === 'linesCleared')
    expect(cleared).toBeDefined()
    if (cleared?.type !== 'linesCleared') return
    expect(cleared.rows).toEqual([0, 2])
    expect(cleared.cellColors).toEqual([p0, p2])
    // Payload is a snapshot, not a live view: the board has shifted already.
    expect(getCell(game.board, 0, 0)).not.toBe(p0[0])
  })
})

// --- T-spin detection wiring (phase 7b CP1) -------------------------------
// Scoring is unchanged this checkpoint; CP1 only tracks the rotation flag and
// emits the tSpin event. Golden corner→variant boards live in tspin.test.ts.
import type { RotationState } from './pieces'

describe('T-spin detection wiring (phase 7b CP1)', () => {
  const openT = (rot: RotationState = 0): GameState => {
    const game = createGame(SEED)
    game.active = makeActivePiece(3, rot, 3, 10)
    game.gravityAcc = 0
    return game
  }
  const activeOf = (g: GameState) => {
    if (!g.active) throw new Error('no active piece')
    return g.active
  }

  it('a fresh piece tracks no rotation (flag false, kick null)', () => {
    const a = activeOf(openT())
    expect(a.lastActionRotation).toBe(false)
    expect(a.lastKickTest).toBe(null)
  })

  it('a successful rotation sets the flag and records the kick test', () => {
    const game = openT(0)
    tickGame(game, ['rotateCW'])
    const a = activeOf(game)
    expect(a.lastActionRotation).toBe(true)
    expect(a.lastKickTest).toBe(1) // open space → kick test 1 (no shift)
  })

  it('a successful move clears the rotation flag', () => {
    const game = openT(0)
    tickGame(game, ['rotateCW'])
    tickGame(game, ['moveLeft'])
    const a = activeOf(game)
    expect(a.lastActionRotation).toBe(false)
    expect(a.lastKickTest).toBe(null)
  })

  it('a gravity descent clears the rotation flag', () => {
    const game = openT(0)
    tickGame(game, ['rotateCW'])
    game.gravityAcc = GRAVITY_UNITS_PER_ROW - gravityUnitsPerTick(game.level)
    tickGame(game, []) // this tick descends one row
    const a = activeOf(game)
    expect(a.lastActionRotation).toBe(false)
    expect(a.lastKickTest).toBe(null)
  })

  // Lock integration: a T seated at a 3-corner pose emits tSpin.
  const seatT = (rot: RotationState, col: number, row: number, cells: Array<[number, number]>): GameState => {
    const game = createGame(SEED)
    game.active = makeActivePiece(3, rot, col, row)
    game.active.lastActionRotation = true
    game.active.lastKickTest = 1
    for (const [c, r] of cells) setCell(game.board, c, r, 7)
    return game
  }
  const tSpinOf = (events: TickEvent[]): TickEvent | undefined =>
    events.find((e) => e.type === 'tSpin')

  it('lock emits tSpin{full,0} for a rotated T with both fronts + a back', () => {
    const game = seatT(2, 3, 5, [[3, 5], [5, 5], [3, 7]])
    expect(tSpinOf(lockActivePiece(game))).toEqual({ type: 'tSpin', variant: 'full', lines: 0 })
  })

  it('lock emits tSpin{mini,0} for one front + two backs', () => {
    const game = seatT(2, 3, 5, [[3, 5], [3, 7], [5, 7]])
    expect(tSpinOf(lockActivePiece(game))).toEqual({ type: 'tSpin', variant: 'mini', lines: 0 })
  })

  it('no tSpin when the last action was not a rotation', () => {
    const game = seatT(2, 3, 5, [[3, 5], [5, 5], [3, 7]])
    activeOf(game).lastActionRotation = false
    expect(tSpinOf(lockActivePiece(game))).toBeUndefined()
  })

  it('tSpin carries the cleared-line count (T-spin single)', () => {
    // rot 2 at (0,0): T fills (1,0) in row 0. Row 0 filled elsewhere → clears 1.
    // Fronts BL(0,0)/BR(2,0) come from the row-0 fill; back TL(0,2) seeded.
    const rowFill: Array<[number, number]> = [0, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => [c, 0])
    const game = seatT(2, 0, 0, [...rowFill, [0, 2]])
    const events = lockActivePiece(game)
    expect(tSpinOf(events)).toEqual({ type: 'tSpin', variant: 'full', lines: 1 })
    expect(events.some((e) => e.type === 'linesCleared')).toBe(true)
  })

  it('hard drop preserves the rotation flag through to the lock', () => {
    // A grounded T (support under its bottom cell) hard-dropped 0 rows must
    // still detect. Only (4,0) is filled — no full row, so 0 lines clear.
    const game = createGame(SEED)
    setCell(game.board, 4, 0, 7) // support directly under the T's bottom cell
    game.active = makeActivePiece(3, 2, 3, 1)
    activeOf(game).lastActionRotation = true
    activeOf(game).lastKickTest = 1
    for (const [c, r] of [[3, 1], [5, 1], [3, 3]] as Array<[number, number]>) setCell(game.board, c, r, 7)
    expect(tSpinOf(tickGame(game, ['hardDrop']))).toEqual({ type: 'tSpin', variant: 'full', lines: 0 })
  })

  // Coverage gap found by mutation (pre-release audit): the mini→full promotion
  // is pinned only by tspin.test.ts, which HAND-FEEDS lastKickTest = 5. Nothing
  // ever drove a rotation that actually reaches the far kick, so "never try the
  // 5th kick" and "clamp the reported kick index to 4" both survived the suite
  // even though they would silently kill every TST promotion in play. This runs
  // the whole chain for real: rotateCW → srs kick 5 → active.lastKickTest →
  // detectSpin → tSpin event.
  it('a real kick-5 rotation promotes a mini T-spin to FULL, end to end', () => {
    const game = createGame(SEED)
    // (4,10) kills kicks 1 and 4; (3,12) kills kicks 2 and 3 → the rotation
    // lands on kick 5, anchor (2,8). Corners of the resulting centre (3,9) are
    // (2,8) (4,8) (2,10) (4,10): three filled → T-spin; of the two FRONT corners
    // for rotation R — (4,10) and (4,8) — only one is filled, so this is a MINI
    // that solely the kick-5 promotion can turn into a full. (3,7) grounds it.
    for (const [c, r] of [[4, 10], [3, 12], [2, 8], [2, 10], [3, 7]] as Array<[number, number]>) {
      setCell(game.board, c, r, 7)
    }
    game.active = makeActivePiece(3, 0, 3, 10)
    game.gravityAcc = 0

    tickGame(game, ['rotateCW'])
    const a = activeOf(game)
    expect(a.rotation).toBe(1)
    expect([a.col, a.row]).toEqual([2, 8])
    expect(a.lastKickTest).toBe(5) // the index survived srs → gameState
    expect(a.lastActionRotation).toBe(true)

    expect(tSpinOf(lockActivePiece(game))).toEqual({ type: 'tSpin', variant: 'full', lines: 0 })
  })

  // Coverage gap found by mutation: counting every DIFFICULT clear as a Tetris
  // survived the suite, because the only multi-line rigs are actual Tetrises.
  // The Game Over screen shows this number to the player, so it must mean
  // "four-line clears", not "clears that armed back-to-back".
  it('tetrisCount counts FOUR-line clears only, not every "difficult" clear', () => {
    // A T-spin Single: difficult (it arms B2B) but emphatically not a Tetris.
    const rowFill: Array<[number, number]> = [0, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => [c, 0])
    const game = seatT(2, 0, 0, [...rowFill, [0, 2]])
    const events = lockActivePiece(game)
    expect(tSpinOf(events)).toEqual({ type: 'tSpin', variant: 'full', lines: 1 })
    expect(game.lines).toBe(1)
    expect(game.backToBack).toBe(true) // it IS difficult…
    expect(game.tetrisCount).toBe(0) // …and it is NOT a Tetris
    expect(game.tspinCount).toBe(1)
  })

  it('a real four-line clear is the only thing that raises tetrisCount', () => {
    const game = createGame(DEFAULT_SEED)
    clearRig(game, 4)
    expect(game.lines).toBe(4)
    expect(game.tetrisCount).toBe(1)
    expect(game.tspinCount).toBe(0)
  })

  it('…and the SAME pose is only a mini without the far kick (the promotion is what did it)', () => {
    const game = createGame(SEED)
    for (const [c, r] of [[4, 10], [3, 12], [2, 8], [2, 10], [3, 7]] as Array<[number, number]>) {
      setCell(game.board, c, r, 7)
    }
    game.active = makeActivePiece(3, 1, 2, 8) // identical placement…
    activeOf(game).lastActionRotation = true
    activeOf(game).lastKickTest = 1 // …reached by a near kick instead
    expect(tSpinOf(lockActivePiece(game))).toEqual({ type: 'tSpin', variant: 'mini', lines: 0 })
  })
})

describe('T-spin determinism (phase 7b CP1)', () => {
  it('a scripted T-spin is slice-invariant in both state and journal', () => {
    // 3 corners of a T at rot2/(3,0); the T starts at rot1/(3,0) so a single
    // rotateCW twists it in place (kick test 1) into the slot → full T-spin.
    const seedTSpin = (game: GameState): void => {
      setCell(game.board, 3, 0, 7) // BL front
      setCell(game.board, 5, 0, 7) // BR front
      setCell(game.board, 3, 2, 7) // TL back
      game.active = makeActivePiece(3, 1, 3, 0)
    }
    const script: ScriptEntry[] = [
      { tick: 1, commands: ['rotateCW'] },
      { tick: 2, commands: ['hardDrop'] },
    ]
    const oneByOne = runScripted(DEFAULT_SEED, script, 2, [1], seedTSpin)
    const bigFrame = runScripted(DEFAULT_SEED, script, 2, [60], seedTSpin)
    const ragged = runScripted(DEFAULT_SEED, script, 2, [1, 3, 7, 2], seedTSpin)

    expect(bigFrame.state).toEqual(oneByOne.state)
    expect(ragged.state).toEqual(oneByOne.state)
    expect(bigFrame.journal).toEqual(oneByOne.journal)
    expect(ragged.journal).toEqual(oneByOne.journal)

    // Anti-vacuity: the tSpin (full, 0 lines) actually fired in the journal.
    const spins = oneByOne.journal.flatMap((j) => j.events).filter((e) => e.type === 'tSpin')
    expect(spins).toEqual([{ type: 'tSpin', variant: 'full', lines: 0 }])
  })
})

// --- T-spin scoring + combo integration (phase 7b CP2) --------------------
describe('T-spin scoring & combo (phase 7b CP2)', () => {
  const spinGame = (rot: RotationState, col: number, row: number): GameState => {
    const game = createGame(DEFAULT_SEED)
    game.active = makeActivePiece(3, rot, col, row)
    const a = game.active
    a.lastActionRotation = true
    a.lastKickTest = 1
    return game
  }
  const fillExcept = (game: GameState, row: number, except: number[]): void => {
    for (let c = 0; c < 10; c++) if (!except.includes(c)) setCell(game.board, c, row, 7)
  }
  const findT = (events: TickEvent[]) => events.find((e) => e.type === 'tSpin')

  it('T-spin Single (full) scores 800 and arms back-to-back', () => {
    const game = spinGame(2, 0, 0) // rot2, point down
    fillExcept(game, 0, [1]) // row 0 clears; BL(0,0)/BR(2,0) become the fronts
    setCell(game.board, 0, 2, 7) // TL back corner
    const before = game.score
    const events = lockActivePiece(game)
    expect(game.score - before).toBe(800)
    expect(game.backToBack).toBe(true)
    expect(findT(events)).toEqual({ type: 'tSpin', variant: 'full', lines: 1 })
  })

  it('T-spin Double (full) scores 1200', () => {
    const game = spinGame(2, 0, 0)
    fillExcept(game, 0, [1])
    fillExcept(game, 1, [0, 1, 2])
    setCell(game.board, 0, 2, 7)
    const before = game.score
    const events = lockActivePiece(game)
    expect(game.score - before).toBe(1200)
    expect(findT(events)).toEqual({ type: 'tSpin', variant: 'full', lines: 2 })
  })

  it('T-spin Triple (full, vertical T) scores 1600', () => {
    const game = spinGame(1, 0, 0) // rot1, point right, spans 3 rows
    fillExcept(game, 0, [1])
    fillExcept(game, 1, [1, 2])
    fillExcept(game, 2, [1])
    const before = game.score
    const events = lockActivePiece(game)
    expect(game.score - before).toBe(1600)
    expect(findT(events)).toEqual({ type: 'tSpin', variant: 'full', lines: 3 })
  })

  it('a 0-line full T-spin scores 400, emits no linesCleared, leaves B2B, breaks combo', () => {
    const game = spinGame(2, 3, 5)
    game.backToBack = true
    game.combo = 4
    for (const [c, r] of [[3, 5], [5, 5], [3, 7]] as Array<[number, number]>) setCell(game.board, c, r, 7)
    const before = game.score
    const events = lockActivePiece(game)
    expect(game.score - before).toBe(400)
    expect(events.some((e) => e.type === 'linesCleared')).toBe(false)
    expect(game.backToBack).toBe(true) // a 0-line spin never touches B2B
    expect(game.combo).toBe(-1) // …but 0 lines breaks the combo
    expect(findT(events)).toEqual({ type: 'tSpin', variant: 'full', lines: 0 })
  })

  it('a 0-line mini T-spin scores 100', () => {
    const game = spinGame(2, 3, 5)
    for (const [c, r] of [[3, 5], [3, 7], [5, 7]] as Array<[number, number]>) setCell(game.board, c, r, 7)
    const before = game.score
    const events = lockActivePiece(game)
    expect(game.score - before).toBe(100)
    expect(findT(events)).toEqual({ type: 'tSpin', variant: 'mini', lines: 0 })
  })

  it('combo starts at -1 and rises with each consecutive clear', () => {
    const game = createGame(DEFAULT_SEED)
    expect(game.combo).toBe(-1)
    const e1 = clearRig(game, 1)
    expect(game.combo).toBe(0)
    expect(game.score).toBe(100)
    expect(e1.some((e) => e.type === 'combo')).toBe(false) // combo 0 → no event
    game.board.fill(0)
    const e2 = clearRig(game, 1)
    expect(game.combo).toBe(1)
    expect(game.score).toBe(250) // +100 +50 combo
    expect(e2).toContainEqual({ type: 'combo', count: 1 })
    game.board.fill(0)
    const e3 = clearRig(game, 1)
    expect(game.combo).toBe(2)
    expect(game.score).toBe(450) // +100 +100 combo
    expect(e3).toContainEqual({ type: 'combo', count: 2 })
  })

  it('a lock without a clear breaks the combo', () => {
    const game = createGame(DEFAULT_SEED)
    clearRig(game, 1)
    game.board.fill(0)
    clearRig(game, 1)
    expect(game.combo).toBe(1)
    game.board.fill(0)
    game.active = makeActivePiece(3, 0, 3, 5) // T high, clears nothing, not a spin
    lockActivePiece(game)
    expect(game.combo).toBe(-1)
  })

  it('B2B survives Tetris → TSD → Tetris, and the TSD takes the ×1.5 bonus', () => {
    const game = createGame(DEFAULT_SEED)
    clearRig(game, 4) // Tetris: B2B armed, combo 0
    expect(game.backToBack).toBe(true)
    game.board.fill(0)
    // TSD after a Tetris → difficult chain continues, b2b bonus applies.
    const tsdBefore = game.score
    game.active = makeActivePiece(3, 2, 0, 0)
    game.active.lastActionRotation = true
    game.active.lastKickTest = 1
    fillExcept(game, 0, [1])
    fillExcept(game, 1, [0, 1, 2])
    setCell(game.board, 0, 2, 7)
    const tsdEvents = lockActivePiece(game)
    expect(game.backToBack).toBe(true) // TSD is difficult → chain lives
    expect(tsdEvents).toContainEqual(
      expect.objectContaining({ type: 'linesCleared', tetris: false, b2bBonus: true }),
    )
    expect(findT(tsdEvents)).toEqual({ type: 'tSpin', variant: 'full', lines: 2 })
    expect(game.score - tsdBefore).toBe(1850) // 1200 ×1.5 = 1800 + combo(1)=50
    game.board.fill(0)
    clearRig(game, 4) // third difficult clear: B2B still alive
    expect(game.backToBack).toBe(true)
  })
})

describe('T-spin + combo determinism (phase 7b CP2)', () => {
  it('a scripted T-spin Single that scores a combo is slice-invariant (state AND journal)', () => {
    // Row 0 filled except col 4 (the T's landing cell); a rotateCW twists the
    // T in place into the 3-corner slot and the hard drop clears row 0 → a full
    // T-spin Single. combo preset to 0 → this clear becomes combo 1, so BOTH a
    // tSpin and a combo event must appear, identically under any frame slicing.
    const seedTSpinCombo = (game: GameState): void => {
      for (let c = 0; c < 10; c++) if (c !== 4) setCell(game.board, c, 0, 7)
      setCell(game.board, 3, 2, 7) // TL back corner
      game.active = makeActivePiece(3, 1, 3, 0)
      game.combo = 0
    }
    const script: ScriptEntry[] = [
      { tick: 1, commands: ['rotateCW'] },
      { tick: 2, commands: ['hardDrop'] },
    ]
    const oneByOne = runScripted(DEFAULT_SEED, script, 2, [1], seedTSpinCombo)
    const bigFrame = runScripted(DEFAULT_SEED, script, 2, [60], seedTSpinCombo)
    const ragged = runScripted(DEFAULT_SEED, script, 2, [1, 3, 7, 2], seedTSpinCombo)

    expect(bigFrame.state).toEqual(oneByOne.state)
    expect(ragged.state).toEqual(oneByOne.state)
    expect(bigFrame.journal).toEqual(oneByOne.journal)
    expect(ragged.journal).toEqual(oneByOne.journal)

    // Anti-vacuity: the journal must carry BOTH new events.
    const events = oneByOne.journal.flatMap((j) => j.events)
    expect(events).toContainEqual({ type: 'tSpin', variant: 'full', lines: 1 })
    expect(events).toContainEqual({ type: 'combo', count: 1 })
  })
})
