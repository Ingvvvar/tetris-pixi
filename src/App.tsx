import { useEffect, useState } from 'react'
import { commandBridge, gameBridge, type UiAction } from './game/bridge'
import type { GamePhase } from './game/core/machine'
import type { PieceId } from './game/core/pieces'
import { GameCanvas } from './ui/GameCanvas'
import { GameOverOverlay } from './ui/GameOverOverlay'
import { Hud, type HudHold, type HudStats } from './ui/Hud'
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
  const [stats, setStats] = useState<HudStats>({ score: 0, lines: 0, level: 1 })
  const [queue, setQueue] = useState<readonly PieceId[]>([])
  const [hold, setHold] = useState<HudHold>({ pieceId: null, holdUsed: false })
  const [muted, setMuted] = useState(false)

  useEffect(() => {
    const offs = [
      gameBridge.on('phaseChanged', setPhase),
      gameBridge.on('statsChanged', setStats),
      gameBridge.on('queueChanged', setQueue),
      gameBridge.on('holdChanged', setHold),
      gameBridge.on('muteChanged', setMuted),
    ]
    return () => {
      for (const off of offs) off()
    }
  }, [])

  const send = (action: UiAction): void => {
    commandBridge.emit('uiAction', action)
  }

  const inSession = phase === 'playing' || phase === 'paused' || phase === 'gameover'

  return (
    <div className="app">
      <GameCanvas />
      {inSession && (
        <Hud
          stats={stats}
          queue={queue}
          hold={hold}
          muted={muted}
          onHold={() => send('hold')}
          onPause={() => send('pause')}
          onToggleMute={() => send('toggleMute')}
        />
      )}
      {phase === 'menu' && <MenuOverlay onPlay={() => send('start')} />}
      {phase === 'paused' && (
        <PauseOverlay onResume={() => send('resume')} onQuit={() => send('quitToMenu')} />
      )}
      {phase === 'gameover' && (
        <GameOverOverlay stats={stats} onRestart={() => send('restart')} onMenu={() => send('quitToMenu')} />
      )}
    </div>
  )
}
