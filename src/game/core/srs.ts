// SRS rotation with wall kicks (SPEC §5). Offsets are (x right, y UP) —
// SPEC tables match the canonical SRS verbatim in this convention, no sign
// flips. A kick translates the whole bbox anchor; the rotated cell shapes
// themselves live in pieces.ts. 180° rotation is out of scope (SPEC §5).

import { canPlace } from './board'
import type { Board } from './board'
import { PIECES } from './pieces'
import type { PieceId, RotationState } from './pieces'

export type RotationDirection = 'cw' | 'ccw'

/** Rotation states: 0 = spawn, 1 = R, 2 = 180°, 3 = L. */
export type KickTransition =
  | '0>1' | '1>0'
  | '1>2' | '2>1'
  | '2>3' | '3>2'
  | '3>0' | '0>3'

export type Kick = readonly [number, number]
export type KickTable = Readonly<Record<KickTransition, readonly Kick[]>>

// Literal 8-row data, NOT generated from the forward rows: srs.test.ts pins
// every row verbatim against SPEC §5 as a second independent transcription.
export const JLSTZ_KICKS: KickTable = {
  '0>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '1>0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '1>2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '2>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '2>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '3>2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '3>0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '0>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
}

export const I_KICKS: KickTable = {
  '0>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  '1>0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  '1>2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  '2>1': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '2>3': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  '3>2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  '3>0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '0>3': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
}

export interface RotationResult {
  rotation: RotationState
  col: number
  row: number
  /** 1-based index of the applied kick test; null for O (no kicks needed). */
  kickTest: number | null
}

/**
 * Attempts an SRS rotation: tries the 5 kick offsets of the transition in
 * order and returns the first placement that fits, or null when all collide.
 * Pure — the caller applies the result to the game state.
 */
export function tryRotate(
  board: Board,
  pieceId: PieceId,
  rotation: RotationState,
  col: number,
  row: number,
  direction: RotationDirection,
): RotationResult | null {
  const target = ((rotation + (direction === 'cw' ? 1 : 3)) % 4) as RotationState
  const piece = PIECES[pieceId]
  if (piece.name === 'O') {
    // O does not really rotate (identical states, SPEC §5): a successful
    // no-op — it still counts as a move for the lock-delay reset (CP3).
    return { rotation: target, col, row, kickTest: null }
  }
  const kicks = (piece.name === 'I' ? I_KICKS : JLSTZ_KICKS)[
    `${rotation}>${target}` as KickTransition
  ]
  for (let i = 0; i < kicks.length; i++) {
    const [dx, dy] = kicks[i]
    if (canPlace(board, pieceId, target, col + dx, row + dy)) {
      return { rotation: target, col: col + dx, row: row + dy, kickTest: i + 1 }
    }
  }
  return null
}
