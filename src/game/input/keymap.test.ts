import { describe, expect, it } from 'vitest'
import { isSystemAction, keyToAction, type InputAction, type SystemAction } from './keymap'

// Maps event.code (layout-independent physical position, NOT event.key) to a
// logical action. ONE unified map for game and system keys: keydown routes by
// kind, and keyup must recognize BOTH kinds to keep the anti-repeat down-set
// symmetric — a system code that never leaves the set would fire exactly once
// per focus (Esc pause without Esc resume).

describe('keyToAction (SPEC §9.1, by event.code)', () => {
  const gameCases: Array<[string, InputAction]> = [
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

  it.each(gameCases)('maps %s → %s', (code, action) => {
    expect(keyToAction(code)).toBe(action)
  })

  const systemCases: Array<[string, SystemAction]> = [
    ['Escape', 'pause'],
    ['KeyP', 'pause'],
    ['Enter', 'restart'],
    ['KeyM', 'mute'],
  ]

  it.each(systemCases)('maps the phase-6 system key %s → %s', (code, action) => {
    expect(keyToAction(code)).toBe(action)
  })

  it('returns null for unmapped keys', () => {
    for (const code of ['KeyA', 'Tab', 'Digit1', 'NumpadEnter', '']) {
      expect(keyToAction(code), code).toBeNull()
    }
  })

  it('classifies system vs game actions in both directions', () => {
    expect(isSystemAction('pause')).toBe(true)
    expect(isSystemAction('restart')).toBe(true)
    expect(isSystemAction('mute')).toBe(true)
    const game: InputAction[] = [
      'left',
      'right',
      'softDrop',
      'rotateCW',
      'rotateCCW',
      'hardDrop',
      'hold',
    ]
    for (const action of game) {
      expect(isSystemAction(action), action).toBe(false)
    }
  })
})
