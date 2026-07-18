import { PIECES, type PieceId } from '../game/core/pieces'
import { PIECE_COLORS } from '../game/core/constants'

/**
 * Static mini-render of a piece's SPAWN shape as a CSS grid — pure data from
 * core (PIECES offsets are x-right/y-UP, so rows are emitted top-down as
 * maxY→minY). Used by the HUD next-queue and hold slot; re-renders only when
 * the piece id changes (rare bridge events, never per-frame).
 */
export function PiecePreview({ pieceId }: { pieceId: PieceId }) {
  const cells = PIECES[pieceId].cells[0]
  const xs = cells.map(([x]) => x)
  const ys = cells.map(([, y]) => y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const filled = new Set(cells.map(([x, y]) => `${x},${y}`))
  const color = `#${PIECE_COLORS[pieceId].toString(16).padStart(6, '0')}`

  const grid: boolean[] = []
  for (let y = maxY; y >= minY; y--) {
    for (let x = minX; x <= maxX; x++) {
      grid.push(filled.has(`${x},${y}`))
    }
  }

  return (
    <span
      className="piece-preview"
      data-piece={pieceId}
      style={{ gridTemplateColumns: `repeat(${maxX - minX + 1}, 1fr)` }}
    >
      {grid.map((on, i) => (
        <span
          key={i}
          className="preview-cell"
          // Neon glow in the piece's own color (phase 7 CP4), so HUD previews
          // read as the same material as the glowing well.
          style={on ? { background: color, boxShadow: `0 0 5px ${color}` } : undefined}
        />
      ))}
    </span>
  )
}
