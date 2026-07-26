// Synthesized SFX via Web Audio — no audio assets (SPEC §11; engine ported
// from pacman). The AudioContext is created/resumed ONLY from unlock(),
// which callers invoke from user-gesture handlers — until then this module
// touches no WebAudio API at all (StrictMode invariant: a twin instance that
// never unlocks leaves nothing to leak or close).
//
// Every voice is built from short-lived nodes with a scheduled stop() and a
// guaranteed disconnect() of the whole subgraph on 'ended' — the graph must
// not grow (leak counters below instrument that invariant; the CP2 gate
// asserts created === disposed && active === 0 at rest, with numbers).
//
// Voice classes (reviewed plan): 'fx' (move/rotate/softDrop/lock) are
// per-name throttled AND capped — a soft-drop flood may drop ITS OWN blips;
// 'jingle' (clears/Tetris/levelUp/gameOver/...) always plays, so the flood
// can never swallow the Tetris jingle (the reference's drop-newest limiter
// sacrificed exactly the wrong voices).

const MASTER_GAIN = 0.18
/** Concurrent cap for throttled fx voices only; jingles bypass it. */
const MAX_FX_VOICES = 6
/** Min interval between two fx voices of the SAME name (anti-machine-gun). */
const FX_MIN_INTERVAL_S = 0.035
const MUTE_STORAGE_KEY = 'tetris-muted'

export type VoiceClass = 'fx' | 'jingle'

export interface VoiceSpec {
  class: VoiceClass
  /** Builds the voice subgraph into `out`; the LAST source must be the longest. */
  build(ctx: AudioContext, out: GainNode): { sources: OscillatorNode[]; stopAt: number }
}

/** Leak instrumentation: WebAudio NODES (sources + envelope gain per voice). */
export interface AudioCounters {
  created: number
  disposed: number
  active: number
}

export interface AudioEngine {
  /** Call from a user-gesture handler ONLY; creates/resumes the context. */
  unlock(): void
  play(name: string, spec: VoiceSpec): void
  setMuted(muted: boolean): void
  isMuted(): boolean
  destroy(): void
  readonly counters: AudioCounters
  /** Last played SFX names (ring, newest last) — dev verification only. */
  readonly playedLog: readonly string[]
}

export function isMutedInitially(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function createAudioEngine(): AudioEngine {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  /** Web Audio could not be created here — every voice becomes a no-op, the game plays on. */
  let unavailable = false
  let muted = isMutedInitially()
  let activeFxVoices = 0
  const lastPlayedAt = new Map<string, number>()
  const counters: AudioCounters = { created: 0, disposed: 0, active: 0 }
  const playedLog: string[] = []

  const unlock = (): void => {
    if (unavailable) return
    if (!ctx) {
      try {
        ctx = new AudioContext()
        master = ctx.createGain()
        master.gain.value = muted ? 0 : MASTER_GAIN
        master.connect(ctx.destination)
      } catch {
        // No Web Audio here: a missing constructor (old WebViews), Web Audio
        // disabled by policy or an extension, no output device. Sound is a
        // nice-to-have and MUST NOT take the game with it — unlock() is the
        // FIRST statement of both the uiAction and the system-key handlers, and
        // the bridge does not guard its listeners, so a throw escaping here
        // would stop dispatch() from ever running: Play, Enter, pause, restart
        // and mute would all be silently dead while the menu still rendered.
        unavailable = true
        ctx = null
        master = null
        return
      }
    }
    // Not merely 'suspended': WebKit parks the context in the non-standard
    // 'interrupted' state on a phone call / Siri / app switch, and play()'s
    // `state !== 'running'` gate then drops every voice for the rest of the
    // session — silent game, mute button still reading "on". Resuming on
    // anything that is not 'running' covers both states (and any future one).
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  }

  const setMuted = (value: boolean): void => {
    muted = value
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, value ? '1' : '0')
    } catch {
      // storage unavailable: mute still applies for this session
    }
    if (master && ctx) master.gain.setValueAtTime(value ? 0 : MASTER_GAIN, ctx.currentTime)
  }

  const play = (name: string, spec: VoiceSpec): void => {
    if (!ctx || !master || ctx.state !== 'running' || muted) return
    if (spec.class === 'fx') {
      if (activeFxVoices >= MAX_FX_VOICES) return // cap: fx floods drop their own
      const last = lastPlayedAt.get(name)
      if (last !== undefined && ctx.currentTime - last < FX_MIN_INTERVAL_S) return
      activeFxVoices++
    }
    lastPlayedAt.set(name, ctx.currentTime)
    playedLog.push(name)
    if (playedLog.length > 64) playedLog.shift()

    const out = ctx.createGain()
    out.connect(master)
    const { sources, stopAt } = spec.build(ctx, out)
    counters.created += sources.length + 1 // sources + envelope gain
    counters.active += sources.length + 1
    for (const source of sources) {
      source.start()
      source.stop(stopAt)
    }
    const isFx = spec.class === 'fx'
    sources[sources.length - 1].onended = () => {
      for (const source of sources) source.disconnect()
      out.disconnect()
      counters.disposed += sources.length + 1
      counters.active -= sources.length + 1
      if (isFx) activeFxVoices--
    }
  }

  const destroy = (): void => {
    if (ctx) void ctx.close()
    ctx = null
    master = null
  }

  return {
    unlock,
    play,
    setMuted,
    isMuted: () => muted,
    destroy,
    counters,
    playedLog,
  }
}
