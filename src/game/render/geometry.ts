// Shared well geometry for the render layer (app.ts + effects.ts): logical
// pixel sizes of the visible well and the ONLY place where bottom-based
// board rows flip into top-based screen Y (SPEC §1: the indexing convention
// must not leak). All values are in wellRoot-local logical pixels; the
// letterbox scales the scene, never these numbers.

import { BOARD_COLS, CELL_SIZE, PEEK_ROWS, VISIBLE_ROWS } from '../core/constants'

/** Logical size of the visible well in pixels. */
export const WELL_WIDTH = BOARD_COLS * CELL_SIZE
export const WELL_HEIGHT = VISIBLE_ROWS * CELL_SIZE
/** Height of the dimmed buffer strip drawn above the well. */
export const PEEK_HEIGHT = PEEK_ROWS * CELL_SIZE

/**
 * Top edge (screen Y) of board row `row`. Row 21 (the top peek row) maps to
 * screen 0; rows above the peek strip are simply not drawn.
 */
export function boardRowToScreenY(row: number): number {
  return (VISIBLE_ROWS + PEEK_ROWS - 1 - row) * CELL_SIZE
}
