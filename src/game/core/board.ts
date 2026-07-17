// Board and collisions (SPEC §1). Indexing convention, fixed here and only
// here: row 0 is the BOTTOM row, y grows upward — matching the kick-table
// sign convention. Cells hold 0 (empty) or the locking piece's id.

import { BOARD_COLS, BOARD_ROWS } from './constants'
import { PIECES } from './pieces'
import type { PieceId, RotationState } from './pieces'

export type Board = Uint8Array

export function createBoard(): Board {
  return new Uint8Array(BOARD_COLS * BOARD_ROWS)
}

function isInside(col: number, row: number): boolean {
  return (
    Number.isInteger(col) &&
    Number.isInteger(row) &&
    col >= 0 &&
    col < BOARD_COLS &&
    row >= 0 &&
    row < BOARD_ROWS
  )
}

// Bounds are checked BEFORE flat indexing: row*COLS+col would silently wrap
// col −1 onto the previous row, and Uint8Array returns undefined out of range
// instead of throwing.
function assertInside(col: number, row: number): void {
  if (!isInside(col, row)) {
    throw new RangeError(
      `cell (${col}, ${row}) is outside the ${BOARD_COLS}x${BOARD_ROWS} board`,
    )
  }
}

export function getCell(board: Board, col: number, row: number): number {
  assertInside(col, row)
  return board[row * BOARD_COLS + col]
}

export function setCell(board: Board, col: number, row: number, value: number): void {
  assertInside(col, row)
  board[row * BOARD_COLS + col] = value
}

/**
 * Absolute [col, row] cells of a piece whose bbox bottom-left corner sits at
 * (col, row). May include out-of-board coordinates; canPlace judges those.
 */
export function pieceCells(
  pieceId: PieceId,
  rotation: RotationState,
  col: number,
  row: number,
): ReadonlyArray<readonly [number, number]> {
  return PIECES[pieceId].cells[rotation].map(([x, y]) => [col + x, row + y] as const)
}

/** True when every cell of the piece is inside the field and unoccupied. */
export function canPlace(
  board: Board,
  pieceId: PieceId,
  rotation: RotationState,
  col: number,
  row: number,
): boolean {
  return pieceCells(pieceId, rotation, col, row).every(
    ([c, r]) => isInside(c, r) && getCell(board, c, r) === 0,
  )
}

/**
 * Writes the piece id into the stack. Callers guarantee canPlace; a violation
 * (out of field or occupied cell) throws before any write, leaving the board
 * untouched — future phases (SRS kicks, hard drop) must fail fast here rather
 * than silently corrupt the stack.
 */
export function lockPiece(
  board: Board,
  pieceId: PieceId,
  rotation: RotationState,
  col: number,
  row: number,
): void {
  if (!canPlace(board, pieceId, rotation, col, row)) {
    throw new Error(
      `lockPiece contract violation: piece ${pieceId} rot ${rotation} does not fit at (${col}, ${row})`,
    )
  }
  for (const [c, r] of pieceCells(pieceId, rotation, col, row)) {
    setCell(board, c, r, pieceId)
  }
}

/**
 * Removes every full row and lets the rows above fall by naive gravity (no
 * cascade, SPEC §7). Returns the cleared row indices bottom-up. Mutates the
 * board; the vacated top rows are zeroed so nothing is duplicated upward.
 */
function isRowFull(board: Board, row: number): boolean {
  for (let col = 0; col < BOARD_COLS; col++) {
    if (board[row * BOARD_COLS + col] === 0) return false
  }
  return true
}

/**
 * Ascending indices of completely filled rows; read-only. The single
 * detection authority: clearFullLines reuses it, and lockActivePiece calls
 * it BEFORE clearing to snapshot the cleared cells' colors for the
 * linesCleared event (phase 7).
 */
export function findFullRows(board: Board): number[] {
  const full: number[] = []
  for (let row = 0; row < BOARD_ROWS; row++) {
    if (isRowFull(board, row)) full.push(row)
  }
  return full
}

export function clearFullLines(board: Board): number[] {
  const cleared = findFullRows(board)
  if (cleared.length === 0) return cleared
  let writeRow = 0
  let clearedIdx = 0
  for (let readRow = 0; readRow < BOARD_ROWS; readRow++) {
    if (clearedIdx < cleared.length && cleared[clearedIdx] === readRow) {
      clearedIdx++
      continue
    }
    if (writeRow !== readRow) {
      board.copyWithin(writeRow * BOARD_COLS, readRow * BOARD_COLS, (readRow + 1) * BOARD_COLS)
    }
    writeRow++
  }
  // Zero the rows vacated at the top (one per cleared row).
  board.fill(0, writeRow * BOARD_COLS, BOARD_ROWS * BOARD_COLS)
  return cleared
}
