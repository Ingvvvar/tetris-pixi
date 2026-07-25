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

  it('the sad gameOver jingle plays ONLY on a top-out, never on a mode success (phase 9)', () => {
    // Fail endings keep the descending minor…
    expect(sfxForTickEvents([{ type: 'gameOver', reason: 'blockOut' }])).toEqual(['gameOver'])
    expect(sfxForTickEvents([{ type: 'gameOver', reason: 'lockOut' }])).toEqual(['gameOver'])
    // …a Sprint/Ultra success does NOT (the orchestrator plays a finish/record cue).
    expect(sfxForTickEvents([{ type: 'gameOver', reason: 'complete' }])).toEqual([])
    expect(sfxForTickEvents([{ type: 'gameOver', reason: 'timeUp' }])).toEqual([])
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

// --- T-spin + combo mapping (phase 7b CP3) --------------------------------
const tSpin = (variant: 'mini' | 'full', lines: number): TickEvent => ({ type: 'tSpin', variant, lines })
const combo = (count: number): TickEvent => ({ type: 'combo', count })

describe('sfxForTickEvents — T-spin & combo (phase 7b CP3)', () => {
  it('a T-spin plays its own jingle and SUPPRESSES the normal clear melody', () => {
    // T-spin with a natural lock (no hard drop): lock click + tspin, no clearN.
    expect(sfxForTickEvents([locked(), cleared(2), tSpin('full', 2)])).toEqual(['lock', 'tspin'])
    // T-spin via hard drop: hardDrop percussion + tspin, no lock, no clearN.
    expect(
      sfxForTickEvents([{ type: 'hardDropped', rows: 3 }, locked(), cleared(2), tSpin('full', 2)]),
    ).toEqual(['hardDrop', 'tspin'])
  })

  it('a 0-line T-spin still plays the tspin jingle', () => {
    expect(sfxForTickEvents([locked(), tSpin('mini', 0)])).toEqual(['lock', 'tspin'])
  })

  it('a plain clear is unaffected (no T-spin in the batch)', () => {
    expect(sfxForTickEvents([locked(), cleared(2)])).toEqual(['lock', 'clear2'])
    expect(sfxForTickEvents([locked(), cleared(4, true)])).toEqual(['lock', 'tetris'])
  })

  it('a combo event maps to the combo voice', () => {
    expect(sfxForTickEvents([combo(2)])).toContain('combo')
  })

  it('tspin and combo are jingle-class (reward voices bypass the fx limiter)', () => {
    expect(SFX.tspin.class).toBe('jingle')
    expect(SFX.combo.class).toBe('jingle')
  })

  it('the new-record fanfare is a jingle-class voice (phase 9)', () => {
    expect(SFX.record.class).toBe('jingle')
  })
})

// --- combo escalation coverage (phase 7b CP3, review finding) -------------
import { comboFreq, createGameAudio } from './sfx'
import type { AudioEngine, VoiceSpec } from './engine'

describe('comboFreq — pitch rises with the chain, clamped to the ladder', () => {
  it('indexes the ladder by count', () => {
    expect(comboFreq(1)).toBe(523.3) // C5
    expect(comboFreq(2)).toBe(587.3) // D5
    expect(comboFreq(6)).toBe(1046.5) // C6
  })
  it('rises monotonically over the ladder range', () => {
    for (let n = 1; n < 8; n++) expect(comboFreq(n + 1)).toBeGreaterThan(comboFreq(n))
  })
  it('clamps count < 1 to the first rung and beyond the top to the last', () => {
    expect(comboFreq(0)).toBe(comboFreq(1))
    expect(comboFreq(-3)).toBe(comboFreq(1))
    expect(comboFreq(8)).toBe(1318.5)
    expect(comboFreq(99)).toBe(1318.5)
  })
})

// Minimal Web Audio doubles: enough to run a VoiceSpec.build and read the
// first oscillator's initial frequency (what comboFreq set).
const mockParam = () => ({
  value: 0,
  setValueAtTime() {},
  linearRampToValueAtTime() {},
  exponentialRampToValueAtTime() {},
})
const mockOsc = () => ({
  type: '' as OscillatorType,
  frequency: mockParam(),
  detune: mockParam(),
  connect() {},
  start() {},
  stop() {},
  onended: null as (() => void) | null,
})
const mockGain = () => ({ gain: mockParam(), connect() {} })
const mockCtx = {
  currentTime: 0,
  createOscillator: mockOsc,
  createGain: mockGain,
} as unknown as AudioContext
function builtFreq(spec: VoiceSpec): number {
  const { sources } = spec.build(mockCtx, mockGain() as unknown as GainNode)
  return sources[0].frequency.value
}

describe('createGameAudio.onTickEvents — combo escalation wiring', () => {
  const recordingEngine = () => {
    const calls: Array<{ name: string; spec: VoiceSpec }> = []
    const engine: AudioEngine = {
      unlock() {},
      play(name, spec) {
        calls.push({ name, spec })
      },
      setMuted() {},
      isMuted: () => false,
      destroy() {},
      counters: { created: 0, disposed: 0, active: 0 },
      playedLog: [],
    }
    return { engine, calls }
  }

  it('plays the combo voice at the count-derived pitch (not a fixed one)', () => {
    const { engine, calls } = recordingEngine()
    const audio = createGameAudio(engine)
    audio.onTickEvents([{ type: 'combo', count: 5 }])
    const comboCall = calls.find((c) => c.name === 'combo')
    expect(comboCall).toBeDefined()
    if (!comboCall) return
    // Escalation: the played voice matches comboVoice(5), NOT comboVoice(1).
    expect(builtFreq(comboCall.spec)).toBeCloseTo(comboFreq(5), 3)
    expect(comboFreq(5)).not.toBe(comboFreq(1))
  })

  it('escalates: a longer chain plays a higher pitch', () => {
    const low = recordingEngine()
    createGameAudio(low.engine).onTickEvents([{ type: 'combo', count: 1 }])
    const high = recordingEngine()
    createGameAudio(high.engine).onTickEvents([{ type: 'combo', count: 7 }])
    const f1 = builtFreq(low.calls.find((c) => c.name === 'combo')!.spec)
    const f7 = builtFreq(high.calls.find((c) => c.name === 'combo')!.spec)
    expect(f7).toBeGreaterThan(f1)
  })
})

// --- Phase 8 CP3: menu↔game transition whoosh + menu ambient wiring --------
// The whoosh is a physical "swish" layered under the big screen-change jingles
// (start / quit-to-menu), NOT the minor pause/resume blips. The menu ambient is
// a soft pad the orchestrator RE-TRIGGERS on a timer while in the menu — but
// ONLY after the first user gesture (unlock), so before any gesture the audio
// graph stays at 0/0/0 (the unlock invariant is enforced in the engine; here we
// pin the facade routing that app.ts drives).
describe('createGameAudio — transition whoosh & menu ambient (phase 8 CP3)', () => {
  const recordingEngine = () => {
    const calls: Array<{ name: string; spec: VoiceSpec }> = []
    const engine: AudioEngine = {
      unlock() {},
      play(name, spec) {
        calls.push({ name, spec })
      },
      setMuted() {},
      isMuted: () => false,
      destroy() {},
      counters: { created: 0, disposed: 0, active: 0 },
      playedLog: [],
    }
    return { engine, calls }
  }

  it('a game-start transition layers the whoosh under the start jingle', () => {
    const { engine, calls } = recordingEngine()
    createGameAudio(engine).onAction('start')
    expect(calls.map((c) => c.name)).toEqual(['whoosh', 'start'])
  })

  it('a quit-to-menu transition also whooshes, under the menu jingle', () => {
    const { engine, calls } = recordingEngine()
    createGameAudio(engine).onAction('quitToMenu')
    expect(calls.map((c) => c.name)).toEqual(['whoosh', 'menu'])
  })

  it('the minor pause/resume transitions do NOT whoosh (only their blip)', () => {
    const pause = recordingEngine()
    createGameAudio(pause.engine).onAction('pause')
    expect(pause.calls.map((c) => c.name)).toEqual(['pauseBlip'])
    const resume = recordingEngine()
    createGameAudio(resume.engine).onAction('resume')
    expect(resume.calls.map((c) => c.name)).toEqual(['resumeBlip'])
  })

  it('playAmbient plays the menu ambient pad voice', () => {
    const { engine, calls } = recordingEngine()
    createGameAudio(engine).playAmbient()
    expect(calls.map((c) => c.name)).toEqual(['menuAmbient'])
  })

  it('whoosh and menuAmbient are jingle-class (bypass the fx flood limiter)', () => {
    expect(SFX.whoosh.class).toBe('jingle')
    expect(SFX.menuAmbient.class).toBe('jingle')
  })
})

// --- line-clear reward ladder (post-acceptance rework) ---------------------
// Project rule: voice-table values are TASTE (frequencies, gains, envelopes)
// and are deliberately not pinned — they are verified by ear on the device.
// What IS pinned here is the RELATION the rework exists for: acceptance found
// 1/2/3/4 lines nearly indistinguishable because they differed mostly in pitch.
// Each tier must now be strictly longer and strictly denser than the one below,
// with the Tetris clearly separated — so the gradation cannot silently collapse
// back into "the same sound, a bit higher" under future taste tweaks.
describe('line-clear ladder — clear1 < clear2 < clear3 < tetris', () => {
  const TIERS: SfxName[] = ['clear1', 'clear2', 'clear3', 'tetris']
  const built = (name: SfxName) => SFX[name].build(mockCtx, mockGain() as unknown as GainNode)

  it('each tier lasts strictly longer than the one below it', () => {
    const durations = TIERS.map((name) => built(name).stopAt)
    for (let i = 1; i < durations.length; i++) {
      expect(durations[i], TIERS[i]).toBeGreaterThan(durations[i - 1])
    }
  })

  it('each tier stacks strictly more oscillator layers than the one below it', () => {
    const layers = TIERS.map((name) => built(name).sources.length)
    for (let i = 1; i < layers.length; i++) {
      expect(layers[i], TIERS[i]).toBeGreaterThan(layers[i - 1])
    }
  })

  it('the Tetris is a climax, not merely the next step above clear3', () => {
    const three = built('clear3')
    const four = built('tetris')
    expect(four.stopAt).toBeGreaterThan(three.stopAt * 1.4)
    expect(four.sources.length).toBeGreaterThanOrEqual(three.sources.length + 3)
  })
})
