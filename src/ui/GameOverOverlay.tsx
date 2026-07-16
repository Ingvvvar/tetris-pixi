import type { HudStats } from './Hud'

interface GameOverOverlayProps {
  stats: HudStats
  onRestart: () => void
  onMenu: () => void
}

/** Game-over screen (SPEC §10): final stats + restart (new seed) / menu. */
export function GameOverOverlay({ stats, onRestart, onMenu }: GameOverOverlayProps) {
  return (
    <div className="overlay gameover-overlay" data-testid="gameover-overlay">
      <h2 className="overlay-title">Game Over</h2>
      <dl className="final-stats">
        <dt>Score</dt>
        <dd data-testid="final-score">{stats.score}</dd>
        <dt>Level</dt>
        <dd data-testid="final-level">{stats.level}</dd>
        <dt>Lines</dt>
        <dd data-testid="final-lines">{stats.lines}</dd>
      </dl>
      <button type="button" className="btn btn-primary" data-testid="restart-button" onClick={onRestart}>
        Restart
      </button>
      <button type="button" className="btn" data-testid="menu-button" onClick={onMenu}>
        Menu
      </button>
    </div>
  )
}
