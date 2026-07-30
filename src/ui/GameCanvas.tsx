import { useEffect, useRef, useState } from 'react'
import { gameBridge } from '../game/bridge'
import { createGameApp, type GameApp } from '../game/render/app'

/** How long the renderer may take to come up before we tell the player it failed. */
const INIT_TIMEOUT_MS = 10_000

/**
 * Dev-only reproducible runs: ?seed=<int> pins the 7-bag sequence of EVERY
 * session (each restart replays the same game). Absent or invalid values —
 * and all prod builds — mean every start/restart draws a fresh random seed
 * inside the orchestrator (SPEC §8: restart with a new seed).
 */
function devSeedFromUrl(): number | undefined {
  if (!import.meta.env.DEV) return undefined
  const raw = new URLSearchParams(window.location.search).get('seed')
  // Number('') and Number('   ') are 0 — treat blank as absent, not as seed 0.
  if (raw === null || raw.trim() === '') return undefined
  const parsed = Number(raw)
  return Number.isInteger(parsed) ? parsed : undefined
}

/**
 * Mounts the Pixi Application into a plain div, outside React's render cycle.
 * Game state never flows through React; see src/game/bridge.ts for events.
 */
export function GameCanvas() {
  const containerRef = useRef<HTMLDivElement>(null)
  /**
   * Renderer init failed. Every commandBridge subscription lives INSIDE
   * createGameApp, after `await app.init(...)`, so when init rejects there is no
   * subscriber at all: the menu still renders (it is plain DOM) and Play does
   * nothing, forever, with only a console line to explain it. Say so on screen
   * instead of leaving a live menu with a dead button.
   */
  const [initError, setInitError] = useState<string | null>(null)
  /**
   * The frame guard (render/frameGuard.ts) stopped the render loop after a
   * second throw. Kept apart from initError: a renderer that came up and then
   * died mid-game is a different sentence to the player, and a late init
   * success must not clear it.
   */
  const [frameError, setFrameError] = useState<string | null>(null)

  useEffect(() => gameBridge.on('rendererFailed', setFrameError), [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    // Unmount (incl. StrictMode's dev remount) can happen before async init resolves.
    let cancelled = false
    let game: GameApp | null = null
    let settled = false

    // Init can also HANG rather than reject — verified: with every canvas
    // backend unavailable, app.init()'s promise simply never settles, so there
    // is no console error and no rejection to react to. The player sees exactly
    // the same thing either way (a menu whose buttons do nothing), so the
    // watchdog treats both the same. Generous, so a slow phone is never libelled.
    const watchdog = window.setTimeout(() => {
      if (!cancelled && !settled) setInitError('The renderer did not start in time.')
    }, INIT_TIMEOUT_MS)

    // createGameApp appends its canvas into the container and letterboxes to
    // its size; the StrictMode twin's canvas is removed by created.destroy().
    createGameApp(container, devSeedFromUrl())
      .then((created) => {
        settled = true
        window.clearTimeout(watchdog)
        if (cancelled) {
          created.destroy()
          return
        }
        game = created
        setInitError(null) // a late success clears a watchdog message
        if (import.meta.env.DEV) {
          // The SURVIVING instance only (StrictMode dev-mounts two): used by
          // e2e verification, see .claude/skills/verify. __GAME__ is the
          // devHook wrapper — `state` is a GETTER over the current session
          // (null in menu, a fresh object after every restart), so the
          // wrapper itself is the stable identity, never the state.
          const devGlobals = globalThis as Record<string, unknown>
          devGlobals.__GAME__ = created.devHook
          devGlobals.__PIXI_APP__ = created.app
        }
      })
      .catch((error: unknown) => {
        settled = true
        window.clearTimeout(watchdog)
        console.error('Failed to initialize Pixi application', error)
        if (!cancelled) setInitError(error instanceof Error ? error.message : String(error))
      })

    return () => {
      cancelled = true
      window.clearTimeout(watchdog)
      if (import.meta.env.DEV && game) {
        // Drop dev globals that point at the instance being destroyed (HMR /
        // real unmount); a fresh mount will re-set them. Identity is checked
        // on the WRAPPER: state may legitimately be null or a new session.
        const devGlobals = globalThis as Record<string, unknown>
        if (devGlobals.__GAME__ === game.devHook) {
          delete devGlobals.__GAME__
          delete devGlobals.__PIXI_APP__
        }
      }
      game?.destroy()
      game = null
    }
  }, [])

  // One panel, two ways to get there: the renderer never started, or it died
  // mid-frame and the guard stopped the loop. A live crash wins the wording —
  // telling someone mid-game that the game "can't start" would be nonsense.
  const failure =
    frameError !== null
      ? {
          title: 'The game stopped',
          lead: 'The graphics renderer crashed. Reload the page to try again.',
          detail: frameError,
        }
      : initError !== null
        ? {
            title: 'Can’t start the game',
            lead: 'This browser couldn’t initialise the graphics renderer.',
            detail: initError,
          }
        : null

  return (
    <>
      <div ref={containerRef} className="game-canvas" />
      {failure !== null && (
        // position: fixed, so it is out of flow and cannot disturb the app grid;
        // z-index above the overlays, or the menu would cover the explanation.
        <div className="init-error" role="alert">
          <h2>{failure.title}</h2>
          <p>{failure.lead}</p>
          <p className="init-error-detail">{failure.detail}</p>
        </div>
      )}
    </>
  )
}
