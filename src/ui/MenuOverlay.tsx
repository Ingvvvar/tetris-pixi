import { CrtToggle } from './CrtToggle'

interface MenuOverlayProps {
  onPlay: () => void
  crtEnabled: boolean
  onToggleCrt: () => void
}

/**
 * Start screen (SPEC §10). The Play click is a user gesture — phase 7 will
 * unlock Web Audio from exactly this path, keep it a real click handler.
 * No autoFocus on the button: Enter/Space activation would double up with
 * the window-level key handlers (Enter already starts via the keymap).
 */
export function MenuOverlay({ onPlay, crtEnabled, onToggleCrt }: MenuOverlayProps) {
  return (
    <div className="overlay menu-overlay" data-testid="menu-overlay">
      <h1 className="game-title">TETRIS</h1>
      <button type="button" className="btn btn-primary" data-testid="play-button" onClick={onPlay}>
        Play
      </button>
      <div className="controls-hint">
        <p>← → move · ↑ / X rotate · Z rotate ccw · ↓ soft drop</p>
        <p>Space hard drop · C / Shift hold · Esc / P pause</p>
        <p className="hint-touch">
          touch: drag to move · tap to rotate · flick down to drop · swipe up to hold
        </p>
      </div>
      <CrtToggle enabled={crtEnabled} onToggle={onToggleCrt} />
    </div>
  )
}
