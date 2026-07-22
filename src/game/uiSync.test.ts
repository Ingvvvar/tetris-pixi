// game/uiSync: pure snapshot/diff between the mutable core state and the
// React HUD. The regression these tests guard: core mutates game.queue IN
// PLACE (fillQueue shift/push), so a snapshot keeping the live reference
// would compare equal to itself forever and the HUD previews would freeze
// after the first emission.

import { describe, expect, it } from 'vitest'
import { createGame, pauseGame, spawnPiece } from './core/gameState'
import { buildSnapshot, diffSnapshots } from './uiSync'

const SEED = 20260715

describe('buildSnapshot', () => {
  it('maps a null session to the menu snapshot', () => {
    expect(buildSnapshot(null)).toEqual({
      phase: 'menu',
      score: 0,
      lines: 0,
      level: 1,
      combo: -1,
      queue: [],
      holdPieceId: null,
      holdUsed: false,
    })
  })

  it('copies the queue instead of keeping the live array', () => {
    const game = createGame(SEED)
    const snap = buildSnapshot(game)
    expect(snap.queue).toEqual(game.queue)
    expect(snap.queue).not.toBe(game.queue)
    const before = [...snap.queue]
    game.queue.shift()
    game.queue.push(1)
    expect(snap.queue).toEqual(before)
  })

  it('reflects session fields, phase mirroring the session status', () => {
    const game = createGame(SEED)
    game.score = 1200
    game.lines = 12
    game.level = 2
    game.hold = 3
    game.holdUsed = true
    pauseGame(game)
    expect(buildSnapshot(game)).toMatchObject({
      phase: 'paused',
      score: 1200,
      lines: 12,
      level: 2,
      holdPieceId: 3,
      holdUsed: true,
    })
  })
})

describe('diffSnapshots', () => {
  it('prev = null emits every channel (the full sync used at init/dispatch)', () => {
    const game = createGame(SEED)
    const next = buildSnapshot(game)
    const diff = diffSnapshots(null, next)
    expect(diff.phaseChanged).toBe('playing')
    expect(diff.statsChanged).toEqual({ score: 0, lines: 0, level: 1, combo: -1 })
    expect(diff.queueChanged).toEqual(next.queue)
    expect(diff.holdChanged).toEqual({ pieceId: null, holdUsed: false })
  })

  it('emits nothing for identical snapshots', () => {
    const game = createGame(SEED)
    expect(diffSnapshots(buildSnapshot(game), buildSnapshot(game))).toEqual({})
  })

  it('detects an in-place queue rotation between snapshots (frozen-HUD regression)', () => {
    const game = createGame(SEED)
    const prev = buildSnapshot(game)
    game.active = null
    spawnPiece(game) // shifts + refills the queue in place
    const diff = diffSnapshots(prev, buildSnapshot(game))
    expect(diff.queueChanged).toEqual([...game.queue])
    expect(diff.statsChanged).toBeUndefined()
    expect(diff.phaseChanged).toBeUndefined()
  })

  it('a stats-only change emits only statsChanged', () => {
    const game = createGame(SEED)
    const prev = buildSnapshot(game)
    game.score += 2
    expect(diffSnapshots(prev, buildSnapshot(game))).toEqual({
      statsChanged: { score: 2, lines: 0, level: 1, combo: -1 },
    })
  })

  it('a holdUsed flip alone emits only holdChanged', () => {
    const game = createGame(SEED)
    const prev = buildSnapshot(game)
    game.holdUsed = true
    expect(diffSnapshots(prev, buildSnapshot(game))).toEqual({
      holdChanged: { pieceId: null, holdUsed: true },
    })
  })

  it('a phase flip alone emits only phaseChanged', () => {
    const game = createGame(SEED)
    const prev = buildSnapshot(game)
    pauseGame(game)
    expect(diffSnapshots(prev, buildSnapshot(game))).toEqual({ phaseChanged: 'paused' })
  })

  it('never hands out the live core queue as a payload', () => {
    const game = createGame(SEED)
    const diff = diffSnapshots(null, buildSnapshot(game))
    expect(diff.queueChanged).not.toBe(game.queue)
  })

  it('menu → playing emits phase and queue; stats stay silent (menu already shows zeros)', () => {
    // In practice `start` goes through the unconditional full sync
    // (prev = null); this pins the honest diff semantics for the rare
    // frame-diff path: 0/0/1 → 0/0/1 is not a change.
    const game = createGame(SEED)
    const diff = diffSnapshots(buildSnapshot(null), buildSnapshot(game))
    expect(diff.phaseChanged).toBe('playing')
    expect(diff.queueChanged).toHaveLength(5)
    expect(diff.statsChanged).toBeUndefined()
  })
})

// --- combo in the stats channel (phase 7b CP3) ----------------------------
describe('combo in the HUD snapshot', () => {
  it('carries the session combo counter', () => {
    const game = createGame(SEED)
    game.combo = 3
    expect(buildSnapshot(game).combo).toBe(3)
  })

  it('the menu snapshot has no combo (−1)', () => {
    expect(buildSnapshot(null).combo).toBe(-1)
  })

  it('a combo change alone emits statsChanged carrying the new combo', () => {
    const base = buildSnapshot(createGame(SEED))
    const next = { ...base, combo: base.combo + 1 }
    const diff = diffSnapshots(base, next)
    expect(diff.statsChanged).toEqual({
      score: next.score,
      lines: next.lines,
      level: next.level,
      combo: next.combo,
    })
  })

  it('no statsChanged when score/lines/level/combo are all unchanged', () => {
    const snap = buildSnapshot(createGame(SEED))
    expect(diffSnapshots(snap, { ...snap }).statsChanged).toBeUndefined()
  })
})
