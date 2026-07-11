// All gameplay constants live here (see docs/SPEC.md). No magic numbers elsewhere.

import type { PieceId } from './pieces'

// --- Logic timing ---
export const LOGIC_HZ = 60
export const TICK_MS = 1000 / LOGIC_HZ
/**
 * Max wall-clock time credited to a single frame (15 ticks): a return from a
 * background tab must not fast-forward the game; excess time is dropped.
 */
export const MAX_FRAME_MS = 250

// --- Board geometry (guideline: 10x40, bottom 20 rows visible) ---
export const BOARD_COLS = 10
export const BOARD_ROWS = 40
export const VISIBLE_ROWS = 20

// --- Spawn (SPEC §2) ---
export const SPAWN_COL = 3
/**
 * Bbox TOP row at spawn (bottom-based indexing): one row above the visible
 * zone, so JLSTZ and O occupy rows 20-21 and I occupies row 20.
 */
export const SPAWN_TOP_ROW = VISIBLE_ROWS + 1

// --- Gravity (SPEC §4; the per-level curve arrives in phase 4) ---
/**
 * Integer gravity: the accumulator gains 1 unit per tick (level 1) and the
 * piece descends one row per this many units. Integer on purpose — float
 * 1/60 sums cross the row boundary only by rounding luck (phase 1 lesson).
 */
export const GRAVITY_LEVEL1_TICKS_PER_ROW = 60
/** Soft drop: gravity ×20 (SDF=20, SPEC §4). */
export const SOFT_DROP_FACTOR = 20

// --- Preview queue (SPEC §3) ---
/** Core always holds 5 previews; mobile render may show fewer (phase 6). */
export const QUEUE_LENGTH = 5

// --- Lock delay (SPEC §6) ---
/**
 * Ticks from grounding to lock (500 ms). Convention (PROGRESS.md): the
 * grounding/re-arming tick G does not decrement, so the piece locks on tick
 * G+30 — 31 ticks of total contact.
 */
export const LOCK_DELAY_TICKS = 30
/** Move-reset budget per piece; refilled only by falling below lowestRow. */
export const MAX_LOCK_RESETS = 15

// --- PRNG ---
export const DEFAULT_SEED = 0x7e7215

// --- Rendering (placeholder well, sized properly in phase 6) ---
export const CELL_SIZE = 24
/**
 * Buffer rows shown (dimmed) above the visible zone. Phase 2 has no gravity,
 * so a freshly spawned piece lives entirely in rows 20-21 and would otherwise
 * be invisible; the final letterboxed layout is phase 6.
 */
export const PEEK_ROWS = 2

/** Piece id → placeholder hex color (SPEC §2; final palette is the polish phase). */
export const PIECE_COLORS: Readonly<Record<PieceId, number>> = {
  1: 0x00e5ff, // I — cyan
  2: 0xffd500, // O — yellow
  3: 0xb36bff, // T — purple
  4: 0x2eff7b, // S — green
  5: 0xff3355, // Z — red
  6: 0x3366ff, // J — blue
  7: 0xff9933, // L — orange
}
