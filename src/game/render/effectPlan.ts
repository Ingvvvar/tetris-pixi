// Pure tick-batch → effect-directive mapping (phase 7 CP3) — the visual
// sibling of sfxForTickEvents. The Pixi layer (effects.ts) consumes these
// blindly; all POLICY (what fires when, shard caps, trail height) lives
// here where it is unit-tested. Payloads are fresh data, never views into
// the events.

import type { TickEvent } from '../core/gameState'
import { BOARD_COLS, PIECE_COLORS } from '../core/constants'

/** Shards per cleared cell — the reviewed plan's pool budget (768 total). */
export const SHARDS_PER_CELL = 4
export const SHARDS_PER_CELL_TETRIS = 6
/** Hard-drop trail height cap, in rows. */
export const TRAIL_MAX_ROWS = 6

export type EffectDirective =
  | { kind: 'lockFlash'; cells: Array<[number, number]>; color: number }
  | { kind: 'dropTrail'; columns: Array<{ col: number; topRow: number }>; heightRows: number }
  | { kind: 'rowFlash'; rows: number[] }
  | {
      kind: 'shards'
      cells: Array<{ col: number; row: number; color: number }>
      perCell: number
      tetris: boolean
    }
  | { kind: 'collapse'; rows: number[] }
  /** Screen shake: 'full' for a Tetris, 'light' for a hard-drop lock (phase 8 CP2). */
  | { kind: 'shake'; strength: 'light' | 'full' }
  | { kind: 'framePulse' }
  /** A bright full-well flash for a T-spin (SPEC §12); brighter for a full spin. */
  | { kind: 'tSpinFlash'; variant: 'mini' | 'full' }

export function effectsForTickEvents(events: readonly TickEvent[]): EffectDirective[] {
  const out: EffectDirective[] = []
  const hardDropped = events.find((e) => e.type === 'hardDropped')
  // A Tetris shakes FULL; a plain hard-drop lock shakes LIGHT — but a
  // hard-drop Tetris shakes FULL only (no double), so the light shake is
  // suppressed when a Tetris is in the batch.
  const tetrisInBatch = events.some((e) => e.type === 'linesCleared' && e.tetris)
  for (const event of events) {
    switch (event.type) {
      case 'pieceLocked': {
        out.push({
          kind: 'lockFlash',
          cells: event.cells.map(([c, r]) => [c, r]),
          color: PIECE_COLORS[event.pieceId],
        })
        // The trail belongs to the hard drop but needs the landing cells,
        // so it fires only when both events share the batch (they always do
        // in core: a hard drop locks in the same tick). A grounded hard
        // drop (0 rows) leaves no trail.
        if (hardDropped !== undefined && hardDropped.rows > 0) {
          const topByCol = new Map<number, number>()
          for (const [c, r] of event.cells) {
            const top = topByCol.get(c)
            if (top === undefined || r > top) topByCol.set(c, r)
          }
          out.push({
            kind: 'dropTrail',
            columns: [...topByCol.entries()]
              .sort(([a], [b]) => a - b)
              .map(([col, topRow]) => ({ col, topRow })),
            heightRows: Math.min(hardDropped.rows, TRAIL_MAX_ROWS),
          })
        }
        // The hard drop's weight: a light shake (unless a Tetris already shakes).
        if (hardDropped !== undefined && !tetrisInBatch) {
          out.push({ kind: 'shake', strength: 'light' })
        }
        break
      }
      case 'linesCleared': {
        out.push({ kind: 'rowFlash', rows: [...event.rows] })
        const cells: Array<{ col: number; row: number; color: number }> = []
        event.rows.forEach((row, i) => {
          for (let col = 0; col < BOARD_COLS; col++) {
            cells.push({ col, row, color: PIECE_COLORS[event.cellColors[i][col]] })
          }
        })
        out.push({
          kind: 'shards',
          cells,
          perCell: event.tetris ? SHARDS_PER_CELL_TETRIS : SHARDS_PER_CELL,
          tetris: event.tetris,
        })
        out.push({ kind: 'collapse', rows: [...event.rows] })
        if (event.tetris) out.push({ kind: 'shake', strength: 'full' })
        break
      }
      case 'levelChanged':
        out.push({ kind: 'framePulse' })
        break
      case 'tSpin':
        out.push({ kind: 'tSpinFlash', variant: event.variant })
        break
      case 'pieceSpawned':
      case 'pieceMoved':
      case 'pieceRotated':
      case 'softDropped':
      case 'hardDropped': // handled alongside pieceLocked above
      case 'pieceHeld':
      case 'combo': // combo is HUD-only, no visual effect
      case 'statusChanged':
      case 'gameOver':
        break
    }
  }
  return out
}
