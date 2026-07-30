// Event bridge between the Pixi game and the React UI shell.
// The game emits rare events (score, level, game status); React subscribes.
// Never push per-frame state (positions, ticks) through here.

import type { GamePhase } from './core/machine'
import type { GameMode } from './core/modes'
import type { PieceId } from './core/pieces'
import type { RunResult } from './records'

/** Payload for the end-of-game screen (phase 9 CP4): final stats + record. */
export interface GameEnded {
  mode: GameMode
  reason: 'blockOut' | 'lockOut' | 'complete' | 'timeUp'
  result: RunResult
  extra: { piecesPlaced: number; tetrisCount: number; tspinCount: number; maxCombo: number }
  record: { best: RunResult | null; isNew: boolean }
}

export type Listener<T> = (payload: T) => void;

export interface Emitter<Events extends Record<string, unknown>> {
  /** Subscribes and returns an unsubscribe function. */
  on<K extends keyof Events>(event: K, listener: Listener<Events[K]>): () => void;
  off<K extends keyof Events>(event: K, listener: Listener<Events[K]>): void;
  emit<K extends keyof Events>(event: K, payload: Events[K]): void;
}

export function createEmitter<Events extends Record<string, unknown>>(): Emitter<Events> {
  // `never` keeps the map homogeneous; call sites restore the precise payload type.
  const listeners = new Map<keyof Events, Set<Listener<never>>>()

  const off = <K extends keyof Events>(event: K, listener: Listener<Events[K]>): void => {
    listeners.get(event)?.delete(listener)
  }

  const on = <K extends keyof Events>(event: K, listener: Listener<Events[K]>): (() => void) => {
    let set = listeners.get(event)
    if (!set) {
      set = new Set()
      listeners.set(event, set)
    }
    set.add(listener)
    return () => off(event, listener)
  }

  const emit = <K extends keyof Events>(event: K, payload: Events[K]): void => {
    const set = listeners.get(event)
    if (!set) return
    // Iterate over a copy: a listener may unsubscribe (itself or others) during emit.
    for (const listener of [...set]) {
      ;(listener as Listener<Events[K]>)(payload)
    }
  }

  return { on, off, emit }
}

/**
 * Events the game pushes to the React UI (phase 6). All are rare by nature
 * or throttled at the source: phase/queue/hold change a few times a second
 * at most; statsChanged is coalesced in the orchestrator (min interval +
 * force-flush on lock/clear/level-up/phase change) so held soft drop at high
 * gravity cannot re-render React at 60 Hz (CLAUDE.md rule 4).
 */
export interface GameEvents extends Record<string, unknown> {
  phaseChanged: GamePhase
  statsChanged: { score: number; lines: number; level: number; combo: number }
  queueChanged: readonly PieceId[]
  holdChanged: { pieceId: PieceId | null; holdUsed: boolean }
  /** Emitted AFTER React subscribes (init) and on every toggle (phase 7). */
  muteChanged: boolean
  /** Transient T-spin banner (phase 7b): the HUD shows it briefly, then clears. */
  tSpin: { variant: 'mini' | 'full'; lines: number }
  /**
   * Mode timer display value in TICKS (phase 9): Sprint = elapsed, Ultra =
   * remaining. Emitted by the orchestrator ONLY when the displayed tenth of a
   * second changes (≤10 Hz, never per-frame — CLAUDE.md rule 4); the HUD
   * formats it. Not emitted for Marathon (no timer).
   */
  timeChanged: number
  /** Fired once when a game ends (phase 9 CP4): the Game Over screen reads it. */
  gameEnded: GameEnded
  /**
   * The frame guard dropped the CRT post-process after a render error (phase
   * 10, render/frameGuard.ts). Always `true` — the filter is not re-applied
   * this session, so the UI must stop offering the toggle rather than show
   * "On" over effects that are gone.
   */
  crtUnavailable: boolean
  /**
   * The frame threw again after degrading and the render loop was stopped: the
   * game is over for real and the player must be told instead of staring at a
   * frozen well. Payload is the error message shown in the failure panel.
   */
  rendererFailed: string
}

/**
 * Actions the React UI sends INTO the game. 'hold' is a core command proxy
 * (HUD hold-slot tap, SPEC §9.2) routed through the same gated sink as the
 * input adapters; the rest are phase-machine actions.
 */
export type UiAction =
  | 'start'
  | 'pause'
  | 'resume'
  | 'restart'
  | 'quitToMenu'
  | 'hold'
  | 'toggleMute'
  | 'toggleCrt'

export interface UiCommands extends Record<string, unknown> {
  uiAction: UiAction
  /** Menu mode selection (phase 9): the orchestrator stores it; start/restart use it. */
  setMode: GameMode
}

export const commandBridge: Emitter<UiCommands> = createEmitter<UiCommands>()

export const gameBridge: Emitter<GameEvents> = createEmitter<GameEvents>()
