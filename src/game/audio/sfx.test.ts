// Pure event→SFX mapping (phase 7 CP2): unit-tested (project boundary —
// pure cores get unit tests; the WebAudio engine itself is browser-verified).
// Policies pinned here come from the reviewed plan: hardDrop SUPPRESSES the
// lock click in the same tick batch, line-clear pitch grows with the count,
// Tetris gets its own jingle, and the fx/jingle voice-class split protects
// jingles from soft-drop floods.

import { describe, expect, it } from 'vitest'
import type { TickEvent } from '../core/gameState'
import { SFX, sfxForTickEvents, type SfxName } from './sfx'

const locked = (): TickEvent => ({ type: 'pieceLocked', pieceId: 3, cells: [[4, 0]] })
const cleared = (count: number, tetris = false): TickEvent => ({
  type: 'linesCleared',
  rows: Array.from({ length: count }, (_, i) => i),
  tetris,
  b2bBonus: false,
  cellColors: Array.from({ length: count }, () => Array.from({ length: 10 }, () => 1 as const)),
})

describe('sfxForTickEvents (phase 7 CP2 policy)', () => {
  it('maps the simple one-to-one events', () => {
    expect(sfxForTickEvents([{ type: 'pieceMoved', dir: 1 }])).toEqual(['move'])
    expect(sfxForTickEvents([{ type: 'pieceRotated', rotation: 1 }])).toEqual(['rotate'])
    expect(sfxForTickEvents([{ type: 'softDropped', rows: 3 }])).toEqual(['softDrop'])
    expect(sfxForTickEvents([{ type: 'pieceHeld', pieceId: 2 }])).toEqual(['hold'])
    expect(sfxForTickEvents([{ type: 'levelChanged', level: 2 }])).toEqual(['levelUp'])
    expect(sfxForTickEvents([{ type: 'gameOver', reason: 'lockOut' }])).toEqual(['gameOver'])
  })

  it('a plain lock clicks; a hard drop SUPPRESSES the lock click in the same batch', () => {
    expect(sfxForTickEvents([locked()])).toEqual(['lock'])
    expect(sfxForTickEvents([{ type: 'hardDropped', rows: 12 }, locked()])).toEqual(['hardDrop'])
  })

  it('line-clear pitch grows with the count; Tetris is its own jingle', () => {
    expect(sfxForTickEvents([cleared(1)])).toContain('clear1')
    expect(sfxForTickEvents([cleared(2)])).toContain('clear2')
    expect(sfxForTickEvents([cleared(3)])).toContain('clear3')
    expect(sfxForTickEvents([cleared(4, true)])).toContain('tetris')
    expect(sfxForTickEvents([cleared(4, true)])).not.toContain('clear3')
  })

  it('lock + clear legally layer; hardDrop + clear keeps the clear', () => {
    expect(sfxForTickEvents([locked(), cleared(1)])).toEqual(['lock', 'clear1'])
    expect(
      sfxForTickEvents([{ type: 'hardDropped', rows: 5 }, locked(), cleared(4, true)]),
    ).toEqual(['hardDrop', 'tetris'])
  })

  it('spawn and statusChanged map to nothing (phase sounds go via dispatch)', () => {
    expect(sfxForTickEvents([{ type: 'pieceSpawned', pieceId: 1 }])).toEqual([])
    expect(sfxForTickEvents([{ type: 'statusChanged', status: 'paused' }])).toEqual([])
  })

  it('voice classes: exactly move/rotate/softDrop/lock are throttled fx, the rest jingles', () => {
    const fx = (Object.keys(SFX) as SfxName[]).filter((name) => SFX[name].class === 'fx')
    expect(fx.sort()).toEqual(['lock', 'move', 'rotate', 'softDrop'])
  })

  it('every SfxName has a voice spec (table totality)', () => {
    for (const name of Object.keys(SFX) as SfxName[]) {
      expect(typeof SFX[name].build, name).toBe('function')
      expect(['fx', 'jingle']).toContain(SFX[name].class)
    }
  })
})
