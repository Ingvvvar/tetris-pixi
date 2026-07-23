import { describe, expect, it } from 'vitest'
import type { TickEvent } from '../core/gameState'
import { PIECE_COLORS } from '../core/constants'
import {
  effectsForTickEvents,
  SHARDS_PER_CELL,
  SHARDS_PER_CELL_TETRIS,
  TRAIL_MAX_ROWS,
} from './effectPlan'

// Pure tick-batch → effect-directive mapping (phase 7 CP3) — the visual
// sibling of sfxForTickEvents. Policies (reviewed plan): every lock flashes;
// hardDropped+pieceLocked in ONE batch additionally leaves a vertical trail
// above the landing cells (height = dropped rows, capped); a clear emits
// rowFlash + shards + collapse, Tetris upgrades the per-cell shard cap
// (4 → 6) and adds a screen shake; levelChanged pulses the frame. Spawn,
// movement, hold, sounds-only and game-over events map to nothing here.

const locked: TickEvent = {
  type: 'pieceLocked',
  pieceId: 3,
  cells: [
    [3, 0],
    [4, 0],
    [5, 0],
    [4, 1],
  ],
}

const singleClear: TickEvent = {
  type: 'linesCleared',
  rows: [0],
  tetris: false,
  b2bBonus: false,
  cellColors: [[1, 1, 1, 1, 1, 2, 2, 2, 2, 2]],
}

const tetrisClear: TickEvent = {
  type: 'linesCleared',
  rows: [2, 3, 4, 5],
  tetris: true,
  b2bBonus: true,
  cellColors: [0, 1, 2, 3].map(() => [7, 7, 7, 7, 7, 7, 7, 7, 7, 7]),
}

describe('effect-plan budget constants (phase 7 CP3)', () => {
  // Pinned to LITERALS, not to the exported constants (asserting `perCell`
  // against SHARDS_PER_CELL below would move with a constant-drift mutation).
  // The 768-sprite pool budget is derived from these: 40 cells × 6 shards =
  // 240 per Tetris, two overlapping ≈ 480 ≤ 768.
  it('fixes shard caps and the trail cap at their budgeted values', () => {
    expect(SHARDS_PER_CELL).toBe(4)
    expect(SHARDS_PER_CELL_TETRIS).toBe(6)
    expect(TRAIL_MAX_ROWS).toBe(6)
  })

  it('keeps the Tetris cap above the normal cap and within the pool budget', () => {
    expect(SHARDS_PER_CELL_TETRIS).toBeGreaterThan(SHARDS_PER_CELL)
    // Two overlapping Tetris bursts must fit the 768 pool (see effects.ts).
    expect(40 * SHARDS_PER_CELL_TETRIS * 2).toBeLessThanOrEqual(768)
  })
})

describe('effectsForTickEvents (phase 7 CP3)', () => {
  it('maps an empty batch to no directives', () => {
    expect(effectsForTickEvents([])).toEqual([])
  })

  it('maps silent-for-effects events to nothing', () => {
    const events: TickEvent[] = [
      { type: 'pieceSpawned', pieceId: 1 },
      { type: 'pieceMoved', dir: 1 },
      { type: 'pieceRotated', rotation: 1 },
      { type: 'softDropped', rows: 2 },
      { type: 'pieceHeld', pieceId: 4 },
      { type: 'statusChanged', status: 'paused' },
      { type: 'gameOver', reason: 'blockOut' },
    ]
    expect(effectsForTickEvents(events)).toEqual([])
  })

  it('flashes the locked cells in the piece color', () => {
    expect(effectsForTickEvents([locked])).toEqual([
      { kind: 'lockFlash', cells: locked.type === 'pieceLocked' ? locked.cells : [], color: PIECE_COLORS[3] },
    ])
  })

  it('adds a capped drop trail when hardDropped and pieceLocked share a batch', () => {
    const directives = effectsForTickEvents([{ type: 'hardDropped', rows: 18 }, locked])
    expect(directives).toContainEqual({
      kind: 'dropTrail',
      // Per distinct column, the TOPMOST landing cell; trail rises above it.
      columns: [
        { col: 3, topRow: 0 },
        { col: 4, topRow: 1 },
        { col: 5, topRow: 0 },
      ],
      heightRows: TRAIL_MAX_ROWS, // 18 dropped rows capped
    })
    expect(directives.filter((d) => d.kind === 'lockFlash')).toHaveLength(1)
  })

  it('scales the trail height by dropped rows below the cap', () => {
    const directives = effectsForTickEvents([{ type: 'hardDropped', rows: 3 }, locked])
    const trail = directives.find((d) => d.kind === 'dropTrail')
    expect(trail).toBeDefined()
    if (trail?.kind === 'dropTrail') expect(trail.heightRows).toBe(3)
  })

  it('emits a trail for a ONE-row hard drop (the positive-distance boundary)', () => {
    // Pins `rows > 0`, not `rows > 1`: a 1-row hard-drop-and-lock still
    // leaves a (height-1) trail.
    const directives = effectsForTickEvents([{ type: 'hardDropped', rows: 1 }, locked])
    const trail = directives.find((d) => d.kind === 'dropTrail')
    expect(trail).toBeDefined()
    if (trail?.kind === 'dropTrail') expect(trail.heightRows).toBe(1)
  })

  it('skips the trail on a zero-distance hard drop (piece already grounded)', () => {
    const directives = effectsForTickEvents([{ type: 'hardDropped', rows: 0 }, locked])
    expect(directives.some((d) => d.kind === 'dropTrail')).toBe(false)
    expect(directives.some((d) => d.kind === 'lockFlash')).toBe(true)
  })

  it('emits no trail from hardDropped without a lock in the batch (defensive)', () => {
    expect(effectsForTickEvents([{ type: 'hardDropped', rows: 5 }])).toEqual([])
  })

  it('maps a normal clear to rowFlash + shards(cap 4) + collapse, NO shake', () => {
    const directives = effectsForTickEvents([singleClear])
    expect(directives.map((d) => d.kind)).toEqual(['rowFlash', 'shards', 'collapse'])
    expect(directives[0]).toEqual({ kind: 'rowFlash', rows: [0] })
    expect(directives[2]).toEqual({ kind: 'collapse', rows: [0] })
    const shards = directives[1]
    if (shards.kind !== 'shards') throw new Error('expected shards')
    expect(shards.perCell).toBe(SHARDS_PER_CELL)
    expect(shards.tetris).toBe(false)
    expect(shards.cells).toHaveLength(10)
    // Colors come from the event's cellColors snapshot, mapped to hex.
    expect(shards.cells[0]).toEqual({ col: 0, row: 0, color: PIECE_COLORS[1] })
    expect(shards.cells[9]).toEqual({ col: 9, row: 0, color: PIECE_COLORS[2] })
  })

  it('tints each cleared row with ITS OWN cellColors (per-row alignment)', () => {
    // A 2-row clear with distinct row colors: the cells of row index 1 must
    // use cellColors[1], pinning `cellColors[i]` against a `cellColors[0]`
    // row-index-confusion mutant (the Tetris fixture is color-uniform).
    const twoRow: TickEvent = {
      type: 'linesCleared',
      rows: [0, 1],
      tetris: false,
      b2bBonus: false,
      cellColors: [
        [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], // row index 0 → I (cyan)
        [5, 5, 5, 5, 5, 5, 5, 5, 5, 5], // row index 1 → Z (red)
      ],
    }
    const directives = effectsForTickEvents([twoRow])
    const shards = directives.find((d) => d.kind === 'shards')
    if (shards?.kind !== 'shards') throw new Error('expected shards')
    expect(shards.cells[0]).toEqual({ col: 0, row: 0, color: PIECE_COLORS[1] })
    expect(shards.cells[10]).toEqual({ col: 0, row: 1, color: PIECE_COLORS[5] })
  })

  it('upgrades a Tetris to shards(cap 6) + shake', () => {
    const directives = effectsForTickEvents([tetrisClear])
    expect(directives.map((d) => d.kind)).toEqual(['rowFlash', 'shards', 'collapse', 'shake'])
    const shards = directives[1]
    if (shards.kind !== 'shards') throw new Error('expected shards')
    expect(shards.perCell).toBe(SHARDS_PER_CELL_TETRIS)
    expect(shards.tetris).toBe(true)
    expect(shards.cells).toHaveLength(40)
    expect(shards.cells[10]).toEqual({ col: 0, row: 3, color: PIECE_COLORS[7] })
  })

  it('pulses the frame on levelChanged', () => {
    expect(effectsForTickEvents([{ type: 'levelChanged', level: 2 }])).toEqual([
      { kind: 'framePulse' },
    ])
  })

  it('keeps event order across a lock+clear+levelUp batch', () => {
    const directives = effectsForTickEvents([
      locked,
      tetrisClear,
      { type: 'levelChanged', level: 5 },
    ])
    expect(directives.map((d) => d.kind)).toEqual([
      'lockFlash',
      'rowFlash',
      'shards',
      'collapse',
      'shake',
      'framePulse',
    ])
  })

  it('returns fresh directive payloads, never views into the event', () => {
    const directives = effectsForTickEvents([singleClear])
    const flash = directives[0]
    if (flash.kind !== 'rowFlash') throw new Error('expected rowFlash')
    expect(flash.rows).not.toBe(singleClear.type === 'linesCleared' ? singleClear.rows : [])
    // collapse.rows must also be a copy, not event.rows.
    const collapse = directives.find((d) => d.kind === 'collapse')
    if (collapse?.kind !== 'collapse') throw new Error('expected collapse')
    expect(collapse.rows).not.toBe(singleClear.type === 'linesCleared' ? singleClear.rows : [])
  })

  it('copies lockFlash cells rather than aliasing the event array', () => {
    if (locked.type !== 'pieceLocked') throw new Error('fixture')
    const directives = effectsForTickEvents([locked])
    const flash = directives[0]
    if (flash.kind !== 'lockFlash') throw new Error('expected lockFlash')
    expect(flash.cells).not.toBe(locked.cells) // fresh outer array
    expect(flash.cells[0]).not.toBe(locked.cells[0]) // fresh inner tuples
    expect(flash.cells).toEqual(locked.cells) // …but structurally identical
  })
})

// --- T-spin flash (phase 7b CP3) ------------------------------------------
describe('effectsForTickEvents — T-spin flash (phase 7b CP3)', () => {
  it('maps a T-spin to a tSpinFlash directive carrying the variant', () => {
    expect(effectsForTickEvents([{ type: 'tSpin', variant: 'full', lines: 0 }])).toEqual([
      { kind: 'tSpinFlash', variant: 'full' },
    ])
    expect(effectsForTickEvents([{ type: 'tSpin', variant: 'mini', lines: 0 }])).toEqual([
      { kind: 'tSpinFlash', variant: 'mini' },
    ])
  })

  it('adds the flash alongside the clear directives of a T-spin double', () => {
    const directives = effectsForTickEvents([
      locked,
      { type: 'linesCleared', rows: [0, 1], tetris: false, b2bBonus: false, cellColors: [[3,3,3,3,3,3,3,3,3,3],[3,3,3,3,3,3,3,3,3,3]] },
      { type: 'tSpin', variant: 'full', lines: 2 },
    ])
    expect(directives.map((d) => d.kind)).toEqual(['lockFlash', 'rowFlash', 'shards', 'collapse', 'tSpinFlash'])
  })

  it('no tSpinFlash without a T-spin in the batch', () => {
    expect(effectsForTickEvents([singleClear]).some((d) => d.kind === 'tSpinFlash')).toBe(false)
  })

  it('combo events produce no visual directive (HUD-only)', () => {
    expect(effectsForTickEvents([{ type: 'combo', count: 3 }])).toEqual([])
  })
})

// --- shake strength: light hard-drop vs full Tetris (phase 8 CP2) ---------
describe('effectsForTickEvents — shake strength (phase 8 CP2)', () => {
  const shakeOf = (ds: ReturnType<typeof effectsForTickEvents>) => ds.find((d) => d.kind === 'shake')

  it('a Tetris shakes FULL', () => {
    expect(shakeOf(effectsForTickEvents([tetrisClear]))).toEqual({ kind: 'shake', strength: 'full' })
  })

  it('a hard-drop lock (no clear) shakes LIGHT', () => {
    const ds = effectsForTickEvents([{ type: 'hardDropped', rows: 8 }, locked])
    expect(shakeOf(ds)).toEqual({ kind: 'shake', strength: 'light' })
  })

  it('a hard drop into a non-Tetris clear stays LIGHT (the clear adds no shake)', () => {
    const ds = effectsForTickEvents([{ type: 'hardDropped', rows: 3 }, locked, singleClear])
    expect(shakeOf(ds)).toEqual({ kind: 'shake', strength: 'light' })
  })

  it('a hard-drop TETRIS shakes FULL only — no double shake', () => {
    const ds = effectsForTickEvents([{ type: 'hardDropped', rows: 2 }, locked, tetrisClear])
    expect(ds.filter((d) => d.kind === 'shake')).toEqual([{ kind: 'shake', strength: 'full' }])
  })

  it('a natural lock with no clear and no hard drop does NOT shake', () => {
    expect(shakeOf(effectsForTickEvents([locked]))).toBeUndefined()
  })
})
