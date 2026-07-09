// Pixi rendering layer. Owns the Application, the fixed-tick loop and the
// (phase 1: placeholder) scene. React never touches any of this directly.

import { Application, Container, Graphics, type Ticker } from 'pixi.js'
import { BOARD_COLS, CELL_SIZE, VISIBLE_ROWS } from '../core/constants'
import { createGame, tickGame, type GameState } from '../core/gameState'
import { advanceFrame } from '../core/loop'

/** Logical size of the visible well in pixels. */
export const WELL_WIDTH = BOARD_COLS * CELL_SIZE
export const WELL_HEIGHT = VISIBLE_ROWS * CELL_SIZE
/** Breathing room around the well (placeholder layout; phase 6 redoes it). */
const MARGIN = 20

const BACKGROUND = 0x0a0a12
const WELL_BORDER = 0x66e6ff
const GRID_LINE = 0x2a3550

export interface GameApp {
  app: Application
  /** Core game state (read-only for callers; the loop owns mutation). */
  game: GameState
  destroy(): void
}

/** Empty-well placeholder: neon border + a subtle cell grid. */
function createWellPlaceholder(): Graphics {
  const g = new Graphics()
  for (let col = 1; col < BOARD_COLS; col++) {
    g.moveTo(col * CELL_SIZE, 0).lineTo(col * CELL_SIZE, WELL_HEIGHT)
  }
  for (let row = 1; row < VISIBLE_ROWS; row++) {
    g.moveTo(0, row * CELL_SIZE).lineTo(WELL_WIDTH, row * CELL_SIZE)
  }
  g.stroke({ width: 1, color: GRID_LINE, alpha: 0.6 })
  g.rect(0, 0, WELL_WIDTH, WELL_HEIGHT).stroke({ width: 2, color: WELL_BORDER, alpha: 0.9 })
  return g
}

/** Creates and initializes the Pixi application (async in v8). */
export async function createGameApp(): Promise<GameApp> {
  const app = new Application()
  await app.init({
    width: WELL_WIDTH + MARGIN * 2,
    height: WELL_HEIGHT + MARGIN * 2,
    background: BACKGROUND,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  })

  if (import.meta.env.DEV) {
    // Expose for Pixi DevTools and e2e verification (see .claude/skills/verify).
    ;(globalThis as Record<string, unknown>).__PIXI_APP__ = app
  }

  const game = createGame()

  const scene = new Container()
  scene.position.set(MARGIN, MARGIN)
  scene.addChild(createWellPlaceholder())
  app.stage.addChild(scene)

  // Fixed-tick loop with an accumulator (core/loop.ts); render will
  // interpolate with alpha once there is a falling piece (phase 3).
  let accumulatorMs = 0
  const gameLoop = (ticker: Ticker): void => {
    const frame = advanceFrame(accumulatorMs, ticker.deltaMS)
    accumulatorMs = frame.accumulatorMs
    for (let i = 0; i < frame.ticks; i++) {
      tickGame(game)
    }
  }
  app.ticker.add(gameLoop)

  const destroy = (): void => {
    app.ticker.remove(gameLoop)
    app.destroy(true, { children: true })
  }

  return { app, game, destroy }
}
