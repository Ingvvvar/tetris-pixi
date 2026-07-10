import { useEffect, useRef } from 'react'
import { createGameApp, type GameApp } from '../game/render/app'

/**
 * Dev-only reproducible runs: ?seed=<int> pins the 7-bag sequence. Absent or
 * invalid values (and all prod builds) fall back to DEFAULT_SEED inside core —
 * until phase 6 wires restart-with-new-seed, prod always plays the same game.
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

    createGameApp(devSeedFromUrl())
      .then((created) => {
        if (cancelled) {
          created.destroy()
          return
        }
        game = created
        container.appendChild(created.app.canvas)
        if (import.meta.env.DEV) {
          // The SURVIVING instance only (StrictMode dev-mounts two): used by
          // e2e verification, see .claude/skills/verify. Functions must never
          // sit on the state object itself (structuredClone would throw), so
          // the global is a { state, debug } pair, not the state.
          const devGlobals = globalThis as Record<string, unknown>
          devGlobals.__GAME__ = { state: created.game, debug: created.debug }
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
        // real unmount); a fresh mount will re-set them.
        const devGlobals = globalThis as Record<string, unknown>
        const exposed = devGlobals.__GAME__ as { state?: unknown } | undefined
        if (exposed?.state === game.game) {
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
