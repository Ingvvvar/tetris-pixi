import { useEffect, useRef } from 'react'
import { createGameApp, type GameApp } from '../game/render/app'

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

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    // Unmount (incl. StrictMode's dev remount) can happen before async init resolves.
    let cancelled = false
    let game: GameApp | null = null

    // createGameApp appends its canvas into the container and letterboxes to
    // its size; the StrictMode twin's canvas is removed by created.destroy().
    createGameApp(container, devSeedFromUrl())
      .then((created) => {
        if (cancelled) {
          created.destroy()
          return
        }
        game = created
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
        console.error('Failed to initialize Pixi application', error)
      })

    return () => {
      cancelled = true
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

  return <div ref={containerRef} className="game-canvas" />
}
