// Keyboard mapping (SPEC §9.1). Keyed by event.code — the physical key
// position, layout-independent — NOT event.key (a synthetic KeyboardEvent
// without `code` silently does nothing for code-matched keys; see verify skill).
// Pause (Esc/P) and restart (Enter) are deliberately unmapped until phase 6.

export type InputAction =
  | 'left'
  | 'right'
  | 'softDrop'
  | 'rotateCW'
  | 'rotateCCW'
  | 'hardDrop'
  | 'hold'

const KEY_MAP: Readonly<Record<string, InputAction>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowDown: 'softDrop',
  ArrowUp: 'rotateCW',
  KeyX: 'rotateCW',
  KeyZ: 'rotateCCW',
  Space: 'hardDrop',
  KeyC: 'hold',
  ShiftLeft: 'hold',
  ShiftRight: 'hold',
}

/** Maps a keyboard event.code to an input action, or null if unmapped. */
export function keyToAction(code: string): InputAction | null {
  return KEY_MAP[code] ?? null
}
