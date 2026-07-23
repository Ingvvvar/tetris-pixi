import { describe, expect, it } from 'vitest'
import { createBoard, setCell } from './board'
import { SPRINT_TARGET_LINES, TICK_MS, ULTRA_LIMIT_TICKS } from './constants'
import {
  createGame,
  lockActivePiece,
  makeActivePiece,
  tickGame,
  type GameState,
} from './gameState'
import { GAME_MODES, elapsedMs, remainingTicks } from './modes'

// A single-line clear on a lock: cols 0-8 of `row` are filled, a vertical I
// (rotation 1) dropped into col 9 completes exactly that row.
function stageSingleClear(game: GameState, row: number): void {
  for (let c = 0; c < 9; c++) setCell(game.board, c, row, 1)
  game.active = makeActivePiece(1, 1, 7, row) // I-R fills col 9 at [row..row+3]
}

describe('game modes — construction & fields', () => {
  it('defaults to marathon', () => {
    expect(createGame(1).mode).toBe('marathon')
  })

  it('accepts an explicit mode', () => {
    expect(createGame(1, 'sprint').mode).toBe('sprint')
    expect(createGame(1, 'ultra').mode).toBe('ultra')
  })

  it('lists exactly the three modes, marathon first (the default)', () => {
    expect(GAME_MODES).toEqual(['marathon', 'sprint', 'ultra'])
  })

  it('stat counters start at zero', () => {
    const g = createGame(1)
    expect(g.piecesPlaced).toBe(0)
    expect(g.tetrisCount).toBe(0)
    expect(g.tspinCount).toBe(0)
    expect(g.maxCombo).toBe(0)
  })

  it('pins the mode parameters (validation before data)', () => {
    expect(SPRINT_TARGET_LINES).toBe(40)
    expect(ULTRA_LIMIT_TICKS).toBe(7200) // 120 s × 60 Hz
  })
})

describe('stat counters — deterministic, incremented in core', () => {
  it('piecesPlaced increments on every lock', () => {
    const g = createGame(1)
    tickGame(g, ['hardDrop']) // drop the spawn to the floor and lock it
    expect(g.piecesPlaced).toBe(1)
    tickGame(g, ['hardDrop'])
    expect(g.piecesPlaced).toBe(2)
  })

  it('tetrisCount counts 4-line clears only', () => {
    const g = createGame(1)
    for (let r = 0; r < 4; r++) for (let c = 0; c < 9; c++) setCell(g.board, c, r, 1)
    g.active = makeActivePiece(1, 1, 7, 0) // vertical I clears rows 0-3 = a Tetris
    lockActivePiece(g)
    expect(g.tetrisCount).toBe(1)
    expect(g.tspinCount).toBe(0)
  })

  it('a single-line clear does not count as a Tetris', () => {
    const g = createGame(1)
    stageSingleClear(g, 0)
    lockActivePiece(g)
    expect(g.tetrisCount).toBe(0)
  })

  it('maxCombo tracks the longest chain (two consecutive clears → 1)', () => {
    const g = createGame(1)
    // combo is game state and persists across locks; reset the board between
    // staged clears so the previous clearing piece's residue does not block.
    stageSingleClear(g, 0)
    lockActivePiece(g) // first clear: combo 0
    expect(g.maxCombo).toBe(0)
    g.board = createBoard()
    stageSingleClear(g, 0)
    lockActivePiece(g) // second consecutive clear: combo 1
    expect(g.combo).toBe(1)
    expect(g.maxCombo).toBe(1)
    // A clear-nothing lock (an O low in the field) breaks the chain; the peak holds.
    g.board = createBoard()
    g.active = makeActivePiece(2, 0, 4, 0)
    lockActivePiece(g)
    expect(g.combo).toBe(-1)
    expect(g.maxCombo).toBe(1)
  })
})

describe('timer — derived from tickCount, never wall-clock', () => {
  it('elapsedMs = tickCount × TICK_MS', () => {
    expect(elapsedMs(0)).toBe(0)
    expect(elapsedMs(60)).toBe(60 * TICK_MS)
    expect(elapsedMs(7200)).toBe(7200 * TICK_MS)
  })

  it('identical tickCount → STRICTLY equal elapsed, whatever the frame slicing', () => {
    const a = createGame(1)
    const b = createGame(1)
    for (let i = 0; i < 100; i++) tickGame(a, [])
    for (let i = 0; i < 40; i++) tickGame(b, [])
    for (let i = 0; i < 60; i++) tickGame(b, [])
    expect(a.tickCount).toBe(b.tickCount)
    // The record metric is tickCount itself (integer) — bit-identical. Display ms
    // is derived and here matches strictly too (same integer × same constant).
    expect(elapsedMs(a.tickCount)).toBe(elapsedMs(b.tickCount))
  })

  it('remainingTicks counts down for ultra only, clamped at 0', () => {
    expect(remainingTicks('ultra', 0)).toBe(ULTRA_LIMIT_TICKS)
    expect(remainingTicks('ultra', 7200)).toBe(0)
    expect(remainingTicks('ultra', 7201)).toBe(0)
    expect(remainingTicks('marathon', 100)).toBe(0)
    expect(remainingTicks('sprint', 100)).toBe(0)
  })
})

describe('sprint completion — lines ≥ 40', () => {
  it('stays playing below the target', () => {
    const g = createGame(1, 'sprint')
    g.lines = 38
    stageSingleClear(g, 0)
    lockActivePiece(g)
    expect(g.lines).toBe(39)
    expect(g.status).toBe('playing')
  })

  it('completes on the lock that reaches 40 → gameOver { reason: complete }', () => {
    const g = createGame(1, 'sprint')
    g.lines = 39
    stageSingleClear(g, 0)
    const events = lockActivePiece(g)
    expect(g.lines).toBe(40)
    expect(g.status).toBe('gameover')
    expect(events).toContainEqual({ type: 'gameOver', reason: 'complete' })
    expect(g.active).toBeNull() // no new piece spawns after completion
  })

  it('marathon is endless — 40 lines does NOT end it', () => {
    const g = createGame(1, 'marathon')
    g.lines = 39
    stageSingleClear(g, 0)
    lockActivePiece(g)
    expect(g.lines).toBe(40)
    expect(g.status).toBe('playing')
  })

  it('a Sprint DNF (top-out) ends via lockOut, NOT complete', () => {
    const g = createGame(1, 'sprint')
    g.lines = 39
    // Lock a piece entirely in the buffer (row ≥ 20) → lock out, no clear.
    g.active = makeActivePiece(2, 0, 4, 21) // O in the buffer
    const events = lockActivePiece(g)
    expect(g.status).toBe('gameover')
    expect(events).toContainEqual({ type: 'gameOver', reason: 'lockOut' })
    expect(events).not.toContainEqual({ type: 'gameOver', reason: 'complete' })
  })
})

describe('ultra completion — EXACTLY at tick 7200 (boundary, checked AFTER the tick)', () => {
  it('7199 still playing; 7200 → timeUp; 7201 unreachable', () => {
    const g = createGame(1, 'ultra')
    g.tickCount = ULTRA_LIMIT_TICKS - 2 // 7198
    tickGame(g, []) // → 7199
    expect(g.tickCount).toBe(ULTRA_LIMIT_TICKS - 1)
    expect(g.status).toBe('playing')

    const ev = tickGame(g, []) // → 7200
    expect(g.tickCount).toBe(ULTRA_LIMIT_TICKS)
    expect(g.status).toBe('gameover')
    expect(ev).toContainEqual({ type: 'gameOver', reason: 'timeUp' })

    const ev2 = tickGame(g, []) // frozen: no 7201
    expect(ev2).toEqual([])
    expect(g.tickCount).toBe(ULTRA_LIMIT_TICKS)
  })

  it('the check is AFTER processing — a clear landing ON tick 7200 still counts', () => {
    const g = createGame(1, 'ultra')
    g.tickCount = ULTRA_LIMIT_TICKS - 1 // next tick is 7200
    g.lines = 5
    stageSingleClear(g, 0)
    const ev = tickGame(g, ['hardDrop']) // locks + clears row 0 on tick 7200
    expect(g.tickCount).toBe(ULTRA_LIMIT_TICKS)
    expect(g.lines).toBe(6) // the line cleared on the boundary tick counted
    expect(g.status).toBe('gameover')
    expect(ev).toContainEqual({ type: 'gameOver', reason: 'timeUp' })
  })

  it('marathon and sprint have no tick limit', () => {
    for (const mode of ['marathon', 'sprint'] as const) {
      const g = createGame(1, mode)
      g.tickCount = ULTRA_LIMIT_TICKS - 1
      tickGame(g, [])
      tickGame(g, [])
      expect(g.tickCount).toBe(ULTRA_LIMIT_TICKS + 1)
      expect(g.status).toBe('playing')
    }
  })
})
