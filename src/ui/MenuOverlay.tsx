import { useMemo } from 'react'
import { GAME_MODES, type GameMode } from '../game/core/modes'
import { formatRecordValue, loadRecord } from '../game/records'
import { isMobileDevice } from '../game/settings'
import { CrtToggle } from './CrtToggle'
import { FullscreenToggle } from './FullscreenToggle'
import { GestureHints } from './GestureHints'

interface MenuOverlayProps {
  onPlay: () => void
  mode: GameMode
  onSelectMode: (mode: GameMode) => void
  crtEnabled: boolean
  crtUnavailable: boolean
  onToggleCrt: () => void
}

/** Mode label + one-line goal, shown on the menu selector (phase 9). */
const MODE_INFO: Record<GameMode, { name: string; goal: string }> = {
  marathon: { name: 'Marathon', goal: 'Endless' },
  sprint: { name: 'Sprint', goal: '40 lines' },
  ultra: { name: 'Ultra', goal: '2 minutes' },
}

/**
 * Start screen (SPEC §10). The Play click is a user gesture — phase 7 will
 * unlock Web Audio from exactly this path, keep it a real click handler.
 * No autoFocus on the button: Enter/Space activation would double up with
 * the window-level key handlers (Enter already starts via the keymap).
 * The title/hero, the animated gesture onboarding and the attract background
 * (rendered behind this overlay) are the phase-8 CP3 "first 10 seconds".
 */
export function MenuOverlay({
  onPlay,
  mode,
  onSelectMode,
  crtEnabled,
  crtUnavailable,
  onToggleCrt,
}: MenuOverlayProps) {
  // Show the control scheme that matches the INPUT, by pointer type (not screen
  // width): coarse-pointer (touch) devices get the animated gesture onboarding
  // — where swipe-up=hold now lives — desktops get the keyboard reference. Read
  // once; the primary pointer doesn't change mid-session (phase-8 task B).
  const touch = useMemo(() => isMobileDevice(), [])
  // The selected mode's personal best — so it's clear what there is to beat.
  // Re-read on each render (records only change on game over, which leaves the
  // menu, so a fresh read on the next menu mount reflects a just-set record).
  const best = loadRecord(mode)
  return (
    <div className="overlay menu-overlay" data-testid="menu-overlay">
      <h1 className="game-title" data-text="TETRIS">
        TETRIS
      </h1>
      <div className="mode-select" role="radiogroup" aria-label="Game mode">
        {GAME_MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            className={`mode-option${mode === m ? ' mode-option--active' : ''}`}
            data-testid={`mode-${m}`}
            onClick={(e) => {
              // Drop focus so a following Enter/Space starts the game (window
              // handler) instead of re-selecting this button (project convention).
              e.currentTarget.blur()
              onSelectMode(m)
            }}
          >
            <span className="mode-name">{MODE_INFO[m].name}</span>
            <span className="mode-goal">{MODE_INFO[m].goal}</span>
          </button>
        ))}
      </div>
      <p className="menu-record" data-testid="menu-record">
        {best ? (
          <>
            Best {mode === 'sprint' ? 'time' : 'score'}: <b>{formatRecordValue(mode, best)}</b>
          </>
        ) : (
          'No record yet'
        )}
      </p>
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
        <CrtToggle enabled={crtEnabled} unavailable={crtUnavailable} onToggle={onToggleCrt} />
        <FullscreenToggle />
      </div>
    </div>
  )
}
