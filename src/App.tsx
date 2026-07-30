import { useEffect, useMemo, useState } from 'react'
import { commandBridge, gameBridge, type GameEnded, type UiAction } from './game/bridge'
import type { GamePhase } from './game/core/machine'
import type { GameMode } from './game/core/modes'
import type { PieceId } from './game/core/pieces'
import {
  isMobileDevice,
  loadCrtEnabled,
  prefersReducedMotion,
  resolveCrt,
  saveCrtEnabled,
} from './game/settings'
import { AttractBackground } from './ui/AttractBackground'
import { CrtOverlay } from './ui/CrtOverlay'
import { GameCanvas } from './ui/GameCanvas'
import { GameOverOverlay } from './ui/GameOverOverlay'
import { Hud, type HudHold, type HudStats, type TSpinBanner } from './ui/Hud'
import { MenuOverlay } from './ui/MenuOverlay'
import { PauseOverlay } from './ui/PauseOverlay'

/**
 * React shell (CLAUDE.md rule 4): the game lives in Pixi; React renders the
 * menu, HUD and overlays from rare bridge events and sends UiActions back.
 * Defaults mirror the orchestrator's boot state (menu, zeros) — the initial
 * full sync arrives after the async Pixi init, and every dispatch re-emits a
 * full snapshot, so an HMR-remounted shell recovers on the next action.
 */
export default function App() {
  const [phase, setPhase] = useState<GamePhase>('menu')
  const [stats, setStats] = useState<HudStats>({ score: 0, lines: 0, level: 1, combo: -1 })
  const [queue, setQueue] = useState<readonly PieceId[]>([])
  const [hold, setHold] = useState<HudHold>({ pieceId: null, holdUsed: false })
  const [muted, setMuted] = useState(false)
  const [tSpin, setTSpin] = useState<TSpinBanner | null>(null)
  const [crtEnabled, setCrtEnabled] = useState(loadCrtEnabled)
  // The renderer had to drop the CRT post-process after a frame error (phase 10,
  // render/frameGuard.ts). Session-only and one-way: the effects are gone, so
  // the toggle must say so instead of reading "On" over nothing — and must not
  // let the player re-arm the filter that just took the renderer down.
  const [crtUnavailable, setCrtUnavailable] = useState(false)
  // Mode (phase 9): the menu selects it; App and the orchestrator hold it in
  // sync (a setMode command mirrors this state), so the HUD reads the active
  // game's mode from here and restart keeps it. `time` is the mode timer's
  // display value in ticks (Sprint elapsed / Ultra remaining), pushed ≤10 Hz.
  const [mode, setMode] = useState<GameMode>('marathon')
  const [time, setTime] = useState(0)
  // Final stats + record for the Game Over screen (phase 9 CP4).
  const [ended, setEnded] = useState<GameEnded | null>(null)
  // Device class and motion preference are read once (they don't change mid-play);
  // the config re-resolves only when the user toggles CRT. reducedMotion also
  // gates the attract-background animation (phase 8 CP3): under it the falling
  // tetrominoes are dropped and only the static grid remains.
  const reducedMotion = useMemo(() => prefersReducedMotion(), [])
  const crtConfig = useMemo(
    () =>
      resolveCrt({
        enabled: crtEnabled && !crtUnavailable,
        mobile: isMobileDevice(),
        reducedMotion,
      }),
    [crtEnabled, crtUnavailable, reducedMotion],
  )

  useEffect(() => {
    const offs = [
      // Every session boundary (start/restart/quit/pause) re-emits a FULL
      // snapshot, so phaseChanged fires even on playing→playing (restart) —
      // clearing the transient T-spin banner so a stale one never bleeds into
      // the next game (review finding).
      gameBridge.on('phaseChanged', (p) => {
        setPhase(p)
        setTSpin(null)
      }),
      gameBridge.on('statsChanged', setStats),
      gameBridge.on('queueChanged', setQueue),
      gameBridge.on('holdChanged', setHold),
      gameBridge.on('muteChanged', setMuted),
      gameBridge.on('tSpin', setTSpin),
      gameBridge.on('timeChanged', setTime),
      gameBridge.on('gameEnded', setEnded),
      gameBridge.on('crtUnavailable', setCrtUnavailable),
    ]
    return () => {
      for (const off of offs) off()
    }
  }, [])

  // The T-spin banner is transient: a fresh event object each time re-arms the
  // timer, so back-to-back T-spins keep it visible.
  useEffect(() => {
    if (tSpin === null) return
    const id = setTimeout(() => setTSpin(null), 1200)
    return () => clearTimeout(id)
  }, [tSpin])

  const send = (action: UiAction): void => {
    commandBridge.emit('uiAction', action)
  }

  const selectMode = (next: GameMode): void => {
    setMode(next)
    commandBridge.emit('setMode', next) // the orchestrator uses it on start/restart
  }

  const toggleCrt = (): void => {
    if (crtUnavailable) return // the renderer already refused it this session
    setCrtEnabled((prev) => {
      const next = !prev
      // Persist BEFORE telling the Pixi side, which re-reads the stored value.
      saveCrtEnabled(next)
      commandBridge.emit('uiAction', 'toggleCrt')
      return next
    })
  }

  const inSession = phase === 'playing' || phase === 'paused' || phase === 'gameover'

  return (
    <div className="app">
      <GameCanvas />
      {/* Attract background sits UNDER the CRT overlay (menu only) so its
          scanlines/vignette wash over the drifting tetrominoes. */}
      {phase === 'menu' && <AttractBackground animated={!reducedMotion} />}
      <CrtOverlay config={crtConfig} />
      {inSession && (
        <Hud
          stats={stats}
          queue={queue}
          hold={hold}
          muted={muted}
          tSpin={tSpin}
          mode={mode}
          time={time}
          onHold={() => send('hold')}
          onPause={() => send('pause')}
          onToggleMute={() => send('toggleMute')}
        />
      )}
      {phase === 'menu' && (
        <MenuOverlay
          onPlay={() => send('start')}
          mode={mode}
          onSelectMode={selectMode}
          crtEnabled={crtEnabled}
          crtUnavailable={crtUnavailable}
          onToggleCrt={toggleCrt}
        />
      )}
      {phase === 'paused' && (
        <PauseOverlay
          onResume={() => send('resume')}
          onQuit={() => send('quitToMenu')}
          crtEnabled={crtEnabled}
          crtUnavailable={crtUnavailable}
          onToggleCrt={toggleCrt}
        />
      )}
      {phase === 'gameover' && ended !== null && (
        <GameOverOverlay ended={ended} onRestart={() => send('restart')} onMenu={() => send('quitToMenu')} />
      )}
    </div>
  )
}
