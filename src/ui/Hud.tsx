import type { ReactNode } from 'react'
import { SPRINT_TARGET_LINES } from '../game/core/constants'
import type { GameMode } from '../game/core/modes'
import type { PieceId } from '../game/core/pieces'
import { formatTime } from '../game/stats'
import { PiecePreview } from './PiecePreview'

export interface HudStats {
  score: number
  lines: number
  level: number
  /** Combo counter (SPEC §7): −1 outside a chain; shown when ≥ 1. */
  combo: number
}

export interface HudHold {
  pieceId: PieceId | null
  holdUsed: boolean
}

/** Transient T-spin banner (phase 7b): shown briefly on a T-spin lock. */
export interface TSpinBanner {
  variant: 'mini' | 'full'
  lines: number
}

interface HudProps {
  stats: HudStats
  queue: readonly PieceId[]
  hold: HudHold
  muted: boolean
  tSpin: TSpinBanner | null
  /** Active mode (phase 9): picks which metrics the stat block shows. */
  mode: GameMode
  /** Mode timer in TICKS (Sprint elapsed / Ultra remaining); formatted here. */
  time: number
  onHold: () => void
  onPause: () => void
  onToggleMute: () => void
}

const LINE_NAMES = ['', 'Single', 'Double', 'Triple']

/**
 * The metric cells for the mode (phase 9): Marathon shows Score/Level/Lines;
 * Sprint leads with the elapsed Time + Lines progress (X/40); Ultra leads with
 * the remaining Time + Score. The 2×2 compact portrait overlay holds up to four
 * cells (a combo cell is appended below), so each set stays ≤ 3 here.
 */
function modeStatCells(mode: GameMode, stats: HudStats, time: number): ReactNode[] {
  const score = (
    <div className="stat" key="score">
      <dt>Score</dt>
      <dd data-testid="hud-score">{stats.score}</dd>
    </div>
  )
  const level = (
    <div className="stat" key="level">
      <dt>Level</dt>
      <dd data-testid="hud-level">{stats.level}</dd>
    </div>
  )
  const lines = (label: string) => (
    <div className="stat" key="lines">
      <dt>Lines</dt>
      <dd data-testid="hud-lines">{label}</dd>
    </div>
  )
  const timeCell = (label: string) => (
    <div className="stat stat-time" key="time">
      <dt>{label}</dt>
      <dd data-testid="hud-time">{formatTime(time)}</dd>
    </div>
  )
  // Cell order feeds the 2×2 grid row-by-row (r1c1, r1c2, r2c1, r2c2 + combo).
  // Keep the two WIDEST metrics in the SAME column so the block stays narrow
  // enough for the 340px overlay: Ultra stacks Time over Score (both left),
  // Level/combo on the right — mirroring Marathon's Score-over-Lines layout.
  switch (mode) {
    case 'sprint':
      return [timeCell('Time'), lines(`${stats.lines}/${SPRINT_TARGET_LINES}`), level]
    case 'ultra':
      return [timeCell('Left'), level, score]
    default:
      return [score, level, lines(String(stats.lines))]
  }
}

/** "T-Spin Double", "T-Spin Mini", … from the banner payload. */
function tSpinLabel({ variant, lines }: TSpinBanner): string {
  const kind = variant === 'mini' ? 'T-Spin Mini' : 'T-Spin'
  const suffix = LINE_NAMES[lines] ?? ''
  return suffix ? `${kind} ${suffix}` : kind
}

/**
 * In-game HUD (SPEC §13 phase 6): hold slot (tappable — SPEC §9.2), stats,
 * next queue, pause button. Rendered as two side panels placed around the
 * canvas by CSS `order`. Data arrives only via bridge events (rare/throttled);
 * nothing here polls the game.
 */
export function Hud({ stats, queue, hold, muted, tSpin, mode, time, onHold, onPause, onToggleMute }: HudProps) {
  return (
    <>
      {tSpin !== null && (
        <div className="tspin-banner" data-testid="tspin-banner" role="status">
          {tSpinLabel(tSpin)}
        </div>
      )}
      <aside className="hud hud-left">
        <button
          type="button"
          className="hold-slot"
          data-testid="hold-slot"
          onClick={onHold}
          disabled={hold.holdUsed}
          aria-label="Hold piece"
        >
          <span className="hud-label">Hold</span>
          {hold.pieceId !== null ? (
            <PiecePreview pieceId={hold.pieceId} />
          ) : (
            <span className="hold-empty">—</span>
          )}
        </button>
        <dl className="hud-stats">
          {modeStatCells(mode, stats, time)}
          {stats.combo >= 1 && (
            <div className="stat stat-combo" key="combo">
              <dt className="hud-combo-label">Combo</dt>
              <dd className="hud-combo" data-testid="hud-combo">
                ×{stats.combo}
              </dd>
            </div>
          )}
        </dl>
      </aside>
      <aside className="hud hud-right">
        <button
          type="button"
          className="pause-button"
          data-testid="pause-button"
          onClick={(e) => {
            // Drop focus: a focused button owns Enter/Space via the keyboard
            // guard — the NEXT Space must hard-drop, not re-click the button.
            e.currentTarget.blur()
            onPause()
          }}
          aria-label="Pause"
        >
          ❚❚
        </button>
        <button
          type="button"
          className="pause-button"
          data-testid="mute-button"
          onClick={(e) => {
            e.currentTarget.blur()
            onToggleMute()
          }}
          aria-label={muted ? 'Unmute' : 'Mute'}
        >
          {muted ? '🔇' : '🔊'}
        </button>
        <span className="hud-label">Next</span>
        <ol className="next-queue" data-testid="next-queue">
          {queue.map((id, i) => (
            <li key={i}>
              <PiecePreview pieceId={id} />
            </li>
          ))}
        </ol>
      </aside>
    </>
  )
}
