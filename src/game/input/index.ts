// Input layer entry point (SPEC §9). Composes the keyboard and touch adapters,
// routing their commands into a shared sink (the render loop's pending buffer)
// and exposing the per-tick DAS advance. Created and destroyed by the render
// app so listeners are torn down with the surviving Pixi instance.

import type { Command } from '../core/gameState'
import { createKeyboard } from './keyboard'
import { createTouch } from './touch'

export interface InputController {
  /** Advances DAS/ARR one logic tick; returns the auto-repeat move (0-1 command). */
  tickDas(): Command[]
  destroy(): void
}

export function createInput(
  canvas: HTMLCanvasElement,
  push: (command: Command) => void,
  getCellPx: () => number,
): InputController {
  const keyboard = createKeyboard(push)
  const touch = createTouch(canvas, push, getCellPx)
  return {
    tickDas: () => keyboard.tickDas(),
    destroy: () => {
      keyboard.destroy()
      touch.destroy()
    },
  }
}
