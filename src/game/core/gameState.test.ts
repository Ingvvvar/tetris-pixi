import { describe, expect, it } from 'vitest'
import { pieceCells, getCell, setCell } from './board'
import { DEFAULT_SEED, SPAWN_COL } from './constants'
import { PIECE_IDS } from './pieces'
import type { PieceId } from './pieces'
import {
  createGame,
  lockActivePiece,
  spawnAnchor,
  spawnPiece,
  tickGame,
  type GameState,
} from './gameState'

const SEED = 20260709

/** Runs totalTicks in frame-sized chunks (cycled), snapshotting the final state. */
function chunkedRun(chunkSizes: number[], totalTicks: number): GameState {
  const game = createGame(SEED)
  let done = 0
  for (let i = 0; done < totalTicks; i++) {
    const chunk = Math.min(chunkSizes[i % chunkSizes.length], totalTicks - done)
    for (let t = 0; t < chunk; t++) tickGame(game)
    done += chunk
  }
  // tickGame mutates: snapshot by value, never by reference.
  return structuredClone(game)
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
    const events = tickGame(game)
    expect(Array.isArray(events)).toBe(true)
    expect(game.tickCount).toBe(1)
    tickGame(game)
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
    expect(events).toEqual([{ type: 'pieceSpawned', pieceId: 3 }])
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
    // (5,20): with no gravity every piece locks at spawn, so the very next
    // spawn is a block out — the integration scenario of SPEC §8.
    expect(events).toEqual([{ type: 'gameOver', reason: 'blockOut' }])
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
      expect(tickGame(game)).toEqual([])
    }
    expect(game).toEqual(frozen)
  })
})
