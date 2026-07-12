// DAS/ARR auto-repeat for horizontal movement (SPEC §9.1). Pure and
// tick-driven: advanced once per logic tick with the currently-held direction.
// The IMMEDIATE step on a fresh press is edge-latched by the DOM adapter (see
// keyboard.ts) so a tap between ticks is never lost — dasRepeat produces only
// the auto-repeat, never the immediate.

import { ARR_TICKS, DAS_TICKS } from '../core/constants'

export type Dir = -1 | 0 | 1

export interface DasState {
  /** Direction currently being charged (0 = idle). */
  dir: Dir
  /** Ticks charged in the current phase. */
  charge: number
  /** True once past the DAS delay (in the ARR repeat phase). */
  repeating: boolean
}

export const INITIAL_DAS: DasState = { dir: 0, charge: 0, repeating: false }

/**
 * Advances one tick. `heldDir` is the resolved held direction this tick.
 * Returns the next state and the auto-repeat move (0 = none). Boundary
 * convention: a repeat fires when `charge >= threshold`, i.e. exactly ON the
 * boundary (charge === DAS_TICKS fires the first repeat).
 */
export function dasRepeat(state: DasState, heldDir: Dir): { state: DasState; move: Dir } {
  if (heldDir === 0) {
    return { state: INITIAL_DAS, move: 0 }
  }
  if (heldDir !== state.dir) {
    // Fresh press or reversal: charge from scratch. No immediate here — a
    // press has its immediate edge-latched by the adapter; a reversal back to
    // a still-held key (no keydown edge) deliberately gets only the DAS delay.
    return { state: { dir: heldDir, charge: 0, repeating: false }, move: 0 }
  }
  const charge = state.charge + 1
  const threshold = state.repeating ? ARR_TICKS : DAS_TICKS
  if (charge >= threshold) {
    return { state: { dir: heldDir, charge: 0, repeating: true }, move: heldDir }
  }
  return { state: { dir: heldDir, charge, repeating: state.repeating }, move: 0 }
}

export type PressedSide = 'left' | 'right'

/**
 * Resolves the active horizontal direction from the physical key state.
 * Last-pressed-wins ONLY when both are down; a single held key always wins,
 * even against a stale lastPressed pointing at a released key.
 */
export function resolveHeldDir(
  leftDown: boolean,
  rightDown: boolean,
  lastPressed: PressedSide,
): Dir {
  if (leftDown && rightDown) return lastPressed === 'left' ? -1 : 1
  if (leftDown) return -1
  if (rightDown) return 1
  return 0
}
