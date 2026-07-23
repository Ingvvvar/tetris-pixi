import type { PieceId } from '../game/core/pieces'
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
  onHold: () => void
  onPause: () => void
  onToggleMute: () => void
}

const LINE_NAMES = ['', 'Single', 'Double', 'Triple']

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
export function Hud({ stats, queue, hold, muted, tSpin, onHold, onPause, onToggleMute }: HudProps) {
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
          <div className="stat">
            <dt>Score</dt>
            <dd data-testid="hud-score">{stats.score}</dd>
          </div>
          <div className="stat">
            <dt>Level</dt>
            <dd data-testid="hud-level">{stats.level}</dd>
          </div>
          <div className="stat">
            <dt>Lines</dt>
            <dd data-testid="hud-lines">{stats.lines}</dd>
          </div>
          {stats.combo >= 1 && (
            <div className="stat stat-combo">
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
