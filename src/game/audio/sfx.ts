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
  | 'tspin'
  | 'combo'
  | 'whoosh'
  | 'menuAmbient'
  | 'record'

function osc(ctx: AudioContext, type: OscillatorType, freq: number): OscillatorNode {
  const node = ctx.createOscillator()
  node.type = type
  node.frequency.value = freq
  return node
}

/**
 * Short attack ramp (s). A soft rise from ~0 to peak replaces the old instant
 * `setValueAtTime(gain, t)` onset, which produced a digital click on every
 * voice (worst on square/saw). This is the single biggest polish win and is
 * applied by every helper/voice below.
 */
const ATTACK_S = 0.003

/**
 * Cleanup contract (engine.ts): EVERY OscillatorNode a voice creates MUST be
 * returned in `sources` (the engine start/stops and disconnects exactly those,
 * plus `out`, on the last source's `ended`). Intermediate GainNodes created
 * inside build() are NOT returned, NOT counted by the leak instrumentation,
 * and are garbage-collected once the oscillators + `out` disconnect (the CP2
 * leak gate stays valid — richer voices add only such throwaway gain nodes).
 * All sources are stopped at the same `stopAt`, so it must sit past the point
 * where every envelope has faded to ~0 (else stopping clicks).
 */

/** Short pip: freq→freqTo exponential sweep with an attack + exponential fade. */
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
      out.gain.setValueAtTime(0.0001, t)
      out.gain.linearRampToValueAtTime(gain, t + ATTACK_S)
      out.gain.exponentialRampToValueAtTime(0.001, t + dur)
      return { sources: [o], stopAt: t + dur + 0.02 }
    },
  }
}

/**
 * Melodic arpeggio: one lead oscillator stepping through `freqs` with a soft
 * octave-up shimmer layer (unless `octave: false`) and per-note articulation
 * (a small dip-then-reattack at each step) so the notes speak instead of
 * smearing into one continuous tone. Used by the clears / level-up / start /
 * menu family so they share one instrument.
 */
function arp(
  cls: VoiceSpec['class'],
  type: OscillatorType,
  freqs: number[],
  noteDur: number,
  gain: number,
  opts: { octave?: boolean; tail?: number } = {},
): VoiceSpec {
  const octave = opts.octave ?? true
  const tail = opts.tail ?? 0.12
  return {
    class: cls,
    build(ctx, out) {
      const t = ctx.currentTime
      const total = freqs.length * noteDur
      const sources: OscillatorNode[] = []
      if (octave) {
        const high = osc(ctx, type, freqs[0] * 2)
        const highGain = ctx.createGain()
        highGain.gain.value = 0.2 // shimmer sits under the lead; enveloped by out.gain
        high.connect(highGain)
        highGain.connect(out)
        freqs.forEach((f, i) => high.frequency.setValueAtTime(f * 2, t + i * noteDur))
        sources.push(high)
      }
      const lead = osc(ctx, type, freqs[0])
      lead.connect(out)
      freqs.forEach((f, i) => {
        const nt = t + i * noteDur
        lead.frequency.setValueAtTime(f, nt)
        if (i === 0) {
          out.gain.setValueAtTime(0.0001, nt)
          out.gain.linearRampToValueAtTime(gain, nt + ATTACK_S)
        } else {
          out.gain.linearRampToValueAtTime(gain * 0.55, nt) // dip into the note…
          out.gain.linearRampToValueAtTime(gain, nt + ATTACK_S) // …then re-attack
        }
      })
      out.gain.setValueAtTime(gain, t + total - noteDur * 0.3)
      out.gain.exponentialRampToValueAtTime(0.001, t + total + tail)
      sources.push(lead)
      return { sources, stopAt: t + total + tail + 0.02 }
    },
  }
}

// Scale reference (C major, Hz): A3 220 · C4 261.6 · D4 293.7 · E4 329.6 ·
// F4 349.2 · G4 392 · A4 440 · C5 523.3 · E5 659.3 · G5 784 · C6 1046.5 ·
// G6 1568. The musical voices share this so they read as one instrument.
/** Rising C-major-pentatonic ladder for the combo ping — pitch climbs with the chain. */
const COMBO_LADDER = [523.3, 587.3, 659.3, 784.0, 880.0, 1046.5, 1174.7, 1318.5]

/**
 * Combo ping frequency (pure): rises with the chain length, clamped to the
 * ladder [count 1 .. ladder length]. Unit-tested — the escalation math is the
 * one testable part of the combo voice (the envelope itself is browser-verified).
 */
export function comboFreq(count: number): number {
  return COMBO_LADDER[Math.min(Math.max(count, 1), COMBO_LADDER.length) - 1]
}

/**
 * A short bright combo ping (phase 7b CP3); its pitch RISES with the chain
 * length. The SFX table holds combo 1; the orchestrator overrides the voice
 * with comboVoice(count) at play time.
 */
export function comboVoice(count: number): VoiceSpec {
  const freq = comboFreq(count)
  return blip('jingle', 'triangle', freq, freq * 1.5, 0.09, 0.34)
}

export const SFX: Readonly<Record<SfxName, VoiceSpec>> = {
  // --- fx: short, per-name throttled; kept quiet because they repeat ---
  move: blip('fx', 'triangle', 205, 172, 0.028, 0.14),
  rotate: blip('fx', 'triangle', 360, 470, 0.042, 0.2),
  softDrop: blip('fx', 'sine', 150, 132, 0.03, 0.12),
  // A soft "tok" seat (not the old buzzy square): a fast pitch-drop body plus a
  // tiny high transient for definition. Plays on every piece → mild, low-fatigue.
  lock: {
    class: 'fx',
    build(ctx, out) {
      const t = ctx.currentTime
      const body = osc(ctx, 'triangle', 220)
      body.frequency.exponentialRampToValueAtTime(110, t + 0.045)
      body.connect(out)
      out.gain.setValueAtTime(0.0001, t)
      out.gain.linearRampToValueAtTime(0.24, t + 0.002)
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.05)
      const tick = osc(ctx, 'sine', 1180)
      const tickGain = ctx.createGain()
      tickGain.gain.setValueAtTime(0.0001, t)
      tickGain.gain.linearRampToValueAtTime(0.1, t + 0.001)
      tickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.018)
      tick.connect(tickGain)
      tickGain.connect(out)
      return { sources: [tick, body], stopAt: t + 0.07 }
    },
  },

  // Line clears: rising major arpeggios; pitch, brightness and level grow with
  // the count so more lines reads as a bigger reward.
  clear1: arp('jingle', 'triangle', [392.0, 523.3], 0.075, 0.34), // G4 C5
  clear2: arp('jingle', 'triangle', [523.3, 659.3, 784.0], 0.075, 0.4), // C5 E5 G5
  clear3: arp('jingle', 'triangle', [659.3, 784.0, 1046.5], 0.075, 0.44), // E5 G5 C6

  // Tetris: the signature — a full ascending C-major arpeggio with a detuned
  // saw shimmer and a high "shine" sweep on top; brightest, loudest, longest.
  tetris: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const seq = [523.3, 659.3, 784.0, 1046.5] // C5 E5 G5 C6
      const nd = 0.085
      const total = seq.length * nd
      // lead + detuned-saw shimmer share a leadGain (the arp envelope); the
      // shine has its OWN gain so the lead's release doesn't cut it short.
      const leadGain = ctx.createGain()
      leadGain.connect(out)
      const lead = osc(ctx, 'triangle', seq[0])
      lead.connect(leadGain)
      const shimmer = osc(ctx, 'sawtooth', seq[0])
      shimmer.detune.value = 8
      const shimmerGain = ctx.createGain()
      shimmerGain.gain.value = 0.35
      shimmer.connect(shimmerGain)
      shimmerGain.connect(leadGain)
      seq.forEach((f, i) => {
        const nt = t + i * nd
        lead.frequency.setValueAtTime(f, nt)
        shimmer.frequency.setValueAtTime(f, nt)
        if (i === 0) {
          leadGain.gain.setValueAtTime(0.0001, nt)
          leadGain.gain.linearRampToValueAtTime(0.5, nt + ATTACK_S)
        } else {
          leadGain.gain.linearRampToValueAtTime(0.28, nt)
          leadGain.gain.linearRampToValueAtTime(0.5, nt + ATTACK_S)
        }
      })
      leadGain.gain.setValueAtTime(0.5, t + total - nd * 0.3)
      leadGain.gain.exponentialRampToValueAtTime(0.001, t + total + 0.22)
      const shine = osc(ctx, 'triangle', 1046.5)
      shine.frequency.setValueAtTime(1046.5, t + total)
      shine.frequency.exponentialRampToValueAtTime(1568.0, t + total + 0.18)
      const shineGain = ctx.createGain()
      shineGain.gain.setValueAtTime(0.0001, t)
      shineGain.gain.setValueAtTime(0.0001, t + total)
      shineGain.gain.linearRampToValueAtTime(0.16, t + total + 0.03)
      shineGain.gain.exponentialRampToValueAtTime(0.001, t + total + 0.24)
      shine.connect(shineGain)
      shineGain.connect(out)
      return { sources: [lead, shimmer, shine], stopAt: t + total + 0.28 }
    },
  },

  // Level up: a stepwise rising run G4→G5 with the octave shimmer and a longer
  // tail — an "arrival", distinct in contour from the fast Tetris arpeggio.
  levelUp: arp('jingle', 'triangle', [392.0, 523.3, 659.3, 784.0], 0.09, 0.42, { tail: 0.2 }),

  // Hold: a neutral two-way "flip" (down then slightly up), non-melodic so it
  // never reads as a clear/reward.
  hold: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const o = osc(ctx, 'sine', 470)
      o.frequency.setValueAtTime(470, t)
      o.frequency.exponentialRampToValueAtTime(358, t + 0.045)
      o.frequency.exponentialRampToValueAtTime(430, t + 0.09)
      o.connect(out)
      out.gain.setValueAtTime(0.0001, t)
      out.gain.linearRampToValueAtTime(0.26, t + 0.003)
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.1)
      return { sources: [o], stopAt: t + 0.12 }
    },
  },

  // Hard drop: a weighty slam — a deep sine body (the weight) plus a short
  // bright impact transient, low in the mix. Body over squeal.
  hardDrop: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const thump = osc(ctx, 'sine', 120)
      thump.frequency.exponentialRampToValueAtTime(42, t + 0.14)
      thump.connect(out)
      out.gain.setValueAtTime(0.0001, t)
      out.gain.linearRampToValueAtTime(0.55, t + 0.002) // phase 8 CP2: heavier weight
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.16)
      const impact = osc(ctx, 'triangle', 300)
      impact.frequency.exponentialRampToValueAtTime(90, t + 0.06)
      const impactGain = ctx.createGain()
      impactGain.gain.setValueAtTime(0.0001, t)
      impactGain.gain.linearRampToValueAtTime(0.26, t + 0.002)
      impactGain.gain.exponentialRampToValueAtTime(0.001, t + 0.07)
      impact.connect(impactGain)
      impactGain.connect(out)
      return { sources: [impact, thump], stopAt: t + 0.18 }
    },
  },

  // Game over: a slow descending minor arpeggio A4→A3 with a sine octave-below
  // body and a gentle vibrato, long soft fade — closure.
  gameOver: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const seq = [440.0, 349.2, 293.7, 220.0] // A4 F4 D4 A3
      const nd = 0.2
      const total = seq.length * nd
      const lead = osc(ctx, 'triangle', seq[0])
      lead.connect(out)
      const body = osc(ctx, 'sine', seq[0] / 2)
      const bodyGain = ctx.createGain()
      bodyGain.gain.value = 0.4
      body.connect(bodyGain)
      bodyGain.connect(out)
      seq.forEach((f, i) => {
        const nt = t + i * nd
        lead.frequency.setValueAtTime(f, nt)
        body.frequency.setValueAtTime(f / 2, nt)
      })
      out.gain.setValueAtTime(0.0001, t)
      out.gain.linearRampToValueAtTime(0.4, t + 0.006)
      out.gain.setValueAtTime(0.4, t + total - nd * 0.5)
      out.gain.exponentialRampToValueAtTime(0.001, t + total + 0.12)
      const vib = osc(ctx, 'sine', 5)
      const vibGain = ctx.createGain()
      vibGain.gain.value = 5
      vib.connect(vibGain)
      vibGain.connect(lead.frequency)
      return { sources: [vib, body, lead], stopAt: t + total + 0.16 }
    },
  },

  // Phase jingles — same instrument family, each a short functional gesture.
  start: arp('jingle', 'triangle', [523.3, 659.3, 784.0, 1046.5], 0.1, 0.4), // rising welcome
  menu: arp('jingle', 'triangle', [659.3, 523.3], 0.11, 0.3, { octave: false }), // descending "home"
  pauseBlip: blip('jingle', 'sine', 620, 440, 0.08, 0.26),
  resumeBlip: blip('jingle', 'sine', 440, 620, 0.08, 0.26),

  // T-spin (SPEC §12): a bright, recognisable reward — leaps by fifths/octaves,
  // higher and punchier than a line clear, in the same C-major family.
  tspin: arp('jingle', 'triangle', [523.3, 784.0, 1046.5, 1318.5], 0.06, 0.46), // C5 G5 C6 E6
  // Combo: static entry is chain length 1; the orchestrator escalates the pitch.
  combo: comboVoice(1),

  // Phase 8 CP3 — menu/first-10s voices, gated behind the first user gesture.
  // Whoosh: a soft rising "swish" layered UNDER the big menu↔game jingles (a
  // physical sense of movement between screens). Two detuned triangles sweep up
  // together; quick attack, fast fade. Low in the mix so the jingle still leads.
  whoosh: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const dur = 0.19
      const a = osc(ctx, 'triangle', 200)
      a.frequency.exponentialRampToValueAtTime(1250, t + dur)
      const b = osc(ctx, 'triangle', 200)
      b.detune.value = -16
      b.frequency.exponentialRampToValueAtTime(1250, t + dur)
      a.connect(out)
      b.connect(out)
      out.gain.setValueAtTime(0.0001, t)
      out.gain.linearRampToValueAtTime(0.13, t + 0.02)
      out.gain.exponentialRampToValueAtTime(0.001, t + dur)
      return { sources: [a, b], stopAt: t + dur + 0.02 }
    },
  },

  // New-record fanfare (phase 9): a triumphant rising C-major run (C5→E6) with a
  // detuned-saw shimmer and a high sparkle, held bright on the top note with a
  // long tail — the loudest/most celebratory of the C-major family, distinct
  // from the fast Tetris arpeggio. Jingle class (bypasses the fx limiter). All
  // oscillators are returned in `sources`; the two gain nodes are throwaway, so
  // the leak instrumentation stays balanced (created === disposed).
  record: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const seq = [523.3, 659.3, 784.0, 1046.5, 1318.5] // C5 E5 G5 C6 E6
      const nd = 0.09
      const total = seq.length * nd
      const lead = osc(ctx, 'triangle', seq[0])
      lead.connect(out)
      const shimmer = osc(ctx, 'sawtooth', seq[0])
      shimmer.detune.value = 10
      const shimmerGain = ctx.createGain()
      shimmerGain.gain.value = 0.28
      shimmer.connect(shimmerGain)
      shimmerGain.connect(out)
      seq.forEach((f, i) => {
        const nt = t + i * nd
        lead.frequency.setValueAtTime(f, nt)
        shimmer.frequency.setValueAtTime(f, nt)
        if (i === 0) {
          out.gain.setValueAtTime(0.0001, nt)
          out.gain.linearRampToValueAtTime(0.5, nt + ATTACK_S)
        } else {
          out.gain.linearRampToValueAtTime(0.32, nt)
          out.gain.linearRampToValueAtTime(0.5, nt + ATTACK_S)
        }
      })
      // Hold the top note bright, then a long triumphant fade.
      lead.frequency.setValueAtTime(1318.5, t + total)
      shimmer.frequency.setValueAtTime(1318.5, t + total)
      out.gain.setValueAtTime(0.5, t + total + 0.22)
      out.gain.exponentialRampToValueAtTime(0.001, t + total + 0.6)
      // A high sparkle over the sustained top. Pin the gain to silence at t
      // FIRST: a GainNode's gain defaults to 1.0 and holds it until the first
      // scheduled event, so without this the G6 would blare at full gain across
      // the whole arpeggio instead of only over the sustained top (same fix the
      // tetris 'shine' voice already has).
      const spark = osc(ctx, 'triangle', 1568.0) // G6
      const sparkGain = ctx.createGain()
      sparkGain.gain.setValueAtTime(0.0001, t)
      sparkGain.gain.setValueAtTime(0.0001, t + total)
      sparkGain.gain.linearRampToValueAtTime(0.18, t + total + 0.05)
      sparkGain.gain.exponentialRampToValueAtTime(0.001, t + total + 0.5)
      spark.connect(sparkGain)
      sparkGain.connect(out)
      return { sources: [lead, shimmer, spark], stopAt: t + total + 0.65 }
    },
  },

  // Menu ambient: a calm C-major synth pad (root + fifth + octave) with a slow
  // swell and a gentle detune drift — an 80s "attract" bed. The orchestrator
  // RE-TRIGGERS it on a timer while in the menu, but only after unlock: each
  // instance is a self-terminating one-shot (like every other voice), so the
  // leak gate stays valid and nothing plays before the first gesture.
  menuAmbient: {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const dur = 5.5
      const root = osc(ctx, 'sine', 130.8) // C3
      root.connect(out)
      const fifth = osc(ctx, 'sine', 196.0) // G3
      const fifthGain = ctx.createGain()
      fifthGain.gain.value = 0.5
      fifth.connect(fifthGain)
      fifthGain.connect(out)
      const oct = osc(ctx, 'triangle', 261.6) // C4
      const octGain = ctx.createGain()
      octGain.gain.value = 0.3
      oct.connect(octGain)
      octGain.connect(out)
      // Slow swell in, long hold, slow release — a very low, non-fatiguing bed.
      out.gain.setValueAtTime(0.0001, t)
      out.gain.linearRampToValueAtTime(0.07, t + 1.2)
      out.gain.setValueAtTime(0.07, t + dur - 1.4)
      out.gain.exponentialRampToValueAtTime(0.0008, t + dur)
      // A slow LFO wobbles the octave's detune for a living, warm pad.
      const drift = osc(ctx, 'sine', 0.12)
      const driftGain = ctx.createGain()
      driftGain.gain.value = 3
      drift.connect(driftGain)
      driftGain.connect(oct.detune)
      return { sources: [drift, root, fifth, oct], stopAt: t + dur + 0.05 }
    },
  },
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
  // A T-spin (SPEC §12) plays its own bright jingle instead of the normal clear
  // melody — the tspin sound REPLACES clearN/tetris in the same batch.
  const tSpinInBatch = events.some((e) => e.type === 'tSpin')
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
        if (!tSpinInBatch) {
          out.push(event.tetris ? 'tetris' : (`clear${Math.min(event.rows.length, 3)}` as SfxName))
        }
        break
      case 'levelChanged':
        out.push('levelUp')
        break
      case 'pieceHeld':
        out.push('hold')
        break
      case 'tSpin':
        out.push('tspin')
        break
      case 'combo':
        out.push('combo')
        break
      case 'gameOver':
        // Phase 9: the sad descending minor is for a TOP-OUT only. A mode
        // success (Sprint 40 / Ultra time-up) gets a finish/record cue from the
        // orchestrator instead — the "you lost" jingle would feel wrong on a win.
        if (event.reason === 'blockOut' || event.reason === 'lockOut') out.push('gameOver')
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

/**
 * The big screen changes (menu↔game) get a whoosh layered under their jingle;
 * the minor pause/resume blips do not (phase 8 CP3). Reachable only post-unlock,
 * same as every ACTION_SFX voice.
 */
const TRANSITION_WHOOSH: ReadonlySet<AudioAction> = new Set(['start', 'quitToMenu'])

export interface GameAudio {
  /** Call from user-gesture paths only (onSystemKey / uiAction handlers). */
  unlock(): void
  onTickEvents(events: readonly TickEvent[]): void
  onAction(action: AudioAction): void
  /** Fire one menu-ambient pad instance (orchestrator re-triggers on a timer). */
  playAmbient(): void
  /** New-record fanfare (phase 9), played on a fresh personal best. */
  playRecord(): void
  /** A bright "finish" cue for a mode success without a new record (reuses levelUp). */
  playFinish(): void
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
      // Combo escalates its pitch with the chain length (phase 7b CP3): the
      // pure mapping yields the 'combo' name, the count picks the voice.
      const comboEvent = events.find((e) => e.type === 'combo')
      for (const name of sfxForTickEvents(events)) {
        if (name === 'combo' && comboEvent !== undefined) {
          engine.play('combo', comboVoice(comboEvent.count))
        } else {
          engine.play(name, SFX[name])
        }
      }
    },
    onAction: (action) => {
      // Whoosh first so it sits UNDER the jingle's onset (phase 8 CP3).
      if (TRANSITION_WHOOSH.has(action)) engine.play('whoosh', SFX.whoosh)
      const name = ACTION_SFX[action]
      engine.play(name, SFX[name])
    },
    playAmbient: () => engine.play('menuAmbient', SFX.menuAmbient),
    playRecord: () => engine.play('record', SFX.record),
    playFinish: () => engine.play('levelUp', SFX.levelUp), // reuse: a bright arrival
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
