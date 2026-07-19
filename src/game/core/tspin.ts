// T-spin detection (SPEC §12). Pure core logic: no Pixi/React/DOM. The T's
// bbox centre is always (1,1); the four diagonal corners of that centre drive
// the 3-corner rule, and the two "front" corners (on the side the T points)
// decide mini vs full.

import { BOARD_COLS, BOARD_ROWS } from './constants'
import { getCell } from './board'
import type { Board } from './board'
import type { CellOffset, PieceId, RotationState } from './pieces'

/** Piece id of the T tetromino (the only piece that can T-spin). */
const T_PIECE_ID: PieceId = 3
/** The far kick (SRS test 5, 1-based) — a mini it enabled promotes to full. */
const TST_KICK_TEST = 5

export type SpinResult = 'none' | 'mini' | 'full'

/** The 4 diagonal corners of the T centre, as bbox offsets: BL, BR, TL, TR. */
export const T_CORNER_OFFSETS: readonly CellOffset[] = [
  [0, 0],
  [2, 0],
  [0, 2],
  [2, 2],
]

/**
 * The two "front" corners per rotation — the corners on the side the T points
 * (0 up, 1 right, 2 down, 3 left). Full T-spin needs both fronts occupied;
 * mini needs exactly one (SPEC §12).
 */
export const T_FRONT_CORNERS: Readonly<Record<RotationState, readonly [CellOffset, CellOffset]>> = {
  0: [[0, 2], [2, 2]], // point up → top corners
  1: [[2, 2], [2, 0]], // point right → right corners
  2: [[0, 0], [2, 0]], // point down → bottom corners
  3: [[0, 2], [0, 0]], // point left → left corners
}

/**
 * A corner is "blocked" for the 3-corner rule if it is a wall or the floor,
 * or an occupied stack cell. Above the top of the field is OPEN sky (never
 * blocked) — and getCell would throw out of range, so it is guarded here.
 */
export function isCornerBlocked(board: Board, col: number, row: number): boolean {
  if (col < 0 || col >= BOARD_COLS || row < 0) return true // wall / floor
  if (row >= BOARD_ROWS) return false // open sky above the field
  return getCell(board, col, row) !== 0
}

/**
 * Classifies the lock of a piece as a T-spin (SPEC §12). A T-spin needs the
 * piece to be a T, the last successful action to have been a rotation, and at
 * least 3 of the 4 centre-diagonal corners blocked. Mini vs full is decided by
 * the front corners; a mini enabled by the far kick (test 5) promotes to full.
 * `lastKickTest` is the 1-based kick index the rotation used (srs.ts).
 */
export function detectSpin(
  board: Board,
  pieceId: PieceId,
  rotation: RotationState,
  col: number,
  row: number,
  lastActionRotation: boolean,
  lastKickTest: number | null,
): SpinResult {
  if (pieceId !== T_PIECE_ID || !lastActionRotation) return 'none'

  let blocked = 0
  for (const [dx, dy] of T_CORNER_OFFSETS) {
    if (isCornerBlocked(board, col + dx, row + dy)) blocked++
  }
  if (blocked < 3) return 'none'

  let frontsBlocked = 0
  for (const [dx, dy] of T_FRONT_CORNERS[rotation]) {
    if (isCornerBlocked(board, col + dx, row + dy)) frontsBlocked++
  }
  const result: SpinResult = frontsBlocked === 2 ? 'full' : 'mini'
  return result === 'mini' && lastKickTest === TST_KICK_TEST ? 'full' : result
}
