// App-level phase machine (SPEC §10): menu → playing ⇄ paused → gameover →
// (restart) playing. Pure data + pure functions. The render-layer
// orchestrator consults the table before acting on a PhaseAction; the phase
// itself is DERIVED there ('menu' when no session exists, else the session's
// GameStatus) and is never stored separately.

import { isSoftDropStateCommand } from './gameState'
import type { Command, GameStatus } from './gameState'

/** Session statuses plus 'menu' (no session exists): the full UI phase. */
export type GamePhase = 'menu' | GameStatus

export type PhaseAction =
  | 'start'
  | 'pause'
  | 'resume'
  | 'restart'
  | 'quitToMenu'
  | 'gameOver'

export const GAME_PHASES: readonly GamePhase[] = ['menu', 'playing', 'paused', 'gameover']

export const PHASE_ACTIONS: readonly PhaseAction[] = [
  'start',
  'pause',
  'resume',
  'restart',
  'quitToMenu',
  'gameOver',
]

/**
 * The SPEC §10 graph as literal data (machine.test.ts pins an independent
 * transcription). 'gameOver' documents the graph and keeps 'gameover'
 * BFS-reachable, but is never dispatched at runtime: core flips the status
 * inside tickGame and the derived phase follows on its own.
 */
const TRANSITIONS: Readonly<Record<GamePhase, Partial<Record<PhaseAction, GamePhase>>>> = {
  menu: { start: 'playing' },
  playing: { pause: 'paused', gameOver: 'gameover' },
  paused: { resume: 'playing', quitToMenu: 'menu' },
  gameover: { restart: 'playing', quitToMenu: 'menu' },
}

/**
 * Next phase for an action, or null when the action is invalid in `phase`.
 * Null is not an error: user input (keys, UI clicks) may legally arrive in
 * any phase and is silently ignored by the orchestrator.
 */
export function transitionPhase(phase: GamePhase, action: PhaseAction): GamePhase | null {
  return TRANSITIONS[phase][action] ?? null
}

// The soft-drop-is-state predicate lives with the Command vocabulary in
// gameState.ts: tickGame's abort path needs exactly the same rule, and two
// copies of it would be free to drift apart.

/**
 * Gate for the single command sink feeding the tick buffer. One-shots are
 * dropped outside 'playing'; BOTH soft-drop state commands always pass, so
 * the buffer replays the exact press/release sequence on resume and core's
 * softDropping ends up matching the physical key. Dropping either half of
 * the pair desyncs it: On-only through → stuck ×20, Off-only through → a ↓
 * pressed while paused leaves soft drop dead after resume.
 */
export function isCommandAllowed(phase: GamePhase, command: Command): boolean {
  return phase === 'playing' || isSoftDropStateCommand(command)
}

/**
 * Buffer filter for the playing→paused transition. The push gate cannot
 * cover this window: a one-shot pushed while still playing but not yet
 * drained (drains happen only on ticking frames) would sit out the whole
 * pause and fire on the first tick after resume — a hardDrop latched right
 * before a blur autopause must not drop the piece minutes later. Soft-drop
 * state commands stay, in order: their net effect must survive the pause.
 */
export function filterCommandsOnPause(commands: readonly Command[]): Command[] {
  return commands.filter(isSoftDropStateCommand)
}
