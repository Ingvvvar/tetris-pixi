import { PIECES, type PieceId } from '../game/core/pieces'
import { PIECE_COLORS } from '../game/core/constants'

/**
 * Menu attract background (phase 8 CP3): faint tetrominoes drifting down over a
 * slowly pulsing neon grid. Purely decorative CSS/compositor animation (only
 * `transform`/`opacity` animate → no per-frame layout or paint, cheap on the
 * mobile GPU too). `animated:false` (reduced motion) renders just the static
 * grid — no falling pieces. Rendered behind the menu overlay; never interactive.
 */

interface Faller {
  id: PieceId
  leftPct: number
  delayS: number
  durationS: number
  cellPx: number
}

// Fixed layout (deterministic, spread across the width). Slow (12–20s) drifts.
const FALLERS: Faller[] = [
  { id: 1, leftPct: 6, delayS: 0, durationS: 17, cellPx: 22 },
  { id: 3, leftPct: 18, delayS: 6, durationS: 20, cellPx: 16 },
  { id: 5, leftPct: 31, delayS: 11, durationS: 15, cellPx: 20 },
  { id: 2, leftPct: 44, delayS: 3, durationS: 19, cellPx: 18 },
  { id: 6, leftPct: 57, delayS: 8, durationS: 16, cellPx: 22 },
  { id: 4, leftPct: 69, delayS: 13, durationS: 21, cellPx: 16 },
  { id: 7, leftPct: 81, delayS: 2, durationS: 18, cellPx: 20 },
  { id: 1, leftPct: 92, delayS: 9, durationS: 14, cellPx: 14 },
]

/** Spawn-shape cell grid, top row first (PIECES offsets are y-UP → flip rows). */
function shapeRows(pieceId: PieceId): boolean[][] {
  const cells = PIECES[pieceId].cells[0]
  const xs = cells.map(([x]) => x)
  const ys = cells.map(([, y]) => y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const filled = new Set(cells.map(([x, y]) => `${x},${y}`))
  const rows: boolean[][] = []
  for (let y = maxY; y >= minY; y--) {
    const row: boolean[] = []
    for (let x = minX; x <= maxX; x++) row.push(filled.has(`${x},${y}`))
    rows.push(row)
  }
  return rows
}

function FallingPiece({ id, leftPct, delayS, durationS, cellPx }: Faller) {
  const rows = shapeRows(id)
  const color = `#${PIECE_COLORS[id].toString(16).padStart(6, '0')}`
  return (
    <div
      className="attract-piece"
      style={{
        left: `${leftPct}%`,
        animationDelay: `${delayS}s`,
        animationDuration: `${durationS}s`,
        gridTemplateColumns: `repeat(${rows[0].length}, ${cellPx}px)`,
      }}
    >
      {rows.flat().map((on, i) => (
        <span
          key={i}
          style={
            on
              ? { width: cellPx, height: cellPx, background: color, boxShadow: `0 0 6px ${color}` }
              : { width: cellPx, height: cellPx }
          }
        />
      ))}
    </div>
  )
}

export function AttractBackground({ animated }: { animated: boolean }) {
  return (
    <div className="attract" aria-hidden="true" data-testid="attract-bg">
      <div className="attract-grid" />
      {animated && FALLERS.map((f, i) => <FallingPiece key={i} {...f} />)}
    </div>
  )
}
