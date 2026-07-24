import type { GameEnded } from '../game/bridge'
import { SPRINT_TARGET_LINES } from '../game/core/constants'
import { formatRecordValue } from '../game/records'
import { formatTime, pps } from '../game/stats'

interface GameOverOverlayProps {
  ended: GameEnded
  onRestart: () => void
  onMenu: () => void
}

/**
 * End-of-game heading, framed by how the run ended (phase 9 CP4). A mode success
 * (Sprint 40 / Ultra time-up) reads as an achievement; a top-out is "Game Over",
 * and a Sprint top-out is an "Unfinished" attempt — never presented as a result.
 */
function heading({ mode, reason }: GameEnded): string {
  if (reason === 'complete') return 'Sprint Cleared!'
  if (reason === 'timeUp') return "Time's Up!"
  return mode === 'sprint' ? 'Unfinished' : 'Game Over'
}

/** Game-over screen (SPEC §10 + phase 9): full run stats, record, restart/menu. */
export function GameOverOverlay({ ended, onRestart, onMenu }: GameOverOverlayProps) {
  const { mode, result, extra, record } = ended
  const linesLabel = mode === 'sprint' ? `${result.lines}/${SPRINT_TARGET_LINES}` : String(result.lines)
  return (
    <div className="overlay gameover-overlay" data-testid="gameover-overlay">
      <h2 className="overlay-title" data-testid="gameover-heading">
        {heading(ended)}
      </h2>
      {record.isNew && (
        <div className="new-record" data-testid="new-record" role="status">
          ★ New Record ★
        </div>
      )}
      <dl className="final-stats">
        <dt>Time</dt>
        <dd data-testid="final-time">{formatTime(result.timeTicks)}</dd>
        <dt>Score</dt>
        <dd data-testid="final-score">{result.score}</dd>
        <dt>Level</dt>
        <dd data-testid="final-level">{result.level}</dd>
        <dt>Lines</dt>
        <dd data-testid="final-lines">{linesLabel}</dd>
        <dt>PPS</dt>
        <dd data-testid="final-pps">{pps(extra.piecesPlaced, result.timeTicks).toFixed(2)}</dd>
        <dt>Tetris</dt>
        <dd data-testid="final-tetris">{extra.tetrisCount}</dd>
        <dt>T-Spins</dt>
        <dd data-testid="final-tspins">{extra.tspinCount}</dd>
        <dt>Max Combo</dt>
        <dd data-testid="final-combo">{extra.maxCombo}</dd>
      </dl>
      <p className="record-line" data-testid="record-line">
        Best {mode === 'sprint' ? 'time' : 'score'}:{' '}
        <b>{record.best ? formatRecordValue(mode, record.best) : '—'}</b>
      </p>
      <div className="gameover-actions">
        <button type="button" className="btn btn-primary" data-testid="restart-button" onClick={onRestart}>
          Restart
        </button>
        <button type="button" className="btn" data-testid="menu-button" onClick={onMenu}>
          Menu
        </button>
      </div>
    </div>
  )
}
