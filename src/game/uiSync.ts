// Pure snapshot/diff between the mutable core state and the React UI
// (phase 6). Unit-tested (project boundary: pure cores get unit tests even
// outside core/). Core mutates game.queue IN PLACE (fillQueue shift/push),
// so the snapshot must COPY it — a kept live reference would compare equal
// to itself forever and freeze the HUD previews after the first emission.

import type { GameState } from './core/gameState'
import type { GamePhase } from './core/machine'
import type { PieceId } from './core/pieces'

export interface UiSnapshot {
  phase: GamePhase
  score: number
  lines: number
  level: number
  /** Combo counter (SPEC §7): −1 outside a chain; the HUD shows it when ≥ 1. */
  combo: number
  /** A fresh copy — never the live core array. */
  queue: readonly PieceId[]
  holdPieceId: PieceId | null
  holdUsed: boolean
}

/** What the menu shows before any session exists (and after quitToMenu). */
const MENU_SNAPSHOT: UiSnapshot = {
  phase: 'menu',
  score: 0,
  lines: 0,
  level: 1,
  combo: -1,
  queue: [],
  holdPieceId: null,
  holdUsed: false,
}

export function buildSnapshot(session: GameState | null): UiSnapshot {
  if (session === null) return { ...MENU_SNAPSHOT }
  return {
    phase: session.status,
    score: session.score,
    lines: session.lines,
    level: session.level,
    combo: session.combo,
    queue: [...session.queue],
    holdPieceId: session.hold,
    holdUsed: session.holdUsed,
  }
}

/** Channels to emit; a missing key means "unchanged, emit nothing". */
export interface UiSyncEvents {
  phaseChanged?: GamePhase
  statsChanged?: { score: number; lines: number; level: number; combo: number }
  queueChanged?: readonly PieceId[]
  holdChanged?: { pieceId: PieceId | null; holdUsed: boolean }
}

function sameQueue(a: readonly PieceId[], b: readonly PieceId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

/**
 * Events a subscriber that saw `prev` needs to catch up to `next`.
 * `prev === null` means "nothing sent yet": every channel is emitted — the
 * full sync used at init and unconditionally after every dispatch (so an
 * HMR-remounted React shell recovers on the next user action).
 */
export function diffSnapshots(prev: UiSnapshot | null, next: UiSnapshot): UiSyncEvents {
  const out: UiSyncEvents = {}
  if (prev === null || prev.phase !== next.phase) {
    out.phaseChanged = next.phase
  }
  if (
    prev === null ||
    prev.score !== next.score ||
    prev.lines !== next.lines ||
    prev.level !== next.level ||
    prev.combo !== next.combo
  ) {
    out.statsChanged = {
      score: next.score,
      lines: next.lines,
      level: next.level,
      combo: next.combo,
    }
  }
  if (prev === null || !sameQueue(prev.queue, next.queue)) {
    out.queueChanged = next.queue // already a detached copy (buildSnapshot)
  }
  if (prev === null || prev.holdPieceId !== next.holdPieceId || prev.holdUsed !== next.holdUsed) {
    out.holdChanged = { pieceId: next.holdPieceId, holdUsed: next.holdUsed }
  }
  return out
}
