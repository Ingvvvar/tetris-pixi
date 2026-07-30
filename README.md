# Tetris

[![Deploy](https://github.com/Ingvvvar/tetris-pixi/actions/workflows/deploy.yml/badge.svg)](https://github.com/Ingvvvar/tetris-pixi/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-66e6ff.svg)](LICENSE)

Modern browser Tetris with guideline rules — SRS wall kicks, 7-bag, hold, ghost
piece, T-spins — in a neon Pixi.js scene with fully synthesised audio. Plays with
a keyboard on a laptop and with gestures on a phone, installs as a PWA, and runs
offline.

### ▶ [Play it here](https://ingvvvar.github.io/tetris-pixi/)

<p align="center">
  <img src="docs/gameplay.gif" alt="Gameplay: pieces falling, a line clear bursting into shards" width="330">
</p>

<p align="center">
  <img src="docs/screenshot-tetris.png" alt="A Tetris clear on desktop: four rows bursting into coloured shards" width="49%">
  <img src="docs/screenshot-menu.png" alt="Menu with mode selector, personal records and CRT toggle" width="49%">
</p>

## Features

- **Guideline rules.** SRS rotation with the full wall-kick tables, 7-bag
  randomiser, hold (once per piece), ghost piece, 5-piece preview, lock delay
  with move reset (capped at 15), soft/hard drop scoring.
- **T-spins and combos.** 3-corner detection with mini/full classification,
  TST promotion through the far 5th kick, back-to-back chains, combo bonus.
- **Three modes.** Marathon (endless), Sprint (40 lines, fastest time), Ultra
  (highest score in 2 minutes), each with a personal record kept locally.
- **Deterministic core.** One seeded PRNG, a fixed 60 Hz tick behind an
  accumulator, interpolation on the render side only. The same inputs produce
  the same game whatever the display refresh rate — and that is a unit test,
  not a promise.
- **Built for both hands.** Keyboard with DAS/ARR; on touch, the piece follows
  your finger 1:1 with taps to rotate and a flick to hard-drop — no on-screen
  D-pad stealing the well.
- **Feel and presentation.** Baked neon glow, shard particles, screen shake on
  a Tetris, row-collapse animation, and an optional CRT post-process (chromatic
  aberration, bloom, scanlines). All of it respects `prefers-reduced-motion`.
- **Zero audio assets.** Every sound is synthesised in Web Audio at runtime —
  oscillators, envelopes and a voice limiter, no sample files at all.
- **Installable and offline.** Web app manifest plus a service worker whose
  cache is keyed to a content hash of the release, so an update reaches the
  player on the first return visit instead of never.

<p align="center">
  <img src="docs/screenshot-mobile.png" alt="Portrait phone layout: the well spans the full width, HUD on the peek strip" width="30%">
  <img src="docs/screenshot-mobile-menu.png" alt="Phone menu with gesture hints" width="30%">
</p>

## Stack

| | |
|---|---|
| **Pixi.js v8** | all game rendering (WebGL, with WebGPU and Canvas2D fallbacks) |
| **TypeScript** (strict) | no `any`, no default exports |
| **React 19** | UI shell only — menu, HUD, overlays |
| **Vite 8** | dev server and production build |
| **Vitest** | 545 unit tests over the pure core |
| **ESLint** | including a determinism fence: `Math.random` is banned inside `src/game/core` |
| **GitHub Actions → Pages** | lint + test + build as a structural deploy gate |

The split is strict: the game lives in Pixi and never flows through React state
at 60 fps. React subscribes to a handful of rare, typed events (`bridge.ts`) and
sends commands back — `@pixi/react` is deliberately not used.

## How it was built

This is an AI-assisted project built the long way round: a spec first, then
tests, then code, phase by phase, with the reasoning kept in the repository
instead of in a chat log.

- **[`CLAUDE.md`](CLAUDE.md)** — the working agreement with the agent:
  architecture invariants (pure core, determinism, fixed tick, Pixi-owns-the-game),
  conventions, and the phase workflow. *(RU)*
- **[`docs/SPEC.md`](docs/SPEC.md)** — the gameplay specification: every rule,
  table and threshold, written as the contract the unit tests check. *(RU)*
- **[`PROGRESS.md`](PROGRESS.md)** — the build journal: what each phase did, the
  decisions taken **and the ones reversed**, measurements, review findings and
  their fixes. *(RU)*

A few things that shaped the code:

- **Validation tests were written before the data.** The piece table, the SRS
  kick tables, the scoring table and the gravity curve each got their invariant
  tests first (four cells per rotation state, five kick tests per transition,
  symmetric inverse transitions), so a typo in a table could never look correct.
- **Mutation testing was the real gate.** 177 deliberate mutants were planted
  across the core; the 25 survivors were triaged one by one, and every test
  added afterwards had to be shown killing its mutant in an isolated sandbox.
  No production bug was found that way — what it found was behaviour nobody had
  pinned, which is exactly what it is for.
- **Determinism is anti-vacuum tested.** Slipping `Math.random` into the bag
  kills 28 tests; using wall-clock time in the lock step kills 5. The
  "same inputs, any frame slicing → deep-equal state" test is the backbone.
- **A crash in the render loop degrades instead of freezing.** One uncaught
  throw from a Pixi ticker listener cancels the animation-frame chain for good —
  a live HUD over a dead game, and the player is told nothing. The frame is
  guarded: the first failure drops the CRT post-process and play continues, with
  the menu toggle saying so rather than claiming "On" over effects that are
  gone; a second failure stops the loop and puts a real message on screen.
- **The build is reproducible.** `dist/sw.js` embeds a content hash of the
  whole release, which makes that one file a fingerprint of the entire bundle.
  Built locally on Node 25 and by CI on Node 24 it comes out **byte-for-byte
  identical** — after `npm run build`, `shasum -a 256 dist/sw.js` matches the
  `sw.js` served from the live site. The player runs the same bytes the
  developer built.

## Controls

### Keyboard

| Action | Keys |
|---|---|
| Move left / right | ← / → |
| Soft drop | ↓ (hold) |
| Rotate clockwise | ↑ or **X** |
| Rotate counter-clockwise | **Z** |
| Hard drop | **Space** |
| Hold | **C** or **Shift** |
| Pause / resume | **Esc** or **P** |
| Start (menu) / restart (game over) | **Enter** |
| Mute | **M** |

Holding a direction repeats it after a delay (DAS ≈ 167 ms, ARR ≈ 33 ms).
Rotation and hard drop never auto-repeat.

### Touch

| Gesture | Action |
|---|---|
| Horizontal drag | Move the piece with your finger, quantised to columns |
| Tap on the right half of the well | Rotate clockwise |
| Tap on the left half of the well | Rotate counter-clockwise |
| Hold a downward drag | Soft drop while the finger is down |
| Quick downward flick | Hard drop |
| Swipe up, or tap the hold slot | Hold |
| Tap the pause button | Pause |

A hard drop needs a decisive throw — at least two cells, faster than the flick
window, and at least twice as vertical as it is horizontal. That triple guard is
what keeps a hurried sideways swipe from dropping the piece.

## Run locally

Requires Node 20.19+ / 22.12+ (developed on Node 25, CI runs Node 24) and npm.

```bash
git clone https://github.com/Ingvvvar/tetris-pixi.git
cd tetris-pixi
npm install
npm run dev      # http://localhost:5173/tetris-pixi/  ← mind the base path
```

```bash
npm test         # unit tests (Vitest)
npm run lint     # ESLint
npm run build    # type-check + production build into dist/
npm run preview  # serve the production build
```

In development only, `?seed=<integer>` pins the piece sequence so every restart
replays the same game.

## Known limitations

Deliberate scope cuts and accepted trade-offs, all of them documented in
[`PROGRESS.md`](PROGRESS.md):

- **No 180° rotation, and only T-pieces can twist.** Non-T twists are not
  detected and score nothing.
- **A mini T-spin that clears two or more lines scores as a full T-spin.** The
  scoring table has no separate "mini double" entry, and the clear feels like a
  full one.
- **Moving the window to a display with a different pixel ratio softens the
  canvas** until the page is reloaded. Touch thresholds are unaffected — they
  are measured in CSS pixels.
- **A key held down across a window blur → refocus → Resume can fire its
  one-shot once on return** (noted in `input/keyboard.ts`).
- **Pausing in the middle of a Tetris screen-shake freezes the well up to 3 px
  off-centre**; it snaps back exactly on resume.

## License

[MIT](LICENSE) © Ingvar
