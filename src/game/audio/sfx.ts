// SFX voice table (SPEC §11) + the pure TickEvent→SFX mapping and the
// GameAudio facade the orchestrator wires up. All frequencies/envelopes are
// taste-tuning values local to this module (not gameplay constants).

import type { TickEvent } from '../core/gameState'
import {
  createAudioEngine,
  isMutedInitially,
  type AudioCounters,
  type AudioEngine,
  type VoiceSpec,
} from './engine'

export type SfxName =
  | 'move'
  | 'rotate'
  | 'softDrop'
  | 'hardDrop'
  | 'lock'
  | 'clear1'
  | 'clear2'
  | 'clear3'
  | 'tetris'
  | 'levelUp'
  | 'hold'
  | 'gameOver'
  | 'start'
  | 'menu'
  | 'pauseBlip'
  | 'resumeBlip'

function osc(ctx: AudioContext, type: OscillatorType, freq: number): OscillatorNode {
  const node = ctx.createOscillator()
  node.type = type
  node.frequency.value = freq
  return node
}

/** Short blip: freq → freqTo sweep with an exponential fade over `dur`. */
function blip(
  cls: VoiceSpec['class'],
  type: OscillatorType,
  freq: number,
  freqTo: number,
  dur: number,
  gain: number,
): VoiceSpec {
  return {
    class: cls,
    build(ctx, out) {
      const t = ctx.currentTime
      const o = osc(ctx, type, freq)
      o.frequency.exponentialRampToValueAtTime(Math.max(freqTo, 1), t + dur)
      o.connect(out)
      out.gain.setValueAtTime(gain, t)
      out.gain.exponentialRampToValueAtTime(0.001, t + dur)
      return { sources: [o], stopAt: t + dur + 0.02 }
    },
  }
}

/** Note sequence on one oscillator (jingles). */
function notes(
  type: OscillatorType,
  freqs: number[],
  noteDur: number,
  gain: number,
): VoiceSpec {
  return {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const o = osc(ctx, type, freqs[0])
      freqs.forEach((freq, i) => o.frequency.setValueAtTime(freq, t + i * noteDur))
      const total = freqs.length * noteDur
      o.connect(out)
      out.gain.setValueAtTime(gain, t)
      out.gain.setValueAtTime(gain, t + total - noteDur * 0.4)
      out.gain.exponentialRampToValueAtTime(0.001, t + total + 0.12)
      return { sources: [o], stopAt: t + total + 0.14 }
    },
  }
}

export const SFX: Readonly<Record<SfxName, VoiceSpec>> = {
  move: blip('fx', 'triangle', 220, 180, 0.035, 0.22),
  rotate: blip('fx', 'triangle', 340, 400, 0.04, 0.28),
  softDrop: blip('fx', 'sine', 150, 130, 0.03, 0.12),
  lock: blip('fx', 'square', 190, 160, 0.045, 0.3),
  hardDrop: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const sweep = osc(ctx, 'sawtooth', 230)
      sweep.frequency.exponentialRampToValueAtTime(60, t + 0.09)
      const thump = osc(ctx, 'sine', 90)
      thump.frequency.exponentialRampToValueAtTime(45, t + 0.1)
      sweep.connect(out)
      thump.connect(out)
      out.gain.setValueAtTime(0.5, t)
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.11)
      // thump is last: it is the longest and drives the cleanup of both.
      return { sources: [sweep, thump], stopAt: t + 0.12 }
    },
  },
  // Line-clear pitch grows with the count (SPEC §11).
  clear1: notes('triangle', [392, 523], 0.07, 0.4),
  clear2: notes('triangle', [440, 587, 659], 0.07, 0.42),
  clear3: notes('triangle', [494, 659, 740], 0.07, 0.44),
  tetris: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const lead = osc(ctx, 'square', 523)
      ;[523, 659, 784, 1047].forEach((f, i) => lead.frequency.setValueAtTime(f, t + i * 0.09))
      const shine = osc(ctx, 'sawtooth', 1047)
      shine.frequency.setValueAtTime(1047, t + 0.27)
      shine.frequency.exponentialRampToValueAtTime(1568, t + 0.44)
      const shineGain = ctx.createGain()
      shineGain.gain.setValueAtTime(0, t)
      shineGain.gain.setValueAtTime(0.18, t + 0.27)
      shineGain.gain.exponentialRampToValueAtTime(0.001, t + 0.48)
      shine.connect(shineGain)
      shineGain.connect(out)
      lead.connect(out)
      out.gain.setValueAtTime(0.5, t)
      out.gain.setValueAtTime(0.5, t + 0.34)
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.5)
      return { sources: [shine, lead], stopAt: t + 0.52 }
    },
  },
  levelUp: notes('triangle', [392, 523, 659, 784], 0.08, 0.42),
  hold: blip('jingle', 'sine', 520, 360, 0.08, 0.3),
  gameOver: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const o = osc(ctx, 'sawtooth', 420)
      o.frequency.exponentialRampToValueAtTime(52, t + 0.7)
      const wobble = osc(ctx, 'sine', 8)
      const wobbleGain = ctx.createGain()
      wobbleGain.gain.value = 26
      wobble.connect(wobbleGain)
      wobbleGain.connect(o.frequency)
      o.connect(out)
      out.gain.setValueAtTime(0.42, t)
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.75)
      return { sources: [wobble, o], stopAt: t + 0.78 }
    },
  },
  start: notes('triangle', [523, 659, 784, 1047], 0.11, 0.4),
  menu: notes('triangle', [659, 523], 0.11, 0.3),
  pauseBlip: blip('jingle', 'sine', 600, 400, 0.07, 0.28),
  resumeBlip: blip('jingle', 'sine', 400, 600, 0.07, 0.28),
}

/**
 * Pure tick-batch → SFX mapping. Policies (reviewed plan): a hardDropped in
 * the batch SUPPRESSES the lock click (one percussion per hard drop); lock
 * legally layers with clears; Tetris replaces clear3; spawn/statusChanged
 * are silent here (phase sounds arrive via the dispatch channel).
 */
export function sfxForTickEvents(events: readonly TickEvent[]): SfxName[] {
  const out: SfxName[] = []
  const hardDropInBatch = events.some((e) => e.type === 'hardDropped')
  for (const event of events) {
    switch (event.type) {
      case 'pieceMoved':
        out.push('move')
        break
      case 'pieceRotated':
        out.push('rotate')
        break
      case 'softDropped':
        out.push('softDrop')
        break
      case 'hardDropped':
        out.push('hardDrop')
        break
      case 'pieceLocked':
        if (!hardDropInBatch) out.push('lock')
        break
      case 'linesCleared':
        out.push(event.tetris ? 'tetris' : (`clear${Math.min(event.rows.length, 3)}` as SfxName))
        break
      case 'levelChanged':
        out.push('levelUp')
        break
      case 'pieceHeld':
        out.push('hold')
        break
      case 'gameOver':
        out.push('gameOver')
        break
      case 'pieceSpawned':
      case 'statusChanged':
        break
    }
  }
  return out
}

/** Phase-level actions arriving via the dispatch channel (not tick events). */
export type AudioAction = 'start' | 'quitToMenu' | 'pause' | 'resume'

const ACTION_SFX: Readonly<Record<AudioAction, SfxName>> = {
  start: 'start',
  quitToMenu: 'menu',
  pause: 'pauseBlip',
  resume: 'resumeBlip',
}

export interface GameAudio {
  /** Call from user-gesture paths only (onSystemKey / uiAction handlers). */
  unlock(): void
  onTickEvents(events: readonly TickEvent[]): void
  onAction(action: AudioAction): void
  toggleMuted(): boolean
  isMuted(): boolean
  destroy(): void
  readonly counters: AudioCounters
  readonly playedLog: readonly string[]
}

export function createGameAudio(engine: AudioEngine = createAudioEngine()): GameAudio {
  return {
    unlock: () => engine.unlock(),
    onTickEvents: (events) => {
      for (const name of sfxForTickEvents(events)) engine.play(name, SFX[name])
    },
    onAction: (action) => {
      const name = ACTION_SFX[action]
      engine.play(name, SFX[name])
    },
    toggleMuted: () => {
      const next = !engine.isMuted()
      engine.setMuted(next)
      return next
    },
    isMuted: () => engine.isMuted(),
    destroy: () => engine.destroy(),
    counters: engine.counters,
    playedLog: engine.playedLog,
  }
}

export { isMutedInitially }
