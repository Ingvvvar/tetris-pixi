// Keyboard mapping (SPEC §9.1). Keyed by event.code — the physical key
// position, layout-independent — NOT event.key (a synthetic KeyboardEvent
// without `code` silently does nothing for code-matched keys; see verify
// skill). ONE unified map for game and system keys (phase 6): keydown routes
// by kind, keyup recognizes both kinds so the anti-repeat down-set stays
// symmetric — a code that never left the set would fire exactly once ever.

export type InputAction =
  | 'left'
  | 'right'
  | 'softDrop'
  | 'rotateCW'
  | 'rotateCCW'
  | 'hardDrop'
  | 'hold'

/** Phase-6 system keys: routed to the orchestrator, never into core commands. */
export type SystemAction = 'pause' | 'restart'

export type KeyAction = InputAction | SystemAction

const KEY_MAP: Readonly<Record<string, KeyAction>> = {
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
  Escape: 'pause',
  KeyP: 'pause',
  Enter: 'restart',
}

/** Maps a keyboard event.code to an action, or null if unmapped. */
export function keyToAction(code: string): KeyAction | null {
  return KEY_MAP[code] ?? null
}

export function isSystemAction(action: KeyAction): action is SystemAction {
  return action === 'pause' || action === 'restart'
}
