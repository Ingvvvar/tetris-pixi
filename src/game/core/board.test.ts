import { describe, expect, it } from 'vitest'
import { BOARD_COLS, BOARD_ROWS } from './constants'
import { canPlace, createBoard, getCell, lockPiece, pieceCells, setCell } from './board'

// Board convention (fixed here, per SPEC §1: it must not leak outside core
// helpers): row 0 is the BOTTOM row, y grows upward. Piece ids in the tests:
// 1=I, 3=T (see pieces.ts).

describe('createBoard', () => {
  it('creates an all-empty 10x40 board', () => {
    const board = createBoard()
    expect(board.length).toBe(BOARD_COLS * BOARD_ROWS)
    expect(board.every((cell) => cell === 0)).toBe(true)
  })
})

describe('getCell / setCell', () => {
  it('round-trips a written value', () => {
    const board = createBoard()
    setCell(board, 4, 21, 3)
    expect(getCell(board, 4, 21)).toBe(3)
    expect(getCell(board, 4, 20)).toBe(0)
    expect(getCell(board, 5, 21)).toBe(0)
  })

  it('throws on out-of-bounds coordinates instead of wrapping around', () => {
    const board = createBoard()
    expect(() => getCell(board, -1, 5)).toThrow()
    expect(() => getCell(board, BOARD_COLS, 5)).toThrow()
    expect(() => getCell(board, 0, -1)).toThrow()
    expect(() => getCell(board, 0, BOARD_ROWS)).toThrow()
    expect(() => setCell(board, -1, 5, 1)).toThrow()
    expect(() => setCell(board, 0, BOARD_ROWS, 1)).toThrow()
  })
})

describe('pieceCells', () => {
  it('returns the absolute cells of T at the spawn anchor', () => {
    // T (id 3, 3x3 bbox) anchored at col 3, row 19: bbox rows 19..21, cells
    // in bbox rows 1..2 → absolute rows 20..21.
    const cells = pieceCells(3, 0, 3, 19)
      .map(([c, r]): [number, number] => [c, r])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    expect(cells).toEqual([[3, 20], [4, 20], [4, 21], [5, 20]])
  })
})

describe('canPlace — walls, floor, buffer zone (empty board)', () => {
  it('accepts a piece fully inside the field', () => {
    expect(canPlace(createBoard(), 3, 0, 3, 19)).toBe(true)
  })

  it('rejects a piece sticking past the left wall (no flat-index wraparound)', () => {
    // T at col −1: leftmost cell lands at col −1. A naive row*10+col index
    // would map it onto a valid cell of the row below and wrongly allow it.
    expect(canPlace(createBoard(), 3, 0, -1, 5)).toBe(false)
  })

  it('rejects a piece sticking past the right wall', () => {
    expect(canPlace(createBoard(), 3, 0, 8, 5)).toBe(false)
    expect(canPlace(createBoard(), 3, 0, 7, 5)).toBe(true)
  })

  it('judges by actual cells, not the bounding box: empty bbox rows may hang below the floor', () => {
    // T state 0 has an empty bottom bbox row: anchor row −1 puts cells at
    // rows 0..1 — legal. T state 2 has cells in the bottom row — illegal.
    expect(canPlace(createBoard(), 3, 0, 3, -1)).toBe(true)
    expect(canPlace(createBoard(), 3, 2, 3, -1)).toBe(false)
  })

  it('allows the buffer zone up to row 39 and rejects above it', () => {
    // I state 0 anchored at row 37: its single cell row is 37+2 = 39 — legal.
    expect(canPlace(createBoard(), 1, 0, 3, 37)).toBe(true)
    // I state 1 anchored at row 37: cells at rows 37..40 — 40 is out.
    expect(canPlace(createBoard(), 1, 1, 3, 37)).toBe(false)
  })

  it('judges the 4x4 bbox (I) by cells at the walls too', () => {
    // I state 0 spans the full bbox width: anchor col 6 → cells at cols 6..9.
    expect(canPlace(createBoard(), 1, 0, 6, 19)).toBe(true)
    expect(canPlace(createBoard(), 1, 0, 7, 19)).toBe(false)
    expect(canPlace(createBoard(), 1, 0, -1, 19)).toBe(false)
    // I state 3 keeps its column at bbox x=1: anchor col −1 → cells at col 0.
    expect(canPlace(createBoard(), 1, 3, -1, 19)).toBe(true)
  })

  it('rejects non-integer coordinates instead of reading a garbage index', () => {
    expect(() => getCell(createBoard(), 0.5, 5)).toThrow()
    expect(canPlace(createBoard(), 3, 0, 0.5, 5)).toBe(false)
    expect(canPlace(createBoard(), 3, 0, 3, 5.25)).toBe(false)
  })
})

describe('canPlace — stack collisions', () => {
  it('rejects overlap with a locked cell and accepts a neighbouring spot', () => {
    const board = createBoard()
    setCell(board, 4, 20, 7)
    expect(canPlace(board, 3, 0, 3, 19)).toBe(false)
    expect(canPlace(board, 3, 0, 5, 19)).toBe(true)
  })
})

describe('lockPiece', () => {
  it('writes exactly 4 cells with the piece id and touches nothing else', () => {
    const board = createBoard()
    lockPiece(board, 3, 0, 3, 19)
    const nonEmpty: Array<[number, number, number]> = []
    for (let row = 0; row < BOARD_ROWS; row++) {
      for (let col = 0; col < BOARD_COLS; col++) {
        const value = getCell(board, col, row)
        if (value !== 0) nonEmpty.push([col, row, value])
      }
    }
    expect(nonEmpty).toEqual([[3, 20, 3], [4, 20, 3], [5, 20, 3], [4, 21, 3]])
  })

  it('locks two non-overlapping pieces side by side, exact cells', () => {
    const board = createBoard()
    lockPiece(board, 3, 0, 0, 0)
    lockPiece(board, 3, 0, 3, 0)
    const nonEmpty: Array<[number, number, number]> = []
    for (let row = 0; row < BOARD_ROWS; row++) {
      for (let col = 0; col < BOARD_COLS; col++) {
        const value = getCell(board, col, row)
        if (value !== 0) nonEmpty.push([col, row, value])
      }
    }
    expect(nonEmpty).toEqual([
      [0, 1, 3], [1, 1, 3], [2, 1, 3], [3, 1, 3], [4, 1, 3], [5, 1, 3],
      [1, 2, 3], [4, 2, 3],
    ])
  })

  it('honours the rotation state when writing cells (T in state R)', () => {
    // T state R at anchor (3, 19): vertical bar at col 4 (rows 19..21) plus
    // the nub at (5, 20) — a hardcoded rotation 0 would write rows 20-21.
    const board = createBoard()
    lockPiece(board, 3, 1, 3, 19)
    const written: Array<[number, number]> = []
    for (let row = 0; row < BOARD_ROWS; row++) {
      for (let col = 0; col < BOARD_COLS; col++) {
        if (getCell(board, col, row) !== 0) written.push([col, row])
      }
    }
    expect(written).toEqual([[4, 19], [4, 20], [5, 20], [4, 21]])
  })

  it('throws loudly when a target cell is already occupied', () => {
    // Contract: callers guarantee canPlace. A violation in future phases
    // (SRS kicks, hard drop) must fail fast, not silently corrupt the board.
    const board = createBoard()
    setCell(board, 4, 20, 1)
    expect(() => lockPiece(board, 3, 0, 3, 19)).toThrow()
  })

  it('throws loudly when a target cell is outside the field', () => {
    expect(() => lockPiece(createBoard(), 3, 0, -1, 5)).toThrow()
  })

  it('does not modify the board when the contract check fails', () => {
    const board = createBoard()
    setCell(board, 4, 20, 1)
    const before = structuredClone(board)
    expect(() => lockPiece(board, 3, 0, 3, 19)).toThrow()
    expect(board).toEqual(before)
  })
})
