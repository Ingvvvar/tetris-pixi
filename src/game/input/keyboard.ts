// Keyboard DOM adapter (SPEC §9.1). Impure (window listeners) — the pure
// DAS/ARR logic lives in das.ts and the mapping in keymap.ts; this wires them.
// Listeners go on `window` (canvas would need focus). Verified in-browser.
// Phase 6: system keys (Esc/P/Enter) route to onSystem, never into core
// commands; reset() re-arms move keys for a fresh session.

import type { Command } from '../core/gameState'
import { dasRepeat, INITIAL_DAS, resolveHeldDir, type DasState, type PressedSide } from './das'
import { isSystemAction, keyToAction, type SystemAction } from './keymap'

export interface KeyboardInput {
  /** Advances DAS one logic tick; returns the auto-repeat move (0 or 1 command). */
  tickDas(): Command[]
  /** Session-boundary reset (start/restart) — see the selective rules inside. */
  reset(): void
  destroy(): void
}

export function createKeyboard(
  push: (command: Command) => void,
  onSystem: (action: SystemAction) => void,
): KeyboardInput {
  let leftDown = false
  let rightDown = false
  let lastPressed: PressedSide = 'left'
  let softOn = false
  let das: DasState = INITIAL_DAS
  // Codes currently held — guards the browser's keydown auto-repeat so one-shots
  // (rotate/hardDrop/hold/system keys) and the edge-latched immediate move fire
  // once per press. keyup deletes for EVERY mapped code, system keys included —
  // a code that never left the set would fire exactly once per focus.
  const down = new Set<string>()

  const clear = (): void => {
    leftDown = false
    rightDown = false
    das = INITIAL_DAS
    down.clear()
    if (softOn) {
      softOn = false
      push('softDropOff') // never leave the core soft-dropping after focus loss
    }
  }

  /**
   * Session-boundary reset (start/restart), unlike the focus-loss clear():
   * move/softDrop codes leave the down-set so the browser's auto-repeat can
   * re-latch them as a fresh press (immediate + DAS from zero), but one-shot
   * codes (Space/rotate/hold/system) STAY latched until their real keyup —
   * a Space held through a clicked Restart must not hard-drop the first
   * piece of the new game via key repeat (SPEC §9.1: no auto-repeat for
   * hard drop/rotate). Known conscious gap: after a blur (full clear) a
   * still-held Space re-enters via repeat once focus AND playing return.
   */
  const reset = (): void => {
    leftDown = false
    rightDown = false
    das = INITIAL_DAS
    for (const code of [...down]) {
      const action = keyToAction(code)
      if (action === 'left' || action === 'right' || action === 'softDrop') {
        down.delete(code)
      }
    }
    if (softOn) {
      softOn = false
      push('softDropOff') // gated push lets softDropOff through in any phase
    }
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return // leave browser shortcuts alone
    // A focused UI control owns its keys: preventDefault here would swallow
    // Enter/Space activation of overlay buttons (Tab + Enter on Resume/Quit).
    // keyup is NOT guarded: a release must always reach the adapter state.
    if (e.target instanceof HTMLElement && e.target.closest('button, a, input, select, textarea')) {
      return
    }
    const action = keyToAction(e.code)
    if (!action) return
    e.preventDefault() // Arrow*/Space would otherwise scroll the page
    if (down.has(e.code)) return // browser key-repeat: ignore held re-fires
    down.add(e.code)
    if (isSystemAction(action)) {
      onSystem(action)
      return
    }
    switch (action) {
      case 'left':
        das = INITIAL_DAS // a genuine keydown edge always restarts the DAS delay
        leftDown = true
        lastPressed = 'left'
        push('moveLeft') // edge-latched immediate: survives 0-tick frames
        break
      case 'right':
        das = INITIAL_DAS
        rightDown = true
        lastPressed = 'right'
        push('moveRight')
        break
      case 'softDrop':
        if (!softOn) {
          softOn = true
          push('softDropOn')
        }
        break
      case 'rotateCW':
        push('rotateCW')
        break
      case 'rotateCCW':
        push('rotateCCW')
        break
      case 'hardDrop':
        push('hardDrop')
        break
      case 'hold':
        push('hold')
        break
    }
  }

  const onKeyUp = (e: KeyboardEvent): void => {
    const action = keyToAction(e.code)
    if (!action) return
    down.delete(e.code) // symmetric for game AND system codes
    if (action === 'left') leftDown = false
    else if (action === 'right') rightDown = false
    else if (action === 'softDrop' && softOn) {
      softOn = false
      push('softDropOff')
    }
  }

  const onBlur = (): void => clear()
  const onVisibility = (): void => {
    if (document.hidden) clear()
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  document.addEventListener('visibilitychange', onVisibility)

  return {
    tickDas(): Command[] {
      const r = dasRepeat(das, resolveHeldDir(leftDown, rightDown, lastPressed))
      das = r.state
      if (r.move === 0) return []
      return [r.move < 0 ? 'moveLeft' : 'moveRight']
    },
    reset,
    destroy(): void {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
