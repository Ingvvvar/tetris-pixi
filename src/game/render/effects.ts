// Pixi effects layer (phase 7 CP3): pooled shard sprites, additive flash
// overlays, screen-shake and row-collapse state. A pure event SUBSCRIBER —
// it reads tick events (via the unit-tested effectPlan mapping) and never
// touches core state. Sits inside wellRoot above piecesLayer and is MASKED
// to the well rectangle: on the letterbox-fitted axis the canvas edge runs
// only 4 logical px outside the neon frame, so falling shards from bottom
// clears would otherwise vanish at an invisible wall — clipping AT the
// frame reads as intentional. All timings/alphas here are effect-local
// tuning values, not gameplay constants (CLAUDE.md constants rule covers
// gameplay only; see the phase-7 plan).

import { Container, Graphics, Sprite, type Renderer, type Texture } from 'pixi.js'
import { CELL_SIZE } from '../core/constants'
import type { TickEvent } from '../core/gameState'
import { boardRowToScreenY, PEEK_HEIGHT, WELL_HEIGHT, WELL_WIDTH } from './geometry'
import { effectsForTickEvents, type EffectDirective } from './effectPlan'
import { createCollapseTracker } from './collapse'
import { createShake } from './shake'
import { createParticleSim } from './particles'

/**
 * Shard sprite pool: a Tetris is 40 cells × 6 shards = 240; two overlapping
 * clears under hard-drop spam ≈ 480 within the 450 ms shard life, plus
 * headroom (reviewed plan: 256 would be eaten by ONE Tetris and the
 * "reinforced" effect would silently degrade).
 */
export const PARTICLE_POOL = 768

/** Radius of the generated round shard texture (sprite scale = size / this). */
const SHARD_TEXTURE_RADIUS = 4
const SHARD_SPEED_PX_S = 170
const TETRIS_SPEED_FACTOR = 1.4
/** Hard-drop shake amplitude (px) — deliberately weak; tuned on device. */
const SHAKE_LIGHT_PX = 1.2

// Overlay envelopes: duration ms / peak alpha; all fade as (1−p)².
const LOCK_FLASH_MS = 100
const LOCK_FLASH_ALPHA = 0.55
const ROW_FLASH_MS = 80
const ROW_FLASH_ALPHA = 0.85
const TRAIL_MS = 160
const TRAIL_ALPHA = 0.5
const PULSE_MS = 400
const PULSE_ALPHA = 0.6
/** Frame-pulse stroke: same neon cyan as the well border (final palette: CP4). */
const PULSE_COLOR = 0x66e6ff
const FLASH_COLOR = 0xffffff
/** T-spin flash (phase 7b CP3): a warm gold wash over the whole well. */
const TSPIN_FLASH_MS = 260
const TSPIN_FLASH_COLOR = 0xffe066
const TSPIN_FLASH_ALPHA_FULL = 0.5
const TSPIN_FLASH_ALPHA_MINI = 0.3

type OverlayDirective = Extract<
  EffectDirective,
  { kind: 'lockFlash' | 'dropTrail' | 'rowFlash' | 'framePulse' | 'tSpinFlash' }
>

const OVERLAY_MS: Record<OverlayDirective['kind'], number> = {
  lockFlash: LOCK_FLASH_MS,
  dropTrail: TRAIL_MS,
  rowFlash: ROW_FLASH_MS,
  framePulse: PULSE_MS,
  tSpinFlash: TSPIN_FLASH_MS,
}

interface ActiveOverlay {
  directive: OverlayDirective
  elapsedMs: number
}

export interface EffectsLayer {
  /** Add to wellRoot ABOVE piecesLayer; owns its own mask child. */
  readonly root: Container
  /** Feed every tick's event batch (same contract as audio.onTickEvents). */
  onTickEvents(events: readonly TickEvent[]): void
  /** Advance animations by one FRAME's wall-clock delta (not tick time). */
  update(deltaMs: number): void
  /** Shake offset to apply as wellRoot base+offset; EXACTLY 0 when idle. */
  readonly shakeX: number
  readonly shakeY: number
  /** Screen-Y shift (px, ≤ 0 while collapsing) for stack row `row`. */
  rowYOffsetPx(row: number): number
  /** Live shard count (devHook: FPS-storm instrumentation). */
  readonly activeParticles: number
  /** Drop everything mid-flight (quit to menu / new session). */
  reset(): void
  destroy(): void
}

export function createEffects(renderer: Renderer, reduceMotion = false): EffectsLayer {
  const root = new Container()

  // Mask = the visible well rectangle, in wellRoot-local coordinates. The
  // fill color is irrelevant; the Graphics must be a child of the masked
  // container (Pixi v8 stencil mask contract).
  const mask = new Graphics().rect(0, PEEK_HEIGHT, WELL_WIDTH, WELL_HEIGHT).fill(0xffffff)
  root.addChild(mask)
  root.mask = mask

  // Normal-blend shards UNDER the additive flash layer — one blend mode per
  // container, never mixed (mixing inside one container breaks batching).
  const shardLayer = new Container()
  const flashLayer = new Graphics()
  flashLayer.blendMode = 'add'
  root.addChild(shardLayer, flashLayer)

  // One round texture for every shard; sprites tint per cell color.
  const circle = new Graphics().circle(0, 0, SHARD_TEXTURE_RADIUS).fill(0xffffff)
  const texture: Texture = renderer.generateTexture({ target: circle, antialias: true })
  circle.destroy()

  const sprites: Sprite[] = []
  for (let i = 0; i < PARTICLE_POOL; i++) {
    const sprite = new Sprite(texture)
    sprite.anchor.set(0.5)
    sprite.visible = false
    sprites.push(sprite)
    shardLayer.addChild(sprite)
  }
  /** Sprites currently visible — [count, shown) get hidden on each sync. */
  let shown = 0

  const sim = createParticleSim(PARTICLE_POOL)
  const shake = createShake()
  const collapse = createCollapseTracker()
  const overlays: ActiveOverlay[] = []
  let flashDrawn = false

  const cellCenterX = (col: number): number => (col + 0.5) * CELL_SIZE
  const cellCenterY = (row: number): number => boardRowToScreenY(row) + CELL_SIZE / 2

  const apply = (directive: EffectDirective): void => {
    switch (directive.kind) {
      case 'shards':
        sim.spawnBurst(
          directive.cells.map((cell) => ({
            x: cellCenterX(cell.col),
            y: cellCenterY(cell.row),
            color: cell.color,
          })),
          {
            perCell: directive.perCell,
            speedPxS: SHARD_SPEED_PX_S * (directive.tetris ? TETRIS_SPEED_FACTOR : 1),
          },
        )
        break
      case 'collapse':
        collapse.add(directive.rows)
        break
      case 'shake':
        // Full for a Tetris, a weak tunable bump for a hard drop (it happens
        // dozens of times a game — must not fatigue). Still base+offset, so the
        // well returns to EXACTLY (PAD, PAD) after decay (CP3 acceptance).
        // Reduced motion suppresses the shake entirely (phase 8 CP2).
        if (!reduceMotion) shake.trigger(directive.strength === 'light' ? SHAKE_LIGHT_PX : undefined)
        break
      case 'lockFlash':
      case 'dropTrail':
      case 'rowFlash':
      case 'framePulse':
      case 'tSpinFlash':
        overlays.push({ directive, elapsedMs: 0 })
        break
    }
  }

  const syncSprites = (): void => {
    const count = sim.count
    for (let i = 0; i < count; i++) {
      const sprite = sprites[i]
      sprite.visible = true
      sprite.position.set(sim.x[i], sim.y[i])
      sprite.scale.set(sim.size[i] / SHARD_TEXTURE_RADIUS)
      sprite.tint = sim.color[i]
      sprite.alpha = sim.alphaOf(i)
    }
    for (let i = count; i < shown; i++) sprites[i].visible = false
    shown = count
  }

  const drawOverlay = (g: Graphics, overlay: ActiveOverlay): void => {
    const { directive } = overlay
    const p = overlay.elapsedMs / OVERLAY_MS[directive.kind]
    const fade = (1 - p) * (1 - p)
    switch (directive.kind) {
      case 'lockFlash':
        for (const [col, row] of directive.cells) {
          g.rect(col * CELL_SIZE + 1, boardRowToScreenY(row) + 1, CELL_SIZE - 2, CELL_SIZE - 2)
            .fill({ color: directive.color, alpha: LOCK_FLASH_ALPHA * fade })
        }
        break
      case 'rowFlash':
        for (const row of directive.rows) {
          g.rect(0, boardRowToScreenY(row), WELL_WIDTH, CELL_SIZE)
            .fill({ color: FLASH_COLOR, alpha: ROW_FLASH_ALPHA * fade })
        }
        break
      case 'dropTrail':
        // A vertical streak above each landing column, fading with height —
        // sub-rects emulate a gradient (Graphics has no native one).
        for (const { col, topRow } of directive.columns) {
          for (let j = 0; j < directive.heightRows; j++) {
            const heightFade = 1 - (j + 0.5) / directive.heightRows
            g.rect(col * CELL_SIZE + CELL_SIZE * 0.25, boardRowToScreenY(topRow + 1 + j), CELL_SIZE * 0.5, CELL_SIZE)
              .fill({ color: FLASH_COLOR, alpha: TRAIL_ALPHA * fade * heightFade })
          }
        }
        break
      case 'framePulse':
        // Inset so the 3px stroke stays fully inside the mask rectangle.
        g.rect(1.5, PEEK_HEIGHT + 1.5, WELL_WIDTH - 3, WELL_HEIGHT - 3)
          .stroke({ width: 3, color: PULSE_COLOR, alpha: PULSE_ALPHA * fade })
        break
      case 'tSpinFlash': {
        // A warm gold wash over the whole visible well; brighter for a full spin.
        const peak = directive.variant === 'full' ? TSPIN_FLASH_ALPHA_FULL : TSPIN_FLASH_ALPHA_MINI
        g.rect(0, PEEK_HEIGHT, WELL_WIDTH, WELL_HEIGHT)
          .fill({ color: TSPIN_FLASH_COLOR, alpha: peak * fade })
        break
      }
    }
  }

  const redrawFlashes = (): void => {
    if (overlays.length === 0) {
      if (flashDrawn) {
        flashLayer.clear()
        flashDrawn = false
      }
      return
    }
    flashLayer.clear()
    for (const overlay of overlays) drawOverlay(flashLayer, overlay)
    flashDrawn = true
  }

  return {
    root,

    onTickEvents(events) {
      for (const directive of effectsForTickEvents(events)) apply(directive)
    },

    update(deltaMs) {
      shake.update(deltaMs)
      collapse.update(deltaMs)
      sim.update(deltaMs)
      if (deltaMs > 0) {
        for (let i = overlays.length - 1; i >= 0; i--) {
          overlays[i].elapsedMs += deltaMs
          if (overlays[i].elapsedMs >= OVERLAY_MS[overlays[i].directive.kind]) {
            overlays.splice(i, 1)
          }
        }
      }
      syncSprites()
      redrawFlashes()
    },

    get shakeX() {
      return shake.offsetX
    },
    get shakeY() {
      return shake.offsetY
    },

    rowYOffsetPx(row) {
      return -collapse.offsetRows(row) * CELL_SIZE
    },

    get activeParticles() {
      return sim.count
    },

    reset() {
      sim.reset()
      shake.reset()
      collapse.reset()
      overlays.length = 0
      syncSprites()
      redrawFlashes()
    },

    destroy() {
      root.destroy({ children: true })
      texture.destroy(true)
    },
  }
}
