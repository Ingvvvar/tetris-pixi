import { describe, expect, it } from 'vitest'
import { BOARD_COLS, BOARD_ROWS } from './constants'
import {
  canPlace,
  clearFullLines,
  createBoard,
  findFullRows,
  getCell,
  lockPiece,
  pieceCells,
  setCell,
} from './board'

// Board convention (fixed here, per SPEC §1: it must not leak outside core
// helpers): row 0 is the BOTTOM row, y grows upward. Piece ids in the tests:
// 1=I, 3=T (see pieces.ts).

/** Fills an entire row with a colour id. */
function fillRow(board: Uint8Array, row: number, id = 1): void {
  for (let col = 0; col < BOARD_COLS; col++) setCell(board, col, row, id)
}

/** [col, row, id] triples of every non-empty cell, row-major from the bottom. */
function nonEmptyCells(board: Uint8Array): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  for (let row = 0; row < BOARD_ROWS; row++) {
    for (let col = 0; col < BOARD_COLS; col++) {
      const v = getCell(board, col, row)
      if (v !== 0) out.push([col, row, v])
    }
  }
  return out
}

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

describe('clearFullLines (SPEC §7: naive gravity, no cascade)', () => {
  it('returns [] and changes nothing on a board with no full row', () => {
    const board = createBoard()
    setCell(board, 0, 0, 1)
    setCell(board, 5, 3, 2)
    const before = structuredClone(board)
    expect(clearFullLines(board)).toEqual([])
    expect(board).toEqual(before)
  })

  it('clears one full row and shifts everything above down by one', () => {
    const board = createBoard()
    fillRow(board, 0, 7) // full bottom row
    setCell(board, 4, 1, 3) // a lone cell just above it
    setCell(board, 8, 5, 4) // and one higher up
    expect(clearFullLines(board)).toEqual([0])
    // The lone cells drop by one row; the cleared row is gone.
    expect(nonEmptyCells(board)).toEqual([[4, 0, 3], [8, 4, 4]])
  })

  it('preserves gaps in rows that are not full', () => {
    const board = createBoard()
    fillRow(board, 2, 1)
    // Row 3: one gap at col 6 → not full, must survive intact but shift down.
    for (let col = 0; col < BOARD_COLS; col++) if (col !== 6) setCell(board, col, 3, 2)
    expect(clearFullLines(board)).toEqual([2])
    const survivors = nonEmptyCells(board)
    // Row 3's nine cells drop to row 2, still missing col 6.
    expect(survivors.every(([, r]) => r === 2)).toBe(true)
    expect(survivors.map(([c]) => c)).toEqual([0, 1, 2, 3, 4, 5, 7, 8, 9])
  })

  it('clears multiple rows at once (Tetris) and returns them bottom-up', () => {
    const board = createBoard()
    for (const row of [0, 1, 2, 3]) fillRow(board, row, 5)
    setCell(board, 0, 4, 6) // one cell resting on top of the four
    expect(clearFullLines(board)).toEqual([0, 1, 2, 3])
    expect(nonEmptyCells(board)).toEqual([[0, 0, 6]])
  })

  it('clears non-adjacent full rows and closes both gaps', () => {
    const board = createBoard()
    fillRow(board, 1, 1)
    fillRow(board, 4, 1)
    setCell(board, 3, 2, 7) // between the two cleared rows
    setCell(board, 3, 6, 8) // above both
    expect(clearFullLines(board)).toEqual([1, 4])
    // Cell at row 2 drops by 1 (one cleared row below it) → row 1;
    // cell at row 6 drops by 2 (two cleared rows below it) → row 4.
    expect(nonEmptyCells(board)).toEqual([[3, 1, 7], [3, 4, 8]])
  })

  it('empties the vacated top rows (guards the duplicate-top-row bug)', () => {
    const board = createBoard()
    fillRow(board, 0, 9)
    setCell(board, 2, BOARD_ROWS - 1, 1) // a cell in the very top row
    clearFullLines(board)
    // After clearing 1 row, the top row must be empty, not a copy of itself.
    for (let col = 0; col < BOARD_COLS; col++) {
      expect(getCell(board, col, BOARD_ROWS - 1)).toBe(0)
    }
    expect(getCell(board, 2, BOARD_ROWS - 2)).toBe(1) // the top cell dropped by one
  })

  it('clears a full row inside the buffer zone (rows >= 20)', () => {
    const board = createBoard()
    fillRow(board, 25, 3)
    setCell(board, 7, 30, 4)
    expect(clearFullLines(board)).toEqual([25])
    expect(nonEmptyCells(board)).toEqual([[7, 29, 4]])
  })
})

// --- Phase 7 CP1: findFullRows (pure detection, shared with clearFullLines) ---
// Written BEFORE the helper exists (TDD). Contract: ascending row indices of
// completely filled rows; read-only (never mutates the board); same order as
// clearFullLines' return, which refactors onto this helper WITHOUT changing
// its own contract (the 9 asserts above stay green as refactor proof).

describe('findFullRows (phase 7 CP1)', () => {
  it('returns [] on an empty board', () => {
    expect(findFullRows(createBoard())).toEqual([])
  })

  it('finds a single full row and ignores partial ones', () => {
    const board = createBoard()
    fillRow(board, 2)
    fillRow(board, 5)
    setCell(board, 4, 5, 0) // one hole: row 5 is not full
    expect(findFullRows(board)).toEqual([2])
  })

  it('returns multiple, non-adjacent rows in ascending order', () => {
    const board = createBoard()
    fillRow(board, 4)
    fillRow(board, 1)
    expect(findFullRows(board)).toEqual([1, 4])
  })

  it('sees full rows anywhere, including the buffer zone', () => {
    const board = createBoard()
    fillRow(board, 25)
    expect(findFullRows(board)).toEqual([25])
  })

  // Coverage gaps found by mutation (pre-release audit). Every existing test
  // fills rows COMPLETELY, so a column scan that skips an edge column still
  // reports those rows full and survives the suite — while a row missing only
  // its edge cell would be wrongly cleared in play. The row scan had the mirror
  // gap at the top of the buffer. These are the negative/edge cases.
  it('a row filled except the LEFTMOST column is NOT full', () => {
    const board = createBoard()
    fillRow(board, 6)
    setCell(board, 0, 6, 0) // only column 0 empty
    expect(findFullRows(board)).toEqual([])
    const before = structuredClone(board)
    expect(clearFullLines(board)).toEqual([])
    expect(board).toEqual(before) // and the row survives untouched
    setCell(board, 0, 6, 1) // control: plug the hole and it becomes full
    expect(findFullRows(board)).toEqual([6])
  })

  it('a row filled except the RIGHTMOST column is NOT full', () => {
    const board = createBoard()
    fillRow(board, 6)
    setCell(board, BOARD_COLS - 1, 6, 0) // only column 9 empty
    expect(findFullRows(board)).toEqual([])
    const before = structuredClone(board)
    expect(clearFullLines(board)).toEqual([])
    expect(board).toEqual(before)
    setCell(board, BOARD_COLS - 1, 6, 1) // control
    expect(findFullRows(board)).toEqual([6])
  })

  it('every single-column hole blocks the clear, at every column', () => {
    for (let hole = 0; hole < BOARD_COLS; hole++) {
      const board = createBoard()
      fillRow(board, 3)
      setCell(board, hole, 3, 0)
      expect(findFullRows(board), `hole at column ${hole}`).toEqual([])
    }
  })

  it('the TOP buffer row (row 39) is inspected and cleared like any other', () => {
    const board = createBoard()
    fillRow(board, BOARD_ROWS - 1)
    expect(findFullRows(board)).toEqual([BOARD_ROWS - 1])
    expect(clearFullLines(board)).toEqual([BOARD_ROWS - 1])
    expect(getCell(board, 0, BOARD_ROWS - 1)).toBe(0)
    expect(nonEmptyCells(board)).toEqual([])
  })

  it('never mutates the board', () => {
    const board = createBoard()
    fillRow(board, 0)
    fillRow(board, 3)
    const before = structuredClone(board)
    findFullRows(board)
    expect(board).toEqual(before)
  })

  it('agrees with clearFullLines on the same board (single detection authority)', () => {
    const board = createBoard()
    fillRow(board, 1)
    fillRow(board, 4)
    setCell(board, 0, 2, 7)
    const detected = findFullRows(board)
    expect(clearFullLines(board)).toEqual(detected)
  })
})
