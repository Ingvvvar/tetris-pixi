// Event bridge between the Pixi game and the React UI shell.
// The game emits rare events (score, level, game status); React subscribes.
// Never push per-frame state (positions, ticks) through here.

import type { GameStatus } from './core/gameState'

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

/** Events the game pushes to the React UI. Extended in later phases. */
export interface GameEvents extends Record<string, unknown> {
  statusChanged: GameStatus
}

/** Commands the React UI sends INTO the game. Extended in later phases. */
export type GameCommand = 'start'

export interface UiCommands extends Record<string, unknown> {
  command: GameCommand
}

export const commandBridge: Emitter<UiCommands> = createEmitter<UiCommands>()

export const gameBridge: Emitter<GameEvents> = createEmitter<GameEvents>()
