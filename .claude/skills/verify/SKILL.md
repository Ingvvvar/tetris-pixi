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

- `window.__GAME__` — the live core `GameState` of the SURVIVING app instance
  (set in `GameCanvas.tsx` after StrictMode's double mount settles;
  `__PIXI_APP__` may point to the destroyed twin — trust `__GAME__`).
- `window.__PIXI_APP__` — the Pixi `Application` (set in `render/app.ts`):
  `ticker.FPS`, `renderer.extract.base64(app.stage)` for deterministic frames.
- The logic tick is 60 Hz regardless of display refresh (120 Hz Macs render
  at 120 FPS with ~0.5 ticks/frame). Assert rate, not per-frame counts:
  `__GAME__.tickCount` must grow at ~60/s of wall clock, measured over ≥2 s.
- Determinism: core starts from `DEFAULT_SEED` (`constants.ts`), so runs are
  reproducible; a `?seed=` URL param is planned for phase 2 (7-bag).

## Drive (Playwright MCP)

- `browser_navigate` to the dev URL (mind the base path).
- MCP call latency (~0.5-1 s) is far coarser than the 60 Hz tick: run a whole
  timed scenario inside ONE `browser_run_code_unsafe` / `browser_evaluate`
  call, chaining `setTimeout`/polls inside it instead of separate tool calls.
- Keyboard/touch input lands in phase 5 — document the `event.key` vs
  `event.code` matching here once `src/game/input/` exists (pacman's trap:
  synthetic KeyboardEvent without `code` silently does nothing for
  code-matched keys).

## Check

- `browser_console_messages` (level warning, all: true) must show 0
  errors/warnings.
- `browser_take_screenshot` saves into the **project root** (pollutes the
  repo — move to the session scratchpad or delete afterwards).
