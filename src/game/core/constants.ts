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

// --- Modes (phase 9) ---
/** Sprint: clear this many lines as fast as possible (goal = min time). */
export const SPRINT_TARGET_LINES = 40
/**
 * Ultra: play for exactly this many ticks (goal = max score). 120 s × 60 Hz.
 * Kept in TICKS, not ms: the timer and its records derive from tickCount, never
 * wall-clock, so two runs of equal length are bit-identical (float TICK_MS is
 * for display only). The limit is checked AFTER a tick is processed, so a clear
 * landing on the final tick counts (boundary pinned: 7199 plays, 7200 ends).
 */
export const ULTRA_LIMIT_TICKS = 120 * LOGIC_HZ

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

// --- Gravity (SPEC §4) ---
/**
 * Integer gravity accumulator threshold: one row costs this many units. Each
 * tick the accumulator gains gravityUnitsPerTick(level) units (×SOFT_DROP_FACTOR
 * while soft-dropping) and the piece descends floor(acc / this) rows. Integer
 * on purpose — a float rows/tick sum crosses the row boundary only by rounding
 * luck (phase 1 lesson). 61440 = 1024 × 60 makes level 1 exact: rate 1024 →
 * exactly 60 ticks/row, and soft drop → exactly 3 ticks/row.
 */
export const GRAVITY_UNITS_PER_ROW = 61440
/** Levels above this reuse the level-20 gravity (SPEC §4); the number keeps rising. */
export const GRAVITY_MAX_LEVEL = 20
/** Soft drop: gravity ×20 (SDF=20, SPEC §4). */
export const SOFT_DROP_FACTOR = 20

// --- Scoring & progression (SPEC §7) ---
/** Base line-clear points indexed by line count (× level); Tetris is index 4. */
export const LINE_CLEAR_BASE: readonly number[] = [0, 100, 300, 500, 800]
/** Back-to-Back bonus as an exact ratio (×3/2 = ×1.5); Tetris base is even so it stays integer. */
export const B2B_NUMERATOR = 3
export const B2B_DENOMINATOR = 2
/** Level rises by 1 every this many cleared lines (cumulative: 10, 20, 30…). */
export const LINES_PER_LEVEL = 10

// --- T-spin scoring (SPEC §12; × level) ---
/** T-spin mini line-clear base by line count: index 1 = mini Single (200). */
export const TSPIN_MINI_LINE_BASE: readonly number[] = [0, 200]
/** Full T-spin line-clear base by line count: Single 800, Double 1200, Triple 1600. */
export const TSPIN_FULL_LINE_BASE: readonly number[] = [0, 800, 1200, 1600]
/** A T-spin that clears no lines (× level; never takes the B2B bonus). */
export const TSPIN_MINI_POINTS = 100
export const TSPIN_FULL_POINTS = 400

// --- Combo (SPEC §7) ---
/** Combo bonus per consecutive clear: this × combo × level (combo starts at 0). */
export const COMBO_POINTS = 50
/** Soft/hard drop points per row (SPEC §7; no × level). */
export const SOFT_DROP_POINTS_PER_ROW = 1
export const HARD_DROP_POINTS_PER_ROW = 2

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

// --- Input: keyboard DAS/ARR (SPEC §9.1), in logic ticks ---
/** Delayed Auto Shift: ticks held before auto-repeat begins (~167 ms). */
export const DAS_TICKS = 10
/** Auto Repeat Rate: ticks between auto-repeat steps (~33 ms). */
export const ARR_TICKS = 2

// --- Input: touch gestures (SPEC §9.2) ---
// Fractions are of one cell (CELL_SIZE px); times in ms; velocity in cells/ms.
// Starting values — tuned on a real device during verification (§9.2). Boundary
// convention: comparisons are strict `<` / inclusive `>=` as noted per use.
/** Finger travel (cells) to advance the piece one column; also the tap/drag split. */
export const TOUCH_DRAG_STEP_FRAC = 0.6
/** A tap must not move past this (cells). Set equal to the drag step: no dead gap. */
export const TOUCH_TAP_MAX_MOVE_FRAC = 0.6
/** A tap is at most this long (ms, inclusive). */
export const TOUCH_TAP_MAX_MS = 200
/**
 * The single soft/hard-drop SPLIT POINT on the vertical axis (ms). It has a
 * DUAL role, by design (phase 5 blocker B1):
 *   1. Hard drop requires a downward stroke SHORTER than this (strict `<`).
 *   2. Soft-drop-follow (dragTracker) engages only AFTER this (`>=`).
 * Because it is ONE threshold, a downward gesture is EITHER a flick (hard drop)
 * OR a sustained soft-drop drag — never both, and there is no dead zone between
 * them. Do NOT split this into two constants: two thresholds reintroduce exactly
 * that B1 failure (a gap where a gesture is neither, or an overlap where it is
 * classified as a flick AND starts soft drop). Widening the window pushes BOTH
 * roles out together (that is correct and intended).
 *
 * Phase 8 task 1: 130 → 180. CP2 had narrowed 150 → 130 to bias toward soft,
 * but that was the WRONG direction — it misclassified genuine downward flicks
 * (a natural swipe runs ~130–170ms) as soft drops, so the piece only sped up
 * instead of dropping. The original phase-5 complaint was "let me slam the piece
 * down", so hard drop must be made MORE confident, not less: a wider window
 * (plus a softened velocity floor below) makes "≥2 cells down within the window"
 * reliably drop. Anti-false-drop guards (distance floor + 2:1 dominance) are
 * untouched. Final value confirmed on device.
 */
export const TOUCH_FLICK_MAX_MS = 180
/**
 * Hard drop requires at least this vertical speed (cells/ms, inclusive).
 * Softened 0.02 → 0.012 (phase 8 task 1): the velocity floor scales with
 * duration (floor = VEL·dur·cell), so at 0.02 it overtook the 2-cell distance
 * floor past ~100ms and demanded an unnatural 3+ cells for a mid-window flick.
 * At 0.012 the 2-cell distance floor is the binding gate across most of the
 * <180ms window, so a normal-length swipe drops. Still non-zero — it refuses a
 * slow deliberate descent that only drifts down.
 */
export const TOUCH_FLICK_MIN_VEL = 0.012
/** Hard drop requires at least this downward distance (cells) — anti-twitch floor. */
export const TOUCH_HARD_DROP_MIN_FRAC = 2
/** Vertical gestures require |dy| >= this × |dx| (inclusive) — dominance. */
export const TOUCH_VERT_DOMINANCE = 2
/** Hold (swipe up) requires at least this upward distance (cells). */
export const TOUCH_SWIPE_UP_MIN_FRAC = 2

// --- UI sync (phase 6) ---
/**
 * Min interval between statsChanged bridge emissions. Held soft drop scores
 * +1/row up to every tick at level 6+ (≈60 Hz) — a per-frame diff would
 * re-render React at frame rate, which CLAUDE.md rule 4 forbids. Locks,
 * clears, level-ups and phase changes force-flush past this throttle.
 */
export const STATS_EMIT_MIN_INTERVAL_MS = 100

// --- PRNG ---
export const DEFAULT_SEED = 0x7e7215

// --- Rendering ---
export const CELL_SIZE = 24
/**
 * Buffer rows shown (dimmed) above the visible zone. Phase 2 has no gravity,
 * so a freshly spawned piece lives entirely in rows 20-21 and would otherwise
 * be invisible; the final letterboxed layout is phase 6.
 */
export const PEEK_ROWS = 2

/**
 * Piece id → hex color (SPEC §2, final neon palette). Canonical guideline hues
 * (players expect I-cyan / O-yellow / …), tuned to a cohesive neon set that
 * reads on the #0a0a12 well and holds its color under the additive glow layer
 * (phase 7 CP4) rather than blowing out to white.
 */
export const PIECE_COLORS: Readonly<Record<PieceId, number>> = {
  1: 0x22e0ff, // I — cyan
  2: 0xffd23e, // O — amber
  3: 0xb35cff, // T — violet
  4: 0x3be86b, // S — green
  5: 0xff4d6a, // Z — rose-red
  6: 0x4d7cff, // J — electric blue
  7: 0xff9d3c, // L — orange
}
