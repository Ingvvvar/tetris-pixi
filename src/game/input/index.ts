// Input layer entry point (SPEC §9). Composes the keyboard and touch adapters,
// routing their commands into a shared sink (the render loop's gated pending
// buffer) and exposing the per-tick DAS advance. System keys (Esc/P/Enter)
// flow through onSystem to the orchestrator, never into core commands.
// Created and destroyed by the render app so listeners are torn down with
// the surviving Pixi instance.

import type { Command } from '../core/gameState'
import { createKeyboard } from './keyboard'
import type { SystemAction } from './keymap'
import { createTouch } from './touch'

export type { SystemAction } from './keymap'

export interface InputController {
  /** Advances DAS/ARR one logic tick; returns the auto-repeat move (0-1 command). */
  tickDas(): Command[]
  /**
   * Session-boundary reset (start/restart): DAS/held state re-armed, in-flight
   * touch gesture abandoned, soft drop released. Callers flush the command
   * buffer right after, so the paired softDropOff cannot leak stale state
   * into the OLD session; the NEW one starts softDropping=false anyway.
   */
  reset(): void
  /**
   * Aborts a live touch gesture ONLY (manual playing→paused transition):
   * keyboard held/DAS state deliberately survives a manual pause (a held
   * move key resumes its charge on resume), but a captured drag would keep
   * advancing drag.col against gated commands and replay the desync after
   * resume as a phantom jump.
   */
  abortGesture(): void
  destroy(): void
}

export function createInput(
  canvas: HTMLCanvasElement,
  push: (command: Command) => void,
  getCellPx: () => number,
  onSystem: (action: SystemAction) => void,
): InputController {
  const keyboard = createKeyboard(push, onSystem)
  const touch = createTouch(canvas, push, getCellPx)
  return {
    tickDas: () => keyboard.tickDas(),
    reset: () => {
      keyboard.reset()
      touch.reset()
    },
    abortGesture: () => {
      touch.reset()
    },
    destroy: () => {
      keyboard.destroy()
      touch.destroy()
    },
  }
}
