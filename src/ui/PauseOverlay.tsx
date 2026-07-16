interface PauseOverlayProps {
  onResume: () => void
  onQuit: () => void
}

/**
 * Pause screen (SPEC §10): the tick is frozen by core; this overlay dims and
 * blurs the board behind it (anti-peeking, CSS backdrop-filter with an
 * opaque-ish fallback tint).
 */
export function PauseOverlay({ onResume, onQuit }: PauseOverlayProps) {
  return (
    <div className="overlay pause-overlay" data-testid="pause-overlay">
      <h2 className="overlay-title">Paused</h2>
      <button type="button" className="btn btn-primary" data-testid="resume-button" onClick={onResume}>
        Resume
      </button>
      <button type="button" className="btn" data-testid="quit-button" onClick={onQuit}>
        Quit to menu
      </button>
    </div>
  )
}
