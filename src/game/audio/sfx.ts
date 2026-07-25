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

/**
 * One tier of the line-clear reward ladder (see the table above `clear1` in the
 * SFX map). Every field is a gradation AXIS — a bigger clear is not just higher,
 * it is longer, faster, louder, denser, brighter and ends differently.
 */
interface ClearTier {
  /** Rising C-major line for the lead; each tier carries the SAME line further. */
  seq: number[]
  /** Seconds per step — the run ACCELERATES as the reward grows. */
  noteDur: number
  /** Lead peak. Layer levels below are relative to it (they ride one bus). */
  gain: number
  /** Octave-up triangle shimmer, tracks the line. */
  octave: number
  /** Sine an octave BELOW the lead — harmonic body (tiers 2+). */
  body?: number
  /** Detuned sawtooth doubling the lead — the brightness axis (tiers 3+). */
  edge?: number
  /** Detune (cents) per saw voice; two entries = a chorus (Tetris). */
  edgeDetunes?: number[]
  /** Sustain held on the final note before the run's release. */
  hold: number
  /** Release length of the run. */
  tail: number
  /** High sweep launched off the last note — the "shine" (tiers 3+). */
  shine?: { from: number; to: number; sweep: number; level: number; rise: number; fall: number }
  /** Sustained C-major resolve chord under the tail — Tetris only. */
  chord?: { freqs: number[]; levels: number[]; level: number; hold: number; tail: number }
  /** High bell ringing over the resolve — Tetris only. */
  sparkle?: { freq: number; level: number; rise: number; fall: number }
}

/**
 * Builds one clear tier. All tiers come out of THIS function, so they are
 * literally one instrument: same triangle lead, same C-major line, same
 * dip-then-reattack articulation, same `ATTACK_S` onset — only the axes in
 * `ClearTier` differ.
 *
 * Graph: every layer that tracks the melody shares one `arpBus` (the stepped
 * envelope); the shine / sparkle / resolve chord hang off `out` through their
 * OWN gains, so the run's release cannot cut their tails short. Engine
 * contract: every oscillator is returned in `sources` and the LONGEST-lived one
 * is LAST (the resolve chord when present, otherwise the lead); the inner gain
 * nodes are throwaway and are not counted by the leak instrumentation.
 */
function clearVoice(tier: ClearTier): VoiceSpec {
  const { seq, noteDur, gain } = tier
  return {
    class: 'jingle',
    build(ctx, out) {
      const t = ctx.currentTime
      const total = seq.length * noteDur
      const land = t + total // the run's last note ends here; the tail lands on it
      const sources: OscillatorNode[] = []
      const late: OscillatorNode[] = [] // longest-lived, appended last

      const arpBus = ctx.createGain()
      arpBus.connect(out)
      const lead = osc(ctx, 'triangle', seq[0])
      lead.connect(arpBus)

      // Layers that TRACK the line (ratio × the current note).
      const tracking: Array<{ node: OscillatorNode; ratio: number }> = []
      const addLayer = (node: OscillatorNode, level: number, ratio: number): void => {
        const g = ctx.createGain()
        g.gain.value = level
        node.connect(g)
        g.connect(arpBus)
        tracking.push({ node, ratio })
        sources.push(node)
      }
      addLayer(osc(ctx, 'triangle', seq[0] * 2), tier.octave, 2)
      if (tier.body !== undefined) addLayer(osc(ctx, 'sine', seq[0] / 2), tier.body, 0.5)
      if (tier.edge !== undefined) {
        const detunes = tier.edgeDetunes ?? [9]
        for (const cents of detunes) {
          const saw = osc(ctx, 'sawtooth', seq[0])
          saw.detune.value = cents
          addLayer(saw, tier.edge / detunes.length, 1)
        }
      }

      // Step the line; each note dips then re-attacks so the notes SPEAK
      // instead of smearing into one glide (same articulation as `arp`).
      seq.forEach((f, i) => {
        const nt = t + i * noteDur
        lead.frequency.setValueAtTime(f, nt)
        for (const layer of tracking) layer.node.frequency.setValueAtTime(f * layer.ratio, nt)
        if (i === 0) {
          arpBus.gain.setValueAtTime(0.0001, nt)
          arpBus.gain.linearRampToValueAtTime(gain, nt + ATTACK_S)
        } else {
          arpBus.gain.linearRampToValueAtTime(gain * 0.55, nt)
          arpBus.gain.linearRampToValueAtTime(gain, nt + ATTACK_S)
        }
      })
      arpBus.gain.setValueAtTime(gain, land + tier.hold)
      let endAt = land + tier.hold + tier.tail
      arpBus.gain.exponentialRampToValueAtTime(0.001, endAt)

      /**
       * A bright layer that starts AT the landing with its own envelope. The
       * gain is pinned to silence at `t` first: a fresh GainNode sits at 1.0
       * until its first scheduled event, so without the pin the layer would
       * blare at full level across the whole run (the phase-9 `record` bug).
       */
      const overlay = (node: OscillatorNode, level: number, rise: number, fall: number): number => {
        const g = ctx.createGain()
        g.gain.setValueAtTime(0.0001, t)
        g.gain.setValueAtTime(0.0001, land)
        g.gain.linearRampToValueAtTime(level, land + rise)
        g.gain.exponentialRampToValueAtTime(0.001, land + rise + fall)
        node.connect(g)
        g.connect(out)
        sources.push(node)
        return land + rise + fall
      }

      if (tier.shine) {
        const s = tier.shine
        const shine = osc(ctx, 'triangle', s.from)
        shine.frequency.setValueAtTime(s.from, land)
        shine.frequency.exponentialRampToValueAtTime(s.to, land + s.sweep)
        endAt = Math.max(endAt, overlay(shine, s.level, s.rise, s.fall))
      }
      if (tier.sparkle) {
        const sp = tier.sparkle
        endAt = Math.max(endAt, overlay(osc(ctx, 'triangle', sp.freq), sp.level, sp.rise, sp.fall))
      }
      if (tier.chord) {
        // The resolve: the run climbs away, then SETTLES onto a held C-major
        // triad. No other tier ends on sustained harmony — this is what makes
        // a Tetris read as an arrival rather than "clear3, but higher".
        const c = tier.chord
        const chordBus = ctx.createGain()
        chordBus.gain.setValueAtTime(0.0001, t)
        chordBus.gain.setValueAtTime(0.0001, Math.max(t, land - 0.01))
        chordBus.gain.linearRampToValueAtTime(c.level, land + 0.03)
        chordBus.gain.setValueAtTime(c.level, land + c.hold)
        chordBus.gain.exponentialRampToValueAtTime(0.001, land + c.hold + c.tail)
        chordBus.connect(out)
        c.freqs.forEach((f, i) => {
          const node = osc(ctx, i === 0 ? 'triangle' : 'sine', f)
          const g = ctx.createGain()
          g.gain.value = c.levels[i]
          node.connect(g)
          g.connect(chordBus)
          late.push(node)
        })
        endAt = Math.max(endAt, land + c.hold + c.tail)
      }

      sources.push(lead, ...late)
      return { sources, stopAt: endAt + 0.03 }
    },
  }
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

  // ── Line-clear reward ladder (1 / 2 / 3 / 4 lines) ──────────────────────
  // Acceptance said the old tiers were "almost the same sound": they differed
  // mainly in PITCH (a rising arpeggio started higher), and pitch alone does
  // not read as "bigger reward" blind. So all four tiers now step on SEVEN
  // axes at once, and they all come out of one `clearVoice` builder — same
  // instrument, same C-major line, each tier carrying that line FURTHER:
  //
  //   tier    notes  line             step    lead  layers            length
  //   clear1  2      G4 C5            0.082   0.30  lead + octave     ~0.37 s
  //   clear2  3      …  E5            0.075   0.36  + sine body       ~0.54 s
  //   clear3  5      …  G5 C6         0.068   0.42  + saw edge/shine  ~0.75 s
  //   tetris  7      …  E6 G6         0.062   0.46  + saw chorus,
  //                                                 sparkle, held
  //                                                 C-major resolve   ~1.23 s
  //
  // Levels are peak-summed against the untouched reward voices so the clears
  // never shout them down: clear3 (≈0.54 rms) stays just under tspin (0.47
  // lead + shimmer), and the Tetris climax (≈0.51 rms) stays just under the
  // record fanfare (≈0.53) — the personal best remains the loudest moment.
  clear1: clearVoice({
    // A modest, unhurried "up" — two notes and a soft bell tail. Small, but
    // it is a MELODY with a ringing top note, not a blip.
    seq: [392.0, 523.3], // G4 C5
    noteDur: 0.082,
    gain: 0.3,
    octave: 0.16,
    hold: 0.05,
    tail: 0.16,
  }),
  clear2: clearVoice({
    // The same opening, carried one step further onto E5, with an octave-below
    // sine body: audibly fuller harmony, half again as long, and louder.
    seq: [392.0, 523.3, 659.3], // G4 C5 E5
    noteDur: 0.075,
    gain: 0.36,
    octave: 0.2,
    body: 0.2,
    hold: 0.08,
    tail: 0.23,
  }),
  clear3: clearVoice({
    // A proper RUN: five notes up to C6, faster, with a detuned saw edge (the
    // first bright timbre in the ladder) and a shine sweep off the top note.
    seq: [392.0, 523.3, 659.3, 784.0, 1046.5], // G4 C5 E5 G5 C6
    noteDur: 0.068,
    gain: 0.42,
    octave: 0.22,
    body: 0.2,
    edge: 0.18,
    hold: 0.11,
    tail: 0.3,
    shine: { from: 1046.5, to: 1568.0, sweep: 0.16, level: 0.13, rise: 0.04, fall: 0.3 },
  }),
  tetris: clearVoice({
    // The signature. The line keeps climbing a full octave past clear3 (two
    // octaves total, seven notes, the fastest step), on the widest timbre (saw
    // CHORUS ±11 cents) — and then, uniquely, it LANDS: the run releases onto
    // a sustained C-major triad with a high sparkle over it and a long fade.
    // Nothing else in the game ends on held harmony, so the step over clear3
    // is structural, not just louder/higher.
    seq: [392.0, 523.3, 659.3, 784.0, 1046.5, 1318.5, 1568.0], // G4 C5 E5 G5 C6 E6 G6
    noteDur: 0.062,
    gain: 0.46,
    octave: 0.24,
    body: 0.22,
    edge: 0.34,
    edgeDetunes: [-11, 11],
    hold: 0, // no sustain on the run — the resolve chord takes over instead
    tail: 0.24,
    shine: { from: 1046.5, to: 2093.0, sweep: 0.2, level: 0.15, rise: 0.05, fall: 0.3 },
    chord: {
      freqs: [523.3, 659.3, 784.0], // C5 E5 G5 — the tonic, an octave under the top
      levels: [0.4, 0.32, 0.28],
      level: 0.75,
      hold: 0.34,
      tail: 0.46,
    },
    sparkle: { freq: 1568.0, level: 0.1, rise: 0.08, fall: 0.64 }, // G6 bell over the resolve
  }),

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
