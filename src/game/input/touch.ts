// Touch DOM adapter (SPEC §9.2). Impure (pointer listeners on the canvas) —
// the pure gesture logic lives in gestures.ts (release) and dragTracker.ts
// (continuous). Verified on a real device (§9.2: accidental hard drop must not
// reproduce). Uses Pointer Events so mouse and touch share one path.

import type { Command } from '../core/gameState'
import { TOUCH_TAP_MAX_MOVE_FRAC } from '../core/constants'
import { classifyRelease } from './gestures'
import { dragStep, INITIAL_DRAG, type DragState } from './dragTracker'

export interface TouchInput {
  /** Session-boundary reset (start/restart): abandons any in-flight gesture. */
  reset(): void
  destroy(): void
}

export function createTouch(
  canvas: HTMLCanvasElement,
  push: (command: Command) => void,
  getCellPx: () => number,
): TouchInput {
  let active = false
  let pointerId = -1
  let startX = 0
  let startY = 0
  let startT = 0
  let moved = false
  let softEngaged = false
  let tapSide: 'left' | 'right' = 'right'
  let drag: DragState = INITIAL_DRAG

  const onDown = (e: PointerEvent): void => {
    if (active) return // single active pointer only
    active = true
    pointerId = e.pointerId
    const rect = canvas.getBoundingClientRect()
    startX = e.clientX
    startY = e.clientY
    startT = e.timeStamp
    moved = false
    softEngaged = false
    drag = INITIAL_DRAG
    tapSide = e.clientX - rect.left < rect.width / 2 ? 'left' : 'right'
    canvas.setPointerCapture(e.pointerId)
    e.preventDefault()
  }

  const onMove = (e: PointerEvent): void => {
    if (!active || e.pointerId !== pointerId) return
    const cellPx = getCellPx()
    const dx = e.clientX - startX
    const dy = e.clientY - startY
    if (Math.hypot(dx, dy) >= TOUCH_TAP_MAX_MOVE_FRAC * cellPx) moved = true
    const r = dragStep(drag, { dx, dy, elapsedMs: e.timeStamp - startT, cellPx })
    drag = r.state
    for (const command of r.commands) {
      if (command === 'softDropOn') softEngaged = true
      push(command)
    }
    e.preventDefault()
  }

  const finish = (e: PointerEvent, classify: boolean): void => {
    if (!active || e.pointerId !== pointerId) return
    active = false
    if (softEngaged) push('softDropOff') // always pair the soft-drop on
    if (classify) {
      const cellPx = getCellPx()
      const command = classifyRelease({
        dx: e.clientX - startX,
        dy: e.clientY - startY,
        durationMs: e.timeStamp - startT,
        moved,
        tapSide,
        cellPx,
      })
      if (command) push(command)
    }
  }

  const onUp = (e: PointerEvent): void => finish(e, true)
  const onCancel = (e: PointerEvent): void => finish(e, false)

  // Focus-loss fallback (mirrors keyboard.ts): a backgrounded tab may NOT
  // deliver pointercancel, which would strand softEngaged=true — and core
  // carries softDropping across spawns, so every next piece plummets at ×20.
  const bail = (): void => {
    if (!active && !softEngaged) return
    active = false
    if (softEngaged) {
      softEngaged = false
      push('softDropOff')
    }
  }
  const onBlur = (): void => bail()
  const onVisibility = (): void => {
    if (document.hidden) bail()
  }

  canvas.style.touchAction = 'none' // no scroll / pull-to-refresh under gestures
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onCancel)
  canvas.addEventListener('lostpointercapture', onCancel)
  window.addEventListener('blur', onBlur)
  document.addEventListener('visibilitychange', onVisibility)

  return {
    reset(): void {
      // A gesture spanning a restart must not leak into the new session:
      // active=false makes the remaining move/up events of the old gesture
      // no-ops (finish() checks it), and the soft-drop pairing is preserved.
      active = false
      if (softEngaged) {
        softEngaged = false
        push('softDropOff')
      }
    },
    destroy(): void {
      if (softEngaged) push('softDropOff') // never tear down mid-soft-drop
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onCancel)
      canvas.removeEventListener('lostpointercapture', onCancel)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
