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

## Phase 6: the app boots into the MENU

Since phase 6 the app starts with NO session: `__GAME__.state === null` until
a game starts. Start one before any gameplay recipe: press Enter (synthetic
keydown, `code: 'Enter'`) or call `__GAME__.debug.uiAction('start')`. The
async Pixi init sets `__GAME__` a beat after page load — poll for it before
use. System keys: Esc/P toggle pause, Enter = start (menu) / restart
(gameover). Autopause: window `blur` / `visibilitychange`(hidden) pauses a
playing game; focus return does NOT auto-resume.

BETWEEN separate MCP tool calls a playing game keeps running in real time
(gravity, locks) — never assert board emptiness or piece positions across
calls; keep each timed scenario inside ONE evaluate and re-baseline state at
its start (pause the game, or quit+start a fresh session via
`debug.uiAction`).

## Introspection (dev builds only)

- `window.__GAME__` — the dev hook of the SURVIVING app instance (set in
  `GameCanvas.tsx` after StrictMode's double mount settles; `__PIXI_APP__`
  may point to the destroyed twin — trust `__GAME__`).
  - `__GAME__.state` — a GETTER returning the live core `GameState` of the
    CURRENT session — `null` in the menu, a NEW object after every restart
    (don't cache it across restarts). NEVER function-bearing: it must stay
    `structuredClone`-able. `state.board` is a `Uint8Array` — read it via
    `Array.from(...)`, `JSON.stringify` mangles it into an object.
  - `__GAME__.debug.uiAction(a)` — emits a UiAction on the command bridge
    exactly like the React UI: `'start' | 'pause' | 'resume' | 'restart' |
    'quitToMenu' | 'hold'`. Invalid-for-the-phase actions are silently
    ignored (the machine gates them).
  - `__GAME__.debug.dispatchCount` — module-global count of VALID dispatches;
    one uiAction must bump it by exactly 1 (a delta of 2 = a leaked
    StrictMode ghost subscription).
  - `__GAME__.debug.enqueue(cmd)` — queues a core command (`'moveLeft'`,
    `'moveRight'`, `'rotateCW'`, `'rotateCCW'`, `'softDropOn'`,
    `'softDropOff'`, `'hardDrop'`, `'hold'`) through the SAME GATED sink real
    input uses: outside `playing` one-shots are silently dropped (soft-drop
    state commands pass); it lands in the first tick of the next ticking
    frame. Queue a sequence, wait ≥1 frame, then read `__GAME__.state`.
  - `__GAME__.debug.lockAndSpawn()` — locks the active piece where it stands
    and spawns the next one (real core code: `lockActivePiece`). Locking at
    spawn (inside the buffer) = instant LOCK OUT → the fastest way to reach
    `gameover` for restart tests. THROWS after game over and in the menu.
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
- Determinism: `?seed=<int>` (dev-only) pins EVERY session — each restart
  replays the same game (`dealX === dealY`). Absent or invalid `?seed` (and
  all prod builds): every start/restart draws a FRESH RANDOM seed —
  `DEFAULT_SEED` is now only the `createGame` default in unit tests, NOT
  reachable from the URL. Golden checks need an explicit `?seed=8348181`
  (= 0x7e7215 = DEFAULT_SEED); its first bag: L T O Z I S J (ids 7 3 2 5 1
  4 6) — see `bag.test.ts`. Restart-generates-new-seed checks must run
  WITHOUT `?seed` and compare OPENING DEALS (`[active.pieceId, ...queue]`)
  across restarts — comparing `rngState` is vacuous (it mutates during play).
- Layout since phase 6 CP4 is LETTERBOXED — there is no fixed canvas size.
  The canvas is position:absolute and renderer-resized to fill the
  `.game-canvas` grid track (canvas rect == container rect); the SCENE
  scales/centers inside it. Logical content is 248×536 (240×528 well+peek
  plus a 4px stroke pad), so the expected fit is
  `scale = min(containerW/248, containerH/536)` — exposed as
  `__GAME__.debug.scale`, and `getCellPx() = 24 × scale` (fractional is
  normal and correct; touch thresholds are pinned at fractional scale by
  unit tests). Assert: canvas fills its container, `debug.scale` matches the
  fit, and the size is FRAME-STABLE after a resize/rotation (the
  ResizeObserver must not feed itself). Portrait shows next×3, landscape
  next×5 (the core queue always holds 5).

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
  KeyZ (rotate CCW), Space (hard drop), KeyC/ShiftLeft/ShiftRight (hold),
  Escape/KeyP (pause toggle), Enter (start/restart). To test anti-key-repeat,
  fire several `keydown` with no `keyup` between — a one-shot must act ONCE.
  `blur` / `visibilitychange` does TWO things at once (phase 6): clears held
  keys + soft drop (input hygiene) AND autopauses a playing game (dispatch
  `new Event('blur')` on window to test both; for visibility, redefine
  `document.hidden` to true and dispatch `visibilitychange`). Session-boundary
  nuance: after a restart, held MOVE keys are re-armed but held ONE-SHOT keys
  (Space/rotate/hold) stay latched until a real keyup — a keydown for a code
  still in the down-set must do nothing (anti phantom hard drop).

## Audio (phase 7)

- The AudioContext exists ONLY after a TRUSTED gesture (real
  `page.keyboard.press` / click — synthetic dispatchEvent does NOT unlock;
  once unlocked, synthetic keys drive sounds fine). Before any gesture
  `__GAME__.debug.audioCounters` must be all zeros (StrictMode invariant).
- **Leak gate**: `__GAME__.debug.audioCounters = {created, disposed,
  active}` counts WebAudio NODES. After any SFX storm + a settle wait
  (≥1.3s — the longest envelope is gameOver ~0.78s): `active === 0` and
  `created === disposed`, with the numbers reported (e.g. 99→99). A growing
  gap = a leaking graph.
- `__GAME__.debug.audioLog` — ring of last played SFX names. Pin policies
  with it: a hard drop logs 'hardDrop' and NO 'lock' in the same batch;
  a Tetris under held soft drop MUST log 'tetris' (the priority limiter
  protects jingles from fx floods); Esc logs 'pauseBlip'/'resumeBlip';
  quitToMenu logs 'menu'. fx voices (move/rotate/softDrop/lock) are
  throttled 35ms per name — back-to-back same-name calls drop silently
  (commands still apply; only the SOUND is throttled).
- Mute: KeyM toggles (and must NOT restart — pin score/tickCount);
  localStorage 'tetris-muted'; the HUD 🔊/🔇 button drops focus after a
  click, so the next Space hard-drops instead of re-clicking the button;
  a reload with muted=1 shows 🔇 (initial muteChanged after subscription).

## Effects (phase 7 CP3)

- Pure logic (`render/collapse.ts`, `shake.ts`, `particles.ts`, `effectPlan.ts`)
  is unit-tested; the Pixi layer (`render/effects.ts`) is browser-verified here.
  `effects.onTickEvents(events)` is a pure event SUBSCRIBER (like audio) —
  nothing leaks into core, determinism untouched.
- `__GAME__.debug.activeParticles` — live shard count (pool 768). A single
  Tetris = 40 cells × 6 shards = 240; back-to-back clears overlap up to the cap.
- **FPS gate (the CP3 checkpoint gate — NOT a "≥55 fps" threshold, which is
  vacuous on a 120 Hz display)**: collect per-frame `deltaMS` via
  `requestAnimationFrame` for ~3 s IDLE (playing, no clears) → the median is the
  display period; then ~3 s under a clear STORM (drive back-to-back Tetrises by
  rewriting the board + a vertical I into col 9 and `debug.enqueue('hardDrop')`
  every ~130 ms, sampling `activeParticles`). PASS = storm median within ±10 % of
  the baseline median, ZERO storm frames > 1.5× the display period, and
  `tickCount` still grows ~60/s in both windows (accumulator not banking).
  Report the numbers. Last run (120 Hz Mac): period 8.3 ms, storm median 8.3 ms
  (ratio 1.0), 0 long frames, particles peak 766, tick 59.95→59.96/s.
- **Shake acceptance**: only Tetris shakes; `wellRoot` (= `stage.children[0]
  .children[0]`) jitters ~300 ms/3 px and must return to EXACTLY `(CONTENT_PAD,
  CONTENT_PAD)` = `(4, 4)` after decay (strict base+offset, never `+=` — a float
  residue would permanently displace the well). Sample `wellRoot.position` across
  ~250 ms during the shake (nonzero), then after ~400 ms (exactly 4,4).
- **Collapse acceptance** must include a NON-ADJACENT clear (e.g. rows `[1,4]`):
  a vertical I in col 9 over garbage completing only rows 1 and 4. Surviving rows
  slide down from their pre-clear position over ~120 ms; the active piece and
  ghost are drawn WITHOUT the offset (by design). Overlapping collapses (clear
  during a live collapse) sum, they do not snap.
- **Mask**: the effect layer is masked to the well rectangle — shards from a
  bottom-row clear clip at the neon frame, NOT at the canvas edge ~4 logical px
  below it on the letterbox-fitted axis. Verify shards do not spill outside the
  well.
- Screenshots via `renderer.extract.base64(app.stage)` (deterministic) tiled into
  a second page — `browser_take_screenshot` writes into the repo; keep frames in
  the session scratchpad.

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
