// Keyboard DOM adapter (SPEC §9.1). Impure (window listeners) — the pure
// DAS/ARR logic lives in das.ts and the mapping in keymap.ts; this wires them.
// Listeners go on `window` (canvas would need focus). Verified in-browser.

import type { Command } from '../core/gameState'
import { dasRepeat, INITIAL_DAS, resolveHeldDir, type DasState, type PressedSide } from './das'
import { keyToAction } from './keymap'

export interface KeyboardInput {
  /** Advances DAS one logic tick; returns the auto-repeat move (0 or 1 command). */
  tickDas(): Command[]
  destroy(): void
}

export function createKeyboard(push: (command: Command) => void): KeyboardInput {
  let leftDown = false
  let rightDown = false
  let lastPressed: PressedSide = 'left'
  let softOn = false
  let das: DasState = INITIAL_DAS
  // Codes currently held — guards the browser's keydown auto-repeat so one-shots
  // (rotate/hardDrop/hold) and the edge-latched immediate move fire once per press.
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

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return // leave browser shortcuts alone
    const action = keyToAction(e.code)
    if (!action) return
    e.preventDefault() // Arrow*/Space would otherwise scroll the page
    if (down.has(e.code)) return // browser key-repeat: ignore held re-fires
    down.add(e.code)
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
    down.delete(e.code)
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
    destroy(): void {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
