import { useMemo } from 'react'
import { isMobileDevice } from '../game/settings'
import { CrtToggle } from './CrtToggle'
import { FullscreenToggle } from './FullscreenToggle'
import { GestureHints } from './GestureHints'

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
 * The title/hero, the animated gesture onboarding and the attract background
 * (rendered behind this overlay) are the phase-8 CP3 "first 10 seconds".
 */
export function MenuOverlay({ onPlay, crtEnabled, onToggleCrt }: MenuOverlayProps) {
  // Show the control scheme that matches the INPUT, by pointer type (not screen
  // width): coarse-pointer (touch) devices get the animated gesture onboarding
  // — where swipe-up=hold now lives — desktops get the keyboard reference. Read
  // once; the primary pointer doesn't change mid-session (phase-8 task B).
  const touch = useMemo(() => isMobileDevice(), [])
  return (
    <div className="overlay menu-overlay" data-testid="menu-overlay">
      <h1 className="game-title" data-text="TETRIS">
        TETRIS
      </h1>
      <button type="button" className="btn btn-primary btn-play" data-testid="play-button" onClick={onPlay}>
        Play
      </button>
      {touch ? (
        <GestureHints />
      ) : (
        <div className="controls-hint" data-testid="keyboard-hint">
          <p>← → move · ↑ / X rotate · Z rotate ccw · ↓ soft drop</p>
          <p>Space hard drop · C / Shift hold · Esc / P pause</p>
        </div>
      )}
      <div className="settings-row">
        <CrtToggle enabled={crtEnabled} onToggle={onToggleCrt} />
        <FullscreenToggle />
      </div>
    </div>
  )
}
