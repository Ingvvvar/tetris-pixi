import { describe, expect, it } from 'vitest'
import { pieceCells, getCell, setCell } from './board'
import { DEFAULT_SEED, SPAWN_COL } from './constants'
import { PIECE_IDS } from './pieces'
import type { PieceId } from './pieces'
import {
  createGame,
  dropRow,
  lockActivePiece,
  spawnAnchor,
  spawnPiece,
  tickGame,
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
    // First bag for the default seed (bag.test.ts golden): [7,3,2,5,1,4,6].
    expect(game.active).toEqual({ pieceId: 7, rotation: 0, ...spawnAnchor(7) })
    expect(game.bag).toEqual([3, 2, 5, 1, 4, 6])
  })

  it('defaults to DEFAULT_SEED when called without a seed', () => {
    expect(createGame()).toEqual(createGame(DEFAULT_SEED))
  })

  it('creates fully independent instances: mutating one never leaks into the other', () => {
    const a = createGame(SEED)
    const b = createGame(SEED)
    setCell(a.board, 0, 0, 5)
    a.bag.pop()
    if (a.active) a.active.col = 9
    expect(b.board.every((cell) => cell === 0)).toBe(true)
    expect(b.bag).toHaveLength(6)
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
    const events = spawnPiece(game)
    expect(events).toEqual([{ type: 'gameOver', reason: 'blockOut' }])
    expect(game.status).toBe('gameover')
    expect(game.active).toBeNull()
    expect(game.board).toEqual(before)
    // The blocked piece never entered play: it is not consumed from the bag.
    expect(game.bag).toEqual(bagBefore)
  })

  it('throws when a piece is already active (callers must lock or clear first)', () => {
    const game = createGame(DEFAULT_SEED)
    expect(game.active).not.toBeNull()
    expect(() => spawnPiece(game)).toThrow()
  })

  it('throws after game over instead of mutating the frozen state', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // block out (no gravity: next spawn overlaps)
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
      { type: 'pieceLocked', pieceId: 7 },
      { type: 'pieceSpawned', pieceId: 3 },
    ])
    expect(game.status).toBe('playing')
    // L anchored at (0,0) writes (0,1)(1,1)(2,1)(2,2) with id 7.
    expect(getCell(game.board, 0, 1)).toBe(7)
    expect(getCell(game.board, 1, 1)).toBe(7)
    expect(getCell(game.board, 2, 1)).toBe(7)
    expect(getCell(game.board, 2, 2)).toBe(7)
    // The next piece (T) is live at its spawn anchor and the bag advanced.
    expect(game.active).toEqual({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
    expect(game.bag).toEqual([2, 5, 1, 4, 6])
  })

  it('locks the active piece into the stack and spawns the next one', () => {
    const game = createGame(DEFAULT_SEED) // active: L at spawn
    const events = lockActivePiece(game)
    // L's spawn cells are written with its id...
    expect(getCell(game.board, 3, 20)).toBe(7)
    expect(getCell(game.board, 4, 20)).toBe(7)
    expect(getCell(game.board, 5, 20)).toBe(7)
    expect(getCell(game.board, 5, 21)).toBe(7)
    // ...and the next spawn (T) overlaps the fresh stack at (3,20)/(4,20)/
    // (5,20): every piece locked at spawn makes the very next spawn a
    // block out — the integration scenario of SPEC §8.
    expect(events).toEqual([
      { type: 'pieceLocked', pieceId: 7 },
      { type: 'gameOver', reason: 'blockOut' },
    ])
    expect(game.status).toBe('gameover')
    expect(game.active).toBeNull()
  })

  it('throws when there is no active piece', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = null
    expect(() => lockActivePiece(game)).toThrow()
  })

  it('throws after game over', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // triggers block out (see above)
    expect(game.status).toBe('gameover')
    expect(() => lockActivePiece(game)).toThrow()
  })
})

describe('game over freeze', () => {
  it('tickGame after game over changes nothing and emits nothing', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // block out
    expect(game.status).toBe('gameover')
    const frozen = structuredClone(game)
    for (let i = 0; i < 120; i++) {
      expect(tickGame(game, [])).toEqual([])
    }
    expect(game).toEqual(frozen)
  })

  it('ignores commands after game over', () => {
    const game = createGame(DEFAULT_SEED)
    lockActivePiece(game) // block out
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
    game.active = { pieceId: 1, rotation: 1, col: -1, row: 5 } // I-R: column at bbox x=2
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
    game.active = { pieceId: 3, rotation: 1, col: -1, row: 10 } // T-R at the left wall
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
    game.active = { pieceId: 1, rotation: 1, col: 2, row: 9 }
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
    expect(game.active).toEqual({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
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

  it('soft drop rests on the floor without sinking or locking (CP1)', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['softDropOn'])
    tickN(game, 100) // 20 rows × 3 ticks — more than enough to land
    expect(game.active?.row).toBe(-1) // L cells at rows 0..1
    expect(game.status).toBe('playing')
    tickN(game, 50)
    expect(game.active?.row).toBe(-1)
  })

  it('does not bank gravity while resting: stepping off a ledge falls one row at a time', () => {
    const game = createGame(DEFAULT_SEED)
    // T resting on a one-cell pillar under its (4,11) cell (tests may poke state).
    game.active = { pieceId: 3, rotation: 0, col: 3, row: 10 }
    setCell(game.board, 4, 10, 1)
    tickN(game, 130) // resting: the accumulator must cycle, not accumulate
    expect(game.active?.row).toBe(10)
    tickGame(game, ['moveLeft']) // tick 131: cells at cols 2..4 — still on the pillar
    tickGame(game, ['moveLeft']) // tick 132: cells at cols 1..3 — hanging free
    tickN(game, 47) // ticks 133..179
    expect(game.active?.row).toBe(10) // a banked backlog would have dropped it already
    tickN(game, 1) // tick 180: exactly one row
    expect(game.active?.row).toBe(9)
    tickN(game, 59)
    expect(game.active?.row).toBe(9)
    tickN(game, 1)
    expect(game.active?.row).toBe(8)
  })
})

describe('hardDrop (CP1)', () => {
  it('teleports to the drop row, locks immediately and spawns the next piece', () => {
    const game = createGame(DEFAULT_SEED)
    const events = tickGame(game, ['hardDrop'])
    expect(events).toEqual([
      { type: 'hardDropped', rows: 20 },
      { type: 'pieceLocked', pieceId: 7 },
      { type: 'pieceSpawned', pieceId: 3 },
    ])
    // L locked at the floor: anchor (3,−1) → cells (3,0)(4,0)(5,0)(5,1).
    expect(getCell(game.board, 3, 0)).toBe(7)
    expect(getCell(game.board, 4, 0)).toBe(7)
    expect(getCell(game.board, 5, 0)).toBe(7)
    expect(getCell(game.board, 5, 1)).toBe(7)
    expect(game.active).toEqual({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
  })

  it('locks with rows=0 when the piece is already resting', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = { pieceId: 3, rotation: 0, col: 3, row: 10 }
    setCell(game.board, 4, 10, 1)
    const events = tickGame(game, ['hardDrop'])
    expect(events[0]).toEqual({ type: 'hardDropped', rows: 0 })
    expect(getCell(game.board, 3, 11)).toBe(3)
  })

  it('aborts the rest of the tick: commands after hardDrop are dropped', () => {
    const game = createGame(DEFAULT_SEED)
    tickGame(game, ['hardDrop', 'moveLeft'])
    // The freshly spawned piece must NOT inherit the old piece's input tail.
    expect(game.active).toEqual({ pieceId: 3, rotation: 0, ...spawnAnchor(3) })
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
})

describe('resting behaviour (CP1 contract)', () => {
  it('a resting piece is not locked within the first 29 ticks of contact', () => {
    // Forward-compatible with CP3: lock delay locks no earlier than tick 30.
    const game = createGame(DEFAULT_SEED)
    game.active = { pieceId: 3, rotation: 0, col: 3, row: 10 }
    setCell(game.board, 4, 10, 1)
    tickN(game, 29)
    expect(game.active).not.toBeNull()
    expect(game.status).toBe('playing')
  })

  it('CP1 only (replaced by lock-delay timelines in CP3): rests indefinitely', () => {
    const game = createGame(DEFAULT_SEED)
    game.active = { pieceId: 3, rotation: 0, col: 3, row: 10 }
    setCell(game.board, 4, 10, 1)
    tickN(game, 1000)
    expect(game.active?.row).toBe(10)
  })
})
