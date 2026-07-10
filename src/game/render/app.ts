// Pixi rendering layer. Owns the Application, the fixed-tick loop and the
// scene (well + stack + active piece). React never touches any of this directly.

import { Application, Container, Graphics, type Ticker } from 'pixi.js'
import { getCell, pieceCells } from '../core/board'
import { isPieceId, type PieceId } from '../core/pieces'
import {
  BOARD_COLS,
  CELL_SIZE,
  PEEK_ROWS,
  PIECE_COLORS,
  VISIBLE_ROWS,
} from '../core/constants'
import {
  createGame,
  lockActivePiece,
  tickGame,
  type GameState,
  type TickEvent,
} from '../core/gameState'
import { advanceFrame } from '../core/loop'

/** Logical size of the visible well in pixels. */
export const WELL_WIDTH = BOARD_COLS * CELL_SIZE
export const WELL_HEIGHT = VISIBLE_ROWS * CELL_SIZE
/** Height of the dimmed buffer strip drawn above the well. */
export const PEEK_HEIGHT = PEEK_ROWS * CELL_SIZE
/** Breathing room around the well (placeholder layout; phase 6 redoes it). */
const MARGIN = 20

const BACKGROUND = 0x0a0a12
const WELL_BORDER = 0x66e6ff
const GRID_LINE = 0x2a3550
/** Cells in the buffer strip are dimmed to read as "outside the visible zone". */
const PEEK_ALPHA = 0.45

/** Dev-only helpers exposed for e2e verification; absent in prod builds. */
export interface GameDebug {
  /** Locks the active piece where it stands and spawns the next one. */
  lockAndSpawn(): TickEvent[]
}

export interface GameApp {
  app: Application
  /** Core game state (read-only for callers; the loop owns mutation). */
  game: GameState
  debug?: GameDebug
  destroy(): void
}

/**
 * The ONLY place where bottom-based board rows flip into top-based screen Y
 * (SPEC §1: the indexing convention must not leak). Row 21 (the top peek row)
 * maps to screen 0; rows above the peek strip are simply not drawn.
 */
function boardRowToScreenY(row: number): number {
  return (VISIBLE_ROWS + PEEK_ROWS - 1 - row) * CELL_SIZE
}

/** Well frame around the visible rows + grid, with a dimmed peek strip above. */
function createWellBackdrop(): Graphics {
  const g = new Graphics()
  for (let col = 1; col < BOARD_COLS; col++) {
    g.moveTo(col * CELL_SIZE, PEEK_HEIGHT).lineTo(col * CELL_SIZE, PEEK_HEIGHT + WELL_HEIGHT)
  }
  for (let row = 1; row < VISIBLE_ROWS; row++) {
    g.moveTo(0, PEEK_HEIGHT + row * CELL_SIZE).lineTo(WELL_WIDTH, PEEK_HEIGHT + row * CELL_SIZE)
  }
  g.stroke({ width: 1, color: GRID_LINE, alpha: 0.6 })
  g.rect(0, PEEK_HEIGHT, WELL_WIDTH, WELL_HEIGHT).stroke({ width: 2, color: WELL_BORDER, alpha: 0.9 })
  return g
}

function drawCell(g: Graphics, col: number, row: number, pieceId: PieceId): void {
  if (row >= VISIBLE_ROWS + PEEK_ROWS) return
  const alpha = row >= VISIBLE_ROWS ? PEEK_ALPHA : 1
  g.rect(col * CELL_SIZE + 1, boardRowToScreenY(row) + 1, CELL_SIZE - 2, CELL_SIZE - 2)
    .fill({ color: PIECE_COLORS[pieceId], alpha })
}

/** Redraws the locked stack and the active piece from the core state. */
function redrawPieces(g: Graphics, game: GameState): void {
  g.clear()
  for (let row = 0; row < VISIBLE_ROWS + PEEK_ROWS; row++) {
    for (let col = 0; col < BOARD_COLS; col++) {
      const id = getCell(game.board, col, row)
      if (isPieceId(id)) drawCell(g, col, row, id)
    }
  }
  if (game.active) {
    const { pieceId, rotation, col, row } = game.active
    for (const [c, r] of pieceCells(pieceId, rotation, col, row)) {
      drawCell(g, c, r, pieceId)
    }
  }
}

/** Creates and initializes the Pixi application (async in v8). */
export async function createGameApp(seed?: number): Promise<GameApp> {
  const app = new Application()
  await app.init({
    width: WELL_WIDTH + MARGIN * 2,
    height: PEEK_HEIGHT + WELL_HEIGHT + MARGIN * 2,
    background: BACKGROUND,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  })

  // __PIXI_APP__ is exposed by GameCanvas for the SURVIVING instance only:
  // assigning it here would race StrictMode's double mount and could leave
  // the global pointing at the destroyed twin.

  const game = createGame(seed)

  const scene = new Container()
  scene.position.set(MARGIN, MARGIN)
  scene.addChild(createWellBackdrop())
  const piecesLayer = new Graphics()
  scene.addChild(piecesLayer)
  app.stage.addChild(scene)
  redrawPieces(piecesLayer, game)

  // Fixed-tick loop with an accumulator (core/loop.ts); render will
  // interpolate with alpha once there is a falling piece (phase 3).
  let accumulatorMs = 0
  const gameLoop = (ticker: Ticker): void => {
    const frame = advanceFrame(accumulatorMs, ticker.deltaMS)
    accumulatorMs = frame.accumulatorMs
    for (let i = 0; i < frame.ticks; i++) {
      tickGame(game)
    }
    redrawPieces(piecesLayer, game)
  }
  app.ticker.add(gameLoop)

  const gameApp: GameApp = {
    app,
    game,
    destroy: (): void => {
      app.ticker.remove(gameLoop)
      app.destroy(true, { children: true })
    },
  }

  if (import.meta.env.DEV) {
    // Drives the real core (lockActivePiece → spawnPiece) so e2e verification
    // can build a stack and reach block out without gravity or input.
    gameApp.debug = { lockAndSpawn: () => lockActivePiece(game) }
  }

  return gameApp
}
