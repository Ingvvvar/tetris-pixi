import { describe, expect, it } from 'vitest'
import { keyToAction, type InputAction } from './keymap'

// Maps event.code (layout-independent physical position, NOT event.key) to a
// logical input action. Pause/restart keys are intentionally NOT mapped in
// phase 5 (the state machine and screens are phase 6).

describe('keyToAction (SPEC §9.1, by event.code)', () => {
  const cases: Array<[string, InputAction]> = [
    ['ArrowLeft', 'left'],
    ['ArrowRight', 'right'],
    ['ArrowDown', 'softDrop'],
    ['ArrowUp', 'rotateCW'],
    ['KeyX', 'rotateCW'],
    ['KeyZ', 'rotateCCW'],
    ['Space', 'hardDrop'],
    ['KeyC', 'hold'],
    ['ShiftLeft', 'hold'],
    ['ShiftRight', 'hold'],
  ]

  it.each(cases)('maps %s → %s', (code, action) => {
    expect(keyToAction(code)).toBe(action)
  })

  it('returns null for unmapped keys, including phase-6 pause/restart', () => {
    for (const code of ['Escape', 'KeyP', 'Enter', 'KeyA', 'Tab', 'Digit1', '']) {
      expect(keyToAction(code), code).toBeNull()
    }
  })

  it('classifies which actions are directional / held / one-shot', () => {
    // Directional (feed DAS): left/right. Held (on/off): softDrop.
    // One-shot (edge, no repeat): rotateCW/rotateCCW/hardDrop/hold.
    expect(keyToAction('ArrowLeft')).toBe('left')
    expect(keyToAction('ArrowDown')).toBe('softDrop')
    expect(keyToAction('Space')).toBe('hardDrop')
  })
})
