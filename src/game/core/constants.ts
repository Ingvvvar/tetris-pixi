// All gameplay constants live here (see docs/SPEC.md). No magic numbers elsewhere.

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

// --- PRNG ---
export const DEFAULT_SEED = 0x7e7215

// --- Rendering (placeholder well, sized properly in phase 6) ---
export const CELL_SIZE = 24
