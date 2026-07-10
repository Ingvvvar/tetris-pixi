// Tetromino data (SPEC §2). Coordinate convention: x right, y UP inside the
// bounding box — the same sign convention as the SRS kick tables (SPEC §5),
// so phase 3 applies kicks without sign flips. The tables below are the
// standard SRS rotation states hand-converted from the usual y-down diagrams
// (y_up = size − 1 − y_down); pieces.test.ts pins them with golden literals.

export type CellOffset = readonly [number, number]
export type PieceId = 1 | 2 | 3 | 4 | 5 | 6 | 7
export type PieceName = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L'
/** 0 = spawn, 1 = R (CW), 2 = 180°, 3 = L (CCW). */
export type RotationState = 0 | 1 | 2 | 3

export interface PieceDef {
  readonly id: PieceId
  readonly name: PieceName
  readonly size: 3 | 4
  /** cells[rotation] — exactly 4 offsets inside the size×size bbox. */
  readonly cells: readonly (readonly CellOffset[])[]
}

export const PIECE_IDS: readonly PieceId[] = [1, 2, 3, 4, 5, 6, 7]

/** Narrows a raw board cell value (0 = empty) to a piece id. */
export function isPieceId(value: number): value is PieceId {
  return Number.isInteger(value) && value >= 1 && value <= 7
}

export const PIECES: Readonly<Record<PieceId, PieceDef>> = {
  1: {
    id: 1,
    name: 'I',
    size: 4,
    cells: [
      [[0, 2], [1, 2], [2, 2], [3, 2]],
      [[2, 3], [2, 2], [2, 1], [2, 0]],
      [[3, 1], [2, 1], [1, 1], [0, 1]],
      [[1, 0], [1, 1], [1, 2], [1, 3]],
    ],
  },
  2: {
    id: 2,
    name: 'O',
    // O does not rotate (SPEC §5): four identical states, no kicks needed.
    size: 4,
    cells: [
      [[1, 2], [2, 2], [1, 3], [2, 3]],
      [[1, 2], [2, 2], [1, 3], [2, 3]],
      [[1, 2], [2, 2], [1, 3], [2, 3]],
      [[1, 2], [2, 2], [1, 3], [2, 3]],
    ],
  },
  3: {
    id: 3,
    name: 'T',
    size: 3,
    cells: [
      [[1, 2], [0, 1], [1, 1], [2, 1]],
      [[2, 1], [1, 2], [1, 1], [1, 0]],
      [[1, 0], [2, 1], [1, 1], [0, 1]],
      [[0, 1], [1, 0], [1, 1], [1, 2]],
    ],
  },
  4: {
    id: 4,
    name: 'S',
    size: 3,
    cells: [
      [[1, 2], [2, 2], [0, 1], [1, 1]],
      [[2, 1], [2, 0], [1, 2], [1, 1]],
      [[1, 0], [0, 0], [2, 1], [1, 1]],
      [[0, 1], [0, 2], [1, 0], [1, 1]],
    ],
  },
  5: {
    id: 5,
    name: 'Z',
    size: 3,
    cells: [
      [[0, 2], [1, 2], [1, 1], [2, 1]],
      [[2, 2], [2, 1], [1, 1], [1, 0]],
      [[2, 0], [1, 0], [1, 1], [0, 1]],
      [[0, 0], [0, 1], [1, 1], [1, 2]],
    ],
  },
  6: {
    id: 6,
    name: 'J',
    size: 3,
    cells: [
      [[0, 2], [0, 1], [1, 1], [2, 1]],
      [[2, 2], [1, 2], [1, 1], [1, 0]],
      [[2, 0], [2, 1], [1, 1], [0, 1]],
      [[0, 0], [1, 0], [1, 1], [1, 2]],
    ],
  },
  7: {
    id: 7,
    name: 'L',
    size: 3,
    cells: [
      [[2, 2], [0, 1], [1, 1], [2, 1]],
      [[2, 0], [1, 2], [1, 1], [1, 0]],
      [[0, 0], [2, 1], [1, 1], [0, 1]],
      [[0, 2], [1, 0], [1, 1], [1, 2]],
    ],
  },
}
