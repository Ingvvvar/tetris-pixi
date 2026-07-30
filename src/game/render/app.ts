// Pixi rendering layer + phase-6 orchestrator. Owns the Application, the
// fixed-tick loop, the scene (well + stack + active piece) and the SESSION
// lifecycle: `session: GameState | null` is the single source of truth, the
// UI phase is DERIVED (`null` ⟺ menu, else session.status) and never stored.
// React never touches any of this directly — events/actions cross bridge.ts.

import { Application, BlurFilter, Container, Graphics, Rectangle, type Ticker } from 'pixi.js'
import { getCell, pieceCells } from '../core/board'
import { isPieceId, type PieceId } from '../core/pieces'
import {
  BOARD_COLS,
  CELL_SIZE,
  GRAVITY_UNITS_PER_ROW,
  PEEK_ROWS,
  PIECE_COLORS,
  STATS_EMIT_MIN_INTERVAL_MS,
  TICK_MS,
  VISIBLE_ROWS,
} from '../core/constants'
import { boardRowToScreenY, PEEK_HEIGHT, WELL_HEIGHT, WELL_WIDTH } from './geometry'
import { createEffects } from './effects'
import { createCrtFilter } from './crt'
import { guardFrame } from './frameGuard'
import { fallOffsetRows } from './interp'
import { gravityUnitsPerTick } from '../core/gravity'
import { remainingTicks, type GameMode } from '../core/modes'
import { submitRun, type RunResult } from '../records'
import { isMobileDevice, loadCrtEnabled, prefersReducedMotion, resolveCrt } from '../settings'
import {
  createGame,
  dropRow,
  lockActivePiece,
  pauseGame,
  resumeGame,
  tickGame,
  type Command,
  type GameState,
  type TickEvent,
} from '../core/gameState'
import {
  filterCommandsOnPause,
  isCommandAllowed,
  transitionPhase,
  type GamePhase,
  type PhaseAction,
} from '../core/machine'
import { advanceFrame } from '../core/loop'
import { commandBridge, gameBridge, type GameEnded, type UiAction } from '../bridge'
import { createGameAudio } from '../audio/sfx'
import type { AudioCounters } from '../audio/engine'
import { createInput, type SystemAction } from '../input'
import { buildSnapshot, diffSnapshots, type UiSnapshot } from '../uiSync'
import { computeLayout } from './layout'

/** Logical padding inside the scene so the 2px well stroke is never clipped. */
const CONTENT_PAD = 4
/** Logical content size fed to the letterbox fit (CP4). */
const CONTENT_W = WELL_WIDTH + CONTENT_PAD * 2
const CONTENT_H = PEEK_HEIGHT + WELL_HEIGHT + CONTENT_PAD * 2

const BACKGROUND = 0x0a0a12
const WELL_BORDER = 0x66e6ff
const GRID_LINE = 0x2a3550
/** Cells in the buffer strip are dimmed to read as "outside the visible zone". */
const PEEK_ALPHA = 0.45
/** Ghost piece: a translucent outline at the hard-drop landing position. */
const GHOST_ALPHA = 0.4
/** Ghost fill on the additive glow layer — a whisper of the piece color. */
const GHOST_GLOW_ALPHA = 0.1
/**
 * Cell bloom on the additive glowLayer (phase 7 CP4): a full-cell fill in the
 * piece color under the crisp inset cell, so the seam glows and adjacent
 * same-color cells brighten where their glows meet. Additive keeps it colored
 * (0.55 + 0.55 of one hue never washes to white).
 */
const CELL_GLOW_ALPHA = 0.55
/** Baked well-glow (blurred backdrop copy) — strength and copy alpha. */
const WELL_GLOW_BLUR = 6
const WELL_GLOW_ALPHA = 0.6
/**
 * Padding around the glow cache's bounds so the BlurFilter's OUTWARD halo is
 * captured, not clipped: Pixi v8 sizes a cacheAsTexture to getLocalBounds,
 * which ignores filter padding (BlurFilter padding ≈ strength×2). Margin over
 * that keeps the soft bloom intact past the frame.
 */
const WELL_GLOW_PAD = 16

/** Tick events that force the throttled stats channel to flush immediately. */
const STATS_IMPACT_EVENTS: ReadonlySet<TickEvent['type']> = new Set([
  'pieceLocked',
  'linesCleared',
  'levelChanged',
])

/**
 * New-session seed (SPEC §8: restart with a new seed). Math.random is legal
 * OUTSIDE core — the ESLint determinism fence covers src/game/core only.
 */
function freshSeed(): number {
  return Math.floor(Math.random() * 2 ** 31)
}

/**
 * Module-global VALID-dispatch counter (dev diagnostics): a StrictMode ghost
 * instance whose bridge subscription leaked past destroy() would ALSO act on
 * a uiAction, so one emit must bump this by exactly 1.
 */
let globalDispatchCount = 0

/** Dev-only helpers exposed for e2e verification; absent in prod builds. */
export interface GameDebug {
  /** Locks the active piece where it stands and spawns the next one. */
  lockAndSpawn(): TickEvent[]
  /** Queues a command through the SAME gated sink real input uses. */
  enqueue(command: Command): void
  /** Emits a UiAction on the command bridge (what the React UI will send). */
  uiAction(action: UiAction): void
  /** Module-global valid-dispatch count — the StrictMode ghost detector. */
  readonly dispatchCount: number
  /** Current letterbox scale (CP4): getCellPx() === CELL_SIZE * scale. */
  readonly scale: number
  /** Audio-graph leak instrumentation (phase 7 CP2 gate). */
  readonly audioCounters: AudioCounters
  /** Last played SFX names (newest last) — priority/limiter verification. */
  readonly audioLog: readonly string[]
  /** Live shard-particle count (phase 7 CP3: FPS-storm instrumentation). */
  readonly activeParticles: number
}

/** Dev handle: live state of the CURRENT session (null in menu) + debug. */
export interface DevHook {
  readonly state: GameState | null
  debug: GameDebug
}

export interface GameApp {
  app: Application
  devHook?: DevHook
  destroy(): void
}

/** Draws the frame + grid onto `g`; shared by the crisp copy and the glow copy. */
function drawWellLines(g: Graphics, borderWidth: number, borderAlpha: number): void {
  for (let col = 1; col < BOARD_COLS; col++) {
    g.moveTo(col * CELL_SIZE, PEEK_HEIGHT).lineTo(col * CELL_SIZE, PEEK_HEIGHT + WELL_HEIGHT)
  }
  for (let row = 1; row < VISIBLE_ROWS; row++) {
    g.moveTo(0, PEEK_HEIGHT + row * CELL_SIZE).lineTo(WELL_WIDTH, PEEK_HEIGHT + row * CELL_SIZE)
  }
  g.stroke({ width: 1, color: GRID_LINE, alpha: 0.6 })
  g.rect(0, PEEK_HEIGHT, WELL_WIDTH, WELL_HEIGHT).stroke({ width: borderWidth, color: WELL_BORDER, alpha: borderAlpha })
}

/**
 * Static well: a BAKED neon glow under a CRISP frame + grid (phase 7 CP4).
 *
 * - The blurred glow copy is cached to a single texture (cacheAsTexture) so the
 *   BlurFilter runs ONCE and never per frame. It lives in its OWN container
 *   with an explicit padded `boundsArea` — Pixi v8 sizes the cache to
 *   getLocalBounds, which ignores filter padding, so without the pad the
 *   outward halo would be clipped flush at the texture edge (review finding).
 * - The crisp frame + grid stays a LIVE vector Graphics, NOT cached: the
 *   letterbox magnifies the scene (scale > 1 on desktop), and a fixed-
 *   resolution baked texture would upscale-soften, whereas vectors re-rasterize
 *   sharply at any scale (review finding).
 */
function createWellBackdrop(): Container {
  const container = new Container()

  const glowCache = new Container()
  const glow = new Graphics()
  drawWellLines(glow, 3, WELL_GLOW_ALPHA)
  glow.filters = [new BlurFilter({ strength: WELL_GLOW_BLUR, quality: 3 })]
  glowCache.addChild(glow)
  glowCache.boundsArea = new Rectangle(
    -WELL_GLOW_PAD,
    PEEK_HEIGHT - WELL_GLOW_PAD,
    WELL_WIDTH + WELL_GLOW_PAD * 2,
    WELL_HEIGHT + WELL_GLOW_PAD * 2,
  )
  glowCache.cacheAsTexture(true) // bake the blur once; static forever after

  const crisp = new Graphics()
  drawWellLines(crisp, 2, 0.9)

  container.addChild(glowCache, crisp)
  return container
}

/**
 * A single cell on BOTH layers: the crisp inset tile on `pieces` (normal
 * blend) and a full-cell bloom on `glow` (additive). Two draw calls total for
 * the whole board — the blend modes must not interleave inside one container
 * or the batch breaks (reviewed plan).
 */
function drawCell(
  pieces: Graphics,
  glow: Graphics,
  col: number,
  row: number,
  pieceId: PieceId,
  yOffsetPx = 0,
  alphaMul = 1,
): void {
  if (row >= VISIBLE_ROWS + PEEK_ROWS) return
  const alpha = (row >= VISIBLE_ROWS ? PEEK_ALPHA : 1) * alphaMul
  const x = col * CELL_SIZE
  const y = boardRowToScreenY(row) + yOffsetPx
  const color = PIECE_COLORS[pieceId]
  glow.rect(x, y, CELL_SIZE, CELL_SIZE).fill({ color, alpha: CELL_GLOW_ALPHA * alpha })
  pieces.rect(x + 1, y + 1, CELL_SIZE - 2, CELL_SIZE - 2).fill({ color, alpha })
}

function drawGhostCell(
  pieces: Graphics,
  glow: Graphics,
  col: number,
  row: number,
  pieceId: PieceId,
): void {
  if (row >= VISIBLE_ROWS + PEEK_ROWS) return
  const x = col * CELL_SIZE
  const y = boardRowToScreenY(row)
  const color = PIECE_COLORS[pieceId]
  glow.rect(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4).fill({ color, alpha: GHOST_GLOW_ALPHA })
  pieces.rect(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4).stroke({ width: 1.5, color, alpha: GHOST_ALPHA })
}

/**
 * Redraws the locked stack, the ghost and the active piece from the core
 * state onto the additive `glow` layer and the crisp `pieces` layer.
 * `rowYOffsetPx` (phase 7 CP3) shifts STACK rows on BOTH layers together —
 * during the collapse animation surviving rows slide down from their
 * pre-clear position; the active piece and ghost stay unshifted (deliberate,
 * reviewed plan: they live in post-clear coordinates already).
 */
/**
 * Active-piece render modifiers (phase 8 CP2, visual-only): `yOffsetPx` is the
 * smooth-fall interpolation (interp.ts) applied to the active piece ONLY —
 * the ghost and hit-testing stay on the discrete logical row. `alpha` is the
 * spawn/rotate micro-animation. `draw:false` is the hard-drop hit-pause, which
 * briefly hides the active piece AND its ghost (the impact hold) — core keeps
 * ticking regardless.
 */
interface ActivePieceRender {
  yOffsetPx: number
  alpha: number
  draw: boolean
}

function redrawPieces(
  glow: Graphics,
  pieces: Graphics,
  game: GameState,
  rowYOffsetPx: ((row: number) => number) | undefined,
  active: ActivePieceRender,
): void {
  glow.clear()
  pieces.clear()
  for (let row = 0; row < VISIBLE_ROWS + PEEK_ROWS; row++) {
    const yOffset = rowYOffsetPx === undefined ? 0 : rowYOffsetPx(row)
    for (let col = 0; col < BOARD_COLS; col++) {
      const id = getCell(game.board, col, row)
      if (isPieceId(id)) drawCell(pieces, glow, col, row, id, yOffset)
    }
  }
  if (game.active && active.draw) {
    const { pieceId, rotation, col, row } = game.active
    // Ghost (SPEC §4): purely derived, drawn under the piece, only when apart —
    // at the DISCRETE landing row, never the interpolated offset.
    const ghostRow = dropRow(game)
    if (ghostRow !== row) {
      for (const [c, r] of pieceCells(pieceId, rotation, col, ghostRow)) {
        drawGhostCell(pieces, glow, c, r, pieceId)
      }
    }
    for (const [c, r] of pieceCells(pieceId, rotation, col, row)) {
      drawCell(pieces, glow, c, r, pieceId, active.yOffsetPx, active.alpha)
    }
  }
}

/**
 * Creates and initializes the Pixi application (async in v8), appending its
 * canvas into `container` and letterboxing the scene to the container's size
 * (ResizeObserver). The container's size comes from the CSS layout, never
 * from the canvas (the canvas is position:absolute), so the observer cannot
 * feed itself.
 */
export async function createGameApp(
  container: HTMLElement,
  devSeed?: number,
): Promise<GameApp> {
  const app = new Application()
  await app.init({
    width: Math.max(1, container.clientWidth),
    height: Math.max(1, container.clientHeight),
    background: BACKGROUND,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  })
  container.appendChild(app.canvas)

  // __PIXI_APP__/__GAME__ are exposed by GameCanvas for the SURVIVING instance
  // only: assigning them here would race StrictMode's double mount.

  const scene = new Container()
  const wellRoot = new Container()
  wellRoot.position.set(CONTENT_PAD, CONTENT_PAD)
  wellRoot.addChild(createWellBackdrop())
  // Cell rendering is two batched layers (phase 7 CP4): an additive glowLayer
  // UNDER a normal piecesLayer — two draw calls for the whole board. Blend
  // modes must not interleave inside one container (breaks the batch); the
  // collapse rowYOffset is applied to both together in redrawPieces.
  const glowLayer = new Graphics()
  glowLayer.blendMode = 'add'
  wellRoot.addChild(glowLayer)
  const piecesLayer = new Graphics()
  wellRoot.addChild(piecesLayer)
  // Effects (phase 7 CP3): pooled shards + additive flashes above the
  // pieces, masked to the well rectangle. A pure event subscriber.
  // Reduced motion (phase 8 CP2, a11y / weak devices) gates the whole feel
  // layer: the screen shake (in effects) and the spawn/rotate/hit-pause
  // micro-animations below. The smooth-fall interpolation stays — it makes the
  // fall LESS jarring, not more. Read once (the OS setting rarely flips mid-play).
  const reduceMotion = prefersReducedMotion()
  const effects = createEffects(app.renderer, reduceMotion)
  wellRoot.addChild(effects.root)
  scene.addChild(wellRoot)
  app.stage.addChild(scene)

  // CRT post-process (phase 8 CP1): the aberration/bloom shader on the whole
  // stage (canvas only — the HUD is DOM). Applied per the resolved config; the
  // DOM scanlines/vignette live in React. Re-applied on the toggleCrt action.
  const crt = createCrtFilter()
  /**
   * Set when the frame guard had to strip the post-process after a render error
   * (phase 10). It is a verdict on THIS GPU context, not on the player's
   * preference — so it is not persisted, but for the rest of the session the
   * setting is overridden here (a re-applied filter would only earn the second,
   * fatal throw) and the UI is told to stop offering the toggle.
   */
  let crtFailed = false
  const applyCrt = (): void => {
    const cfg = resolveCrt({
      enabled: !crtFailed && loadCrtEnabled(),
      mobile: isMobileDevice(),
      reducedMotion: prefersReducedMotion(),
    })
    app.stage.filters = cfg.chromatic ? [crt.filter] : []
    crt.setBloom(cfg.bloom)
  }
  applyCrt()

  // --- Letterbox (CP4): renderer fills the container, the SCENE scales. ---
  let scale = 0 // getCellPx() = CELL_SIZE * scale; 0 until the first layout
  let appliedW = 0
  let appliedH = 0

  const applyLayout = (): void => {
    // clientWidth/Height are integers (no subpixel oscillation) and come from
    // the CSS grid track, not from the canvas.
    const w = container.clientWidth
    const h = container.clientHeight
    if (w === appliedW && h === appliedH) return // anti-feedback early exit
    if (w <= 0 || h <= 0) return // display:none / transient relayout zero
    appliedW = w
    appliedH = h
    app.renderer.resize(w, h)
    const layout = computeLayout(w, h, CONTENT_W, CONTENT_H)
    scale = layout.scale
    scene.scale.set(layout.scale)
    scene.position.set(layout.offsetX, layout.offsetY)
  }
  applyLayout()
  const resizeObserver = new ResizeObserver(applyLayout)
  resizeObserver.observe(container)

  // --- Session lifecycle (phase 6): boot lands in the menu. ---
  let session: GameState | null = null
  let accumulatorMs = 0
  const pendingCommands: Command[] = []

  // Audio (phase 7): a pure subscriber — reads events, never touches the
  // state. No AudioContext exists until unlock() fires from a user gesture
  // (StrictMode twin stays inert); destroy() below closes it.
  const audio = createGameAudio()

  // Menu ambient (phase 8 CP3): a soft pad RE-TRIGGERED on a timer while in the
  // menu — but only after the first gesture flips audioUnlocked, so the attract
  // background animates silently until then and the audio graph stays at 0/0/0
  // before any user input (the unlock invariant). Primed to AMBIENT_PERIOD_MS so
  // the first eligible frame fires immediately (e.g. right on quit-to-menu).
  const AMBIENT_PERIOD_MS = 4800
  let audioUnlocked = false
  let ambientAccMs = AMBIENT_PERIOD_MS
  const unlockAudio = (): void => {
    audio.unlock()
    audioUnlocked = true
  }

  /** Derived UI phase — never stored (single source of truth: the session). */
  const phase = (): GamePhase => (session === null ? 'menu' : session.status)

  // --- game → React sync: per-frame diff, stats channel throttled. ---
  let lastSent: UiSnapshot | null = null
  let lastStatsEmitAt = Number.NEGATIVE_INFINITY

  const syncToReact = (opts: { full?: boolean; forceStats?: boolean } = {}): void => {
    const next = buildSnapshot(session)
    const diff = diffSnapshots(opts.full === true ? null : lastSent, next)
    if (diff.phaseChanged !== undefined) gameBridge.emit('phaseChanged', diff.phaseChanged)
    if (diff.queueChanged !== undefined) gameBridge.emit('queueChanged', diff.queueChanged)
    if (diff.holdChanged !== undefined) gameBridge.emit('holdChanged', diff.holdChanged)
    let statsWithheld = false
    if (diff.statsChanged !== undefined) {
      const force = opts.full === true || opts.forceStats === true || diff.phaseChanged !== undefined
      const now = performance.now()
      if (force || now - lastStatsEmitAt >= STATS_EMIT_MIN_INTERVAL_MS) {
        gameBridge.emit('statsChanged', diff.statsChanged)
        lastStatsEmitAt = now
      } else {
        statsWithheld = true // keep the old stats in lastSent: the diff stays pending
      }
    }
    lastSent =
      statsWithheld && lastSent !== null
        ? { ...next, score: lastSent.score, lines: lastSent.lines, level: lastSent.level }
        : next
  }

  // Selected mode (phase 9): set from the menu via the setMode command; start
  // AND restart use it, so re-starting a Sprint stays Sprint. Persists across a
  // quit-to-menu so the menu shows the last choice.
  let selectedMode: GameMode = 'marathon'
  // Timer throttle: the last emitted tenth-of-a-second (in display ticks). -1
  // forces the first frame of a session to emit its initial time.
  let lastTimeTenth = -1

  /** Shared by start and restart: reset input FIRST, then flush, then create. */
  const startSession = (): void => {
    input.reset()
    pendingCommands.length = 0 // stale commands must not reach the new game's first tick
    accumulatorMs = 0
    effects.reset() // a shake/collapse mid-flight must not bleed into the new game
    lastTimeTenth = -1 // re-emit the timer from the new session's first frame
    session = createGame(devSeed ?? freshSeed(), selectedMode)
  }

  /**
   * Mode timer (phase 9): emit the display value (Sprint = elapsed ticks, Ultra
   * = remaining) ONLY when the shown tenth changes — ≤10 Hz, never per-frame
   * (CLAUDE.md rule 4). Frozen automatically while paused (tickCount stops, so
   * the tenth stops changing). Marathon has no timer.
   */
  const emitTimeIfChanged = (): void => {
    if (session === null || session.mode === 'marathon') return
    const displayTicks =
      session.mode === 'sprint' ? session.tickCount : remainingTicks('ultra', session.tickCount)
    const tenth = Math.floor(displayTicks / 6) // 6 ticks = 0.1 s
    if (tenth !== lastTimeTenth) {
      lastTimeTenth = tenth
      gameBridge.emit('timeChanged', displayTicks)
    }
  }

  const dispatch = (action: PhaseAction): void => {
    if (action === 'gameOver') {
      // The table row is valid (SPEC §10 graph + BFS reachability), but no
      // runtime path may dispatch it: core flips the status inside tickGame
      // and the derived phase follows. Dispatching it here would bump the
      // ghost-detector count while changing nothing — fail loudly instead.
      throw new Error("dispatch('gameOver'): core performs this transition itself")
    }
    if (transitionPhase(phase(), action) === null) return // invalid here: ignore
    globalDispatchCount++
    switch (action) {
      case 'start':
      case 'restart':
        startSession()
        audio.onAction('start')
        break
      case 'pause': {
        if (session) {
          // One-shots latched before the pause must not survive it (the push
          // gate cannot cover them: they passed while still playing).
          const kept = filterCommandsOnPause(pendingCommands)
          pendingCommands.length = 0
          pendingCommands.push(...kept)
          // Abort a live touch gesture: with the game frozen its moves are
          // gated away while drag.col keeps advancing, so finishing the drag
          // after resume would replay the desync as a phantom jump (1:1
          // finger contract). Blur autopause already gets this via the
          // adapters' own hygiene; manual pause paths need it explicitly.
          input.abortGesture()
          pauseGame(session)
          // Dispatch channel (phase 7): statusChanged never flows through
          // tickGame, so the pause blip must be fed here. Plays on the blur
          // autopause too — the context suspends in background anyway.
          audio.onAction('pause')
        }
        break
      }
      case 'resume':
        if (session) {
          resumeGame(session)
          audio.onAction('resume')
        }
        break
      case 'quitToMenu':
        session = null
        input.reset()
        pendingCommands.length = 0
        effects.reset() // the menu well is empty: no orphaned shards/shake
        audio.onAction('quitToMenu') // menu jingle: reachable only post-unlock
        break
      // 'gameOver' is excluded by the throw above (type-narrowed away).
    }
    syncToReact({ full: true }) // dispatch always emits a FULL snapshot (HMR recovery)
  }

  const toggleMute = (): void => {
    gameBridge.emit('muteChanged', audio.toggleMuted())
  }

  /**
   * Esc/P toggle pause; Enter restarts from gameover / starts from menu;
   * M toggles mute. Exhaustive switch (never-check): a future SystemAction
   * that misses a branch must fail tsc, not fall into a restart (the review
   * caught exactly that trap in the old if/else). Every system key is a user
   * gesture — the unlock() here also revives an iOS context suspended by a
   * background autopause.
   */
  const onSystemKey = (action: SystemAction): void => {
    unlockAudio()
    switch (action) {
      case 'pause':
        dispatch(phase() === 'paused' ? 'resume' : 'pause')
        break
      case 'restart':
        dispatch(phase() === 'menu' ? 'start' : 'restart')
        break
      case 'mute':
        toggleMute()
        break
      default: {
        const exhaustive: never = action
        throw new Error(`onSystemKey: unhandled action ${String(exhaustive)}`)
      }
    }
  }

  /** The single gated sink: adapters AND the React hold proxy go through it. */
  const push = (command: Command): void => {
    if (isCommandAllowed(phase(), command)) pendingCommands.push(command)
  }

  // getCellPx tracks the letterbox scale: touch thresholds are fractions of a
  // cell in CSS px (autoDensity keeps CSS px == logical px). NO rounding here
  // — the fractional-scale boundary tests pin the physical distances.
  const input = createInput(app.canvas, push, () => CELL_SIZE * scale, onSystemKey)

  const offUiAction = commandBridge.on('uiAction', (action) => {
    unlockAudio() // every uiAction originates from a user gesture (click/tap)
    if (action === 'hold') push('hold')
    else if (action === 'toggleMute') toggleMute()
    else if (action === 'toggleCrt') applyCrt() // React persisted it; re-read + re-apply
    else dispatch(action)
  })

  // Menu mode selection (phase 9): remembered here so start/restart both use it.
  const offSetMode = commandBridge.on('setMode', (mode) => {
    selectedMode = mode
  })

  // Autopause (SPEC §10): its own listeners, deliberately separate from the
  // phase-5 input hygiene in keyboard.ts/touch.ts (they clear INPUT state,
  // this changes the PHASE; ordering is irrelevant by design — soft-drop
  // state commands pass the gate in any phase, one-shots are dropped).
  // No auto-resume on focus: resuming is always an explicit player action.
  const onWindowBlur = (): void => dispatch('pause')
  const onVisibilityChange = (): void => {
    if (document.hidden) dispatch('pause')
  }
  window.addEventListener('blur', onWindowBlur)
  document.addEventListener('visibilitychange', onVisibilityChange)

  // --- Active-piece game feel (phase 8 CP2, render-only) ---
  // Spawn fades the piece in; a rotation gives a quick alpha "pop"; a hard drop
  // holds the active piece hidden for a capped few ms (the impact hit-pause).
  // ALL gated off under reduced motion. Core is never touched by any of this.
  const SPAWN_ANIM_MS = 90
  const ROTATE_ANIM_MS = 70
  const ROTATE_ANIM_FROM = 0.5
  const HIT_PAUSE_MS = 35
  let animFrom = 1
  let animElapsed = 1 // start settled (alpha 1)
  let animDur = 1
  let hitPauseMs = 0
  const startActiveAnim = (from: number, durMs: number): void => {
    if (reduceMotion) return
    animFrom = from
    animElapsed = 0
    animDur = durMs
  }

  /**
   * Menu-ambient timer (phase 8 CP3): fire one pad when in the menu, unlocked
   * and unmuted, then re-arm. Off the menu it stays primed so it fires the
   * instant we return (quit / game over → menu). Each pad is a self-terminating
   * one-shot, so nothing accumulates in the audio graph (leak gate stays valid).
   */
  const updateAmbient = (deltaMs: number): void => {
    if (phase() !== 'menu' || !audioUnlocked || audio.isMuted()) {
      ambientAccMs = AMBIENT_PERIOD_MS // primed to fire on re-entry
      return
    }
    ambientAccMs += deltaMs
    if (ambientAccMs >= AMBIENT_PERIOD_MS) {
      audio.playAmbient()
      ambientAccMs = 0
    }
  }

  /**
   * Game end (phase 9 CP4): build the run result from the FINAL state, submit it
   * to the record store (Sprint DNF is filtered out inside submitRun) and push
   * the whole payload to the Game Over screen. Then the audio: a fresh record
   * gets the fanfare; a mode success without a record gets a finish cue; a
   * top-out already played its sad jingle via onTickEvents. Fires once per end.
   */
  const handleGameOver = (game: GameState, reason: GameEnded['reason']): void => {
    const result: RunResult = {
      score: game.score,
      lines: game.lines,
      level: game.level,
      timeTicks: game.tickCount,
      completed: reason === 'complete' || reason === 'timeUp',
    }
    const record = submitRun(game.mode, result)
    gameBridge.emit('gameEnded', {
      mode: game.mode,
      reason,
      result,
      extra: {
        piecesPlaced: game.piecesPlaced,
        tetrisCount: game.tetrisCount,
        tspinCount: game.tspinCount,
        maxCombo: game.maxCombo,
      },
      record,
    })
    if (record.isNew) audio.playRecord()
    else if (result.completed) audio.playFinish()
  }

  /** Per-frame active-piece render modifiers: interp offset, anim alpha, hit-pause. */
  const computeActiveRender = (game: GameState): ActivePieceRender => {
    if (!game.active) return { yOffsetPx: 0, alpha: 1, draw: true }
    const grounded = dropRow(game) === game.active.row
    const offsetRows = fallOffsetRows({
      gravityAcc: game.gravityAcc,
      gravityUnitsPerRow: GRAVITY_UNITS_PER_ROW,
      gravityRatePerTick: gravityUnitsPerTick(game.level),
      accumulatorMs,
      tickMs: TICK_MS,
      grounded,
    })
    const t = Math.min(animElapsed / animDur, 1)
    const ease = 1 - (1 - t) * (1 - t) // ease-out quad
    const alpha = animElapsed >= animDur ? 1 : animFrom + (1 - animFrom) * ease
    return { yOffsetPx: offsetRows * CELL_SIZE, alpha, draw: hitPauseMs <= 0 }
  }

  // Fixed-tick loop with an accumulator (core/loop.ts). Runs ONLY while
  // playing: while paused the buffer must NOT drain (its soft-drop commands
  // wait for resume), DAS must not charge, and the accumulator must not bank
  // time. A 0-tick frame (common on 120 Hz displays) must not drop buffered
  // input — the buffer drains into the FIRST tick of a frame that ticks.
  const gameLoop = (ticker: Ticker): void => {
    let impact = false
    if (session !== null && session.status === 'playing') {
      const frame = advanceFrame(accumulatorMs, ticker.deltaMS)
      accumulatorMs = frame.accumulatorMs
      for (let i = 0; i < frame.ticks; i++) {
        const buffered = i === 0 ? pendingCommands.splice(0, pendingCommands.length) : []
        const events = tickGame(session, [...buffered, ...input.tickDas()])
        audio.onTickEvents(events) // phase 7: audio is a pure event subscriber
        effects.onTickEvents(events) // phase 7 CP3: so are the effects
        for (const event of events) {
          if (STATS_IMPACT_EVENTS.has(event.type)) impact = true
          // Phase 7b: the transient T-spin banner rides its own bridge event
          // (combo rides the throttled stats channel, force-flushed on lock).
          if (event.type === 'tSpin') {
            gameBridge.emit('tSpin', { variant: event.variant, lines: event.lines })
          }
          // Phase 8 CP2 game feel (render-only triggers):
          else if (event.type === 'pieceSpawned') startActiveAnim(0, SPAWN_ANIM_MS)
          else if (event.type === 'pieceRotated') startActiveAnim(ROTATE_ANIM_FROM, ROTATE_ANIM_MS)
          else if (event.type === 'hardDropped' && !reduceMotion) hitPauseMs = HIT_PAUSE_MS
          // Phase 9 CP4: record the run + push the Game Over payload.
          else if (event.type === 'gameOver') handleGameOver(session, event.reason)
        }
      }
    }
    // Effects advance on FRAME time (render-side animation, not game time),
    // but freeze while paused — the pause overlay must show a still well.
    // After game over they keep settling (shards fall out); in the menu the
    // dispatch path has already reset them, so updating is a no-op.
    // Effects + feel animations advance on FRAME time, frozen while paused (the
    // pause overlay shows a still well). The hit-pause counter is render-only:
    // the tick loop and pendingCommands drain above ran unconditionally, so no
    // input is ever lost on a paused-independent visual hold (phase 8 CP2).
    if (session === null || session.status !== 'paused') {
      effects.update(ticker.deltaMS)
      animElapsed += ticker.deltaMS
      if (hitPauseMs > 0) hitPauseMs = Math.max(0, hitPauseMs - ticker.deltaMS)
    }
    // Menu ambience runs on frame time, independent of the session (menu only).
    updateAmbient(ticker.deltaMS)
    // Mode timer (phase 9): self-throttled to the displayed tenth (≤10 Hz).
    emitTimeIfChanged()
    // Screen shake: strictly base+offset, never `+=` — the well must sit at
    // EXACTLY (CONTENT_PAD, CONTENT_PAD) once the shake has decayed.
    wellRoot.position.set(CONTENT_PAD + effects.shakeX, CONTENT_PAD + effects.shakeY)
    // Every frame, not only ticking ones: debug.lockAndSpawn (dev) mutates
    // the session outside the tick path, and the diff is cheap.
    syncToReact({ forceStats: impact })
    if (session !== null) {
      redrawPieces(glowLayer, piecesLayer, session, effects.rowYOffsetPx, computeActiveRender(session))
    } else {
      // The menu well is empty, not the last game's frame.
      glowLayer.clear()
      piecesLayer.clear()
    }
  }
  // --- Frame guard (phase 10, showcase-pass finding) ---
  // A single uncaught throw from ANY ticker listener cancels Pixi's rAF chain
  // for good (Ticker._tick re-requests the frame only AFTER update() returns),
  // leaving a live DOM HUD over a game frozen at tickCount 0. The crash seen in
  // the wild came out of the FILTER pipeline inside Pixi's OWN render listener,
  // so wrapping gameLoop alone would not have caught it: take that listener
  // over and drive the render from inside the guarded frame, so the try/catch
  // covers the whole frame — logic and render alike.
  app.ticker.remove(app.render, app)
  if (import.meta.env.DEV && app.ticker.count !== 0) {
    // Pixi changed how it registers its render listener: part of the frame is
    // running unguarded (and, worse, drawing twice). Fail loudly in dev.
    console.warn('frame guard: unguarded ticker listeners remain', app.ticker.count)
  }
  const guardedFrame = guardFrame(
    (ticker: Ticker) => {
      gameLoop(ticker)
      app.render()
    },
    {
      // The post-process is the fragile part of the frame; drop it and play on.
      // Silent degradation would be a defect of its own — the menu toggle must
      // not keep claiming "On" over effects that are gone, so the UI is told.
      onDegrade: () => {
        crtFailed = true
        applyCrt()
        gameBridge.emit('crtUnavailable', true)
      },
      // Unrecoverable: the guard has stopped calling the frame, so say so
      // instead of leaving the player with a silently frozen well.
      onFatal: (error: unknown) => {
        gameBridge.emit('rendererFailed', error instanceof Error ? error.message : String(error))
      },
    },
  )
  app.ticker.add(guardedFrame)

  const gameApp: GameApp = {
    app,
    destroy: (): void => {
      // Everything registered above is torn down here: a StrictMode ghost
      // instance with a live commandBridge subscription would act on every
      // uiAction forever (ghost sessions, conflicting bridge events).
      app.ticker.remove(guardedFrame)
      resizeObserver.disconnect()
      offUiAction()
      offSetMode()
      window.removeEventListener('blur', onWindowBlur)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      input.destroy()
      audio.destroy() // closes the AudioContext (if unlock ever created one)
      app.stage.filters = [] // drop the CRT filter before destroying it
      crt.destroy()
      effects.destroy() // detaches its containers and frees the shard texture
      app.destroy(true, { children: true })
    },
  }

  if (import.meta.env.DEV) {
    gameApp.devHook = {
      get state() {
        return session
      },
      debug: {
        lockAndSpawn: () => {
          if (!session) throw new Error('lockAndSpawn: no session (menu) — start a game first')
          return lockActivePiece(session)
        },
        enqueue: (command) => {
          push(command)
        },
        uiAction: (action) => {
          commandBridge.emit('uiAction', action)
        },
        get dispatchCount() {
          return globalDispatchCount
        },
        get scale() {
          return scale
        },
        get audioCounters() {
          return audio.counters
        },
        get audioLog() {
          return audio.playedLog
        },
        get activeParticles() {
          return effects.activeParticles
        },
      },
    }
  }

  syncToReact({ full: true }) // initial full sync (App subscribed during init's await)
  // AFTER the React subscription window (init's await): the reload-with-
  // muted=1 case must reach the HUD button, not vanish pre-subscription.
  gameBridge.emit('muteChanged', audio.isMuted())
  return gameApp
}
