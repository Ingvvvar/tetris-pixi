---
name: verify
description: How to launch and drive this Tetris game in a browser to verify changes end-to-end
---

# Verifying the Tetris game

## Launch

```bash
npm run dev        # Vite dev server; NOTE the base path: http://localhost:5173/tetris-pixi/
```

Run in background; the URL appears within ~1s in the output. Navigating to
`http://localhost:5173/` (without `/tetris-pixi/`) 404s.

## GOTCHA: rAF throttling (occluded window)

If the Playwright browser window is hidden behind other windows, macOS Chromium
throttles requestAnimationFrame to ~1 fps even though `document.visibilityState`
is "visible". Symptoms: `browser_take_screenshot` times out, logic runs in slow
motion (the accumulator clamp caps it at ~15 ticks/s). **Always call
`page.bringToFront()` (via `browser_run_code_unsafe`) before timing-sensitive
runs**, and re-check `__PIXI_APP__.ticker.FPS` if behavior looks wrong.

## Introspection (dev builds only)

- `window.__GAME__` — a `{ state, debug }` pair for the SURVIVING app instance
  (set in `GameCanvas.tsx` after StrictMode's double mount settles;
  `__PIXI_APP__` may point to the destroyed twin — trust `__GAME__`).
  - `__GAME__.state` — the live core `GameState`. NEVER a function-bearing
    object: it must stay `structuredClone`-able. `state.board` is a
    `Uint8Array` — read it via `Array.from(...)`, `JSON.stringify` mangles it
    into an object.
  - `__GAME__.debug.enqueue(cmd)` — queues a core command (`'moveLeft'`,
    `'moveRight'`, `'rotateCW'`, `'rotateCCW'`, `'softDropOn'`,
    `'softDropOff'`, `'hardDrop'`, `'hold'`) into the same buffer real input
    will use (phase 5); it lands in the first tick of the next ticking frame.
    Queue a sequence, wait ≥1 frame, then read `__GAME__.state`.
  - `__GAME__.debug.lockAndSpawn()` — locks the active piece where it stands
    and spawns the next one (real core code: `lockActivePiece`). Still useful
    since phase 3: hard drop can't lock inside the buffer zone (rows 20+),
    this can (until phase 4's lock out). THROWS after game over.
  - Since phase 3 pieces FALL (level 1: one row per 60 ticks, soft drop ×20)
    — screenshots of the active piece are time-sensitive; assert state, not
    pixels, for positions.
  - Phase 3 state fields: `state.queue` (always 5 previews), `state.hold` /
    `state.holdUsed`, `state.active.lockTimer/lockResets/lowestRow/grounded`
    (lock delay: 30 ticks, arm tick does not decrement — lock at G+30).
    The ghost outline renders at the hard-drop row whenever it differs from
    the piece's row.
- `window.__PIXI_APP__` — the Pixi `Application`. Since phase 2 it is set in
  `GameCanvas.tsx` alongside `__GAME__`, so it is the surviving instance and
  safe to trust: `ticker.FPS`, `renderer.extract.base64(app.stage)` for
  deterministic frames. Both globals are removed on unmount (HMR re-sets them).
- The logic tick is 60 Hz regardless of display refresh (120 Hz Macs render
  at 120 FPS with ~0.5 ticks/frame). Assert rate, not per-frame counts:
  `__GAME__.state.tickCount` must grow at ~60/s of wall clock, measured over
  ≥2 s — and it FREEZES after game over (by design).
- Determinism: `?seed=<int>` (dev-only) pins the 7-bag sequence; absent or
  invalid → `DEFAULT_SEED` (`constants.ts`). Golden for `DEFAULT_SEED`, first
  bag: L T O Z I S J (ids 7 3 2 5 1 4 6) — see `bag.test.ts`.
- Canvas since phase 2 is 280×568 CSS px (20 visible rows + 2 dimmed peek
  rows above the well frame); on a 2× display that is 560×1136 device px.

## Drive (Playwright MCP)

- `browser_navigate` to the dev URL (mind the base path).
- MCP call latency (~0.5-1 s) is far coarser than the 60 Hz tick: run a whole
  timed scenario inside ONE `browser_run_code_unsafe` / `browser_evaluate`
  call, chaining `setTimeout`/polls inside it instead of separate tool calls.
- Keyboard input (phase 5, `src/game/input/`) is keyed by **`event.code`**,
  NOT `event.key` — a synthetic `KeyboardEvent` MUST set `code`
  (`new KeyboardEvent('keydown', { code: 'ArrowLeft' })`), or it silently does
  nothing (pacman's trap). Listeners are on `window`, so dispatch on `window`.
  Codes: ArrowLeft/Right (DAS move), ArrowDown (soft), ArrowUp/KeyX (rotate CW),
  KeyZ (rotate CCW), Space (hard drop), KeyC/ShiftLeft/ShiftRight (hold). To
  test anti-key-repeat, fire several `keydown` with no `keyup` between — a
  one-shot must act ONCE. `blur` / `visibilitychange` clears held keys + soft
  drop (dispatch `new Event('blur')` on window to test the stuck-key guard).

## Check

- `browser_console_messages` (level warning, all: true) must show 0
  errors/warnings.
- `browser_take_screenshot` saves into the **project root** (pollutes the
  repo — move to the session scratchpad or delete afterwards).

## Touch gestures — adversarial device protocol (phase 5, SPEC §9.2)

DoD §13 forbids accidental hard drops, so this is NOT "played, feels ok". On
a REAL smartphone (touch events, not mouse), deliberately attempt each failure
mode and report PASS/FAIL per line — the goal is to make the bad thing happen,
then confirm it doesn't:

1. **Fast horizontal swipes** across the well (left↔right, quickly): piece
   tracks column-by-column, follows the finger 1:1, no runaway to the wall,
   no left/right chatter at column boundaries. → moves only, NO hard drop.
2. **Diagonal drags** (down-and-sideways at ~45°): |dy| ≈ |dx|, so NOT
   vertically dominant. → soft drop or move, NEVER hard drop.
3. **Tap that overshoots the drag threshold** (meant as a rotate, but the
   finger slips >0.6 cell): classified as a drag, NOT a spurious rotate; an
   out-and-back drag returning to origin must NOT rotate on release.
4. **Sub-floor downward twitches** (short fast flicks < 2 cells): below the
   distance floor. → NO hard drop (a tiny still twitch may rotate as a tap;
   a medium one <2 cells does nothing — both acceptable, hard drop is not).
5. **Deliberate hard drop** (a decisive downward throw ≥ 2 cells, < 150 ms):
   DOES hard drop — confirm the intended gesture still works.
6. **Interruptions**: start a slow downward soft-drag, then trigger
   `pointercancel` (edge-swipe nav / second finger / palm) → the piece must
   STOP dropping (softDropOff always pairs); no stuck ×20 on the next piece.

Report as a checklist against points 1-6, not as an impression.
