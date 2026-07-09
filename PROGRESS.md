# PROGRESS

## Состояние для продолжения (конец сессии 1)

**Где мы**: Фаза 1 завершена и закоммичена (`8deae1a Phase 1: project
scaffold and engine core`), рабочее дерево чистое. Все гейты зелёные:
build + 25 тестов + lint; браузерная верификация пройдена (тик 59.96/с
при рендере 120 FPS, консоль чистая).

**Следующий шаг**: план Фазы 2 — Данные и поле (SPEC §2 тетромино,
§3 рандомайзер/очередь/hold — в Фазе 2 только 7-bag, §8 block out;
скоуп по §13): `pieces.ts` (валидационные тесты ДО данных — правило 6),
`board.ts` (коллизии, запись в стак), `bag.ts` (7-bag на PRNG), спавн,
block out, простейший рендер стака и текущей фигуры. Процесс тот же:
план → одобрение пользователем → TDD → гейты → браузер → PROGRESS.md →
коммитит пользователь.

**Договорённости и решения сессии 1** (сверх того, что в CLAUDE.md):

- Процесс сессии 1, который стоит повторять: план фазы прогоняется через
  адверсариальную проверку ДО показа пользователю; реализация — ревью
  независимыми линзами со скептиками-верификаторами на каждую находку.
- Граница TDD: unit-тесты — только core и bridge; render/ui-слой
  верифицируется браузером по `.claude/skills/verify/SKILL.md`
  (Playwright MCP; ВАЖНО: base path `/tetris-pixi/`, скриншоты падают
  в корень репо — убирать).
- Тайминг-тесты: тоталы времени НИКОГДА не класть на границу k×TICK_MS —
  float64 делает счётчик тиков нестабильным (179 vs 180 на 3000 мс);
  использовать тоталы внутри тик-интервала (пример: 3008 мс). Кратность
  клампа тику проверять целой арифметикой.
- `advanceFrame` — контракт subtract-loop (НЕ floor-деление): ровно
  15 тиков на клампе 250 мс. Кламп по входящей дельте (лишнее время
  отбрасывается), guard нулевой/отрицательной дельты.
- TypeScript держим ~6.0.x, НЕ 7.x, пока typescript-eslint не расширит
  peer range (сейчас `>=4.8.4 <6.1.0`). vite 8 + vitest 4.1 — легитимно.
- В Фазе 2 сделать `?seed=` URL-парам (dev) — воспроизводимая браузерная
  верификация последовательности 7-bag.
- gameState chunking-тест — осознанный каркас (без входов тавтологичен
  к нарезке); полная версия со скриптом входов — Фаза 3.
- ESLint-охрана core: осознанная дыра — динамический `import()` не
  ловится, на ревью. GameStatus пока только `'playing'` (машина — Фаза 6),
  игра тикает сразу после загрузки, letterbox/resize — Фаза 6.
- Снапшоты мутируемого состояния в тестах — только `structuredClone`.

---

## Фаза 1 — Каркас и движок ✅ (2026-07-09, коммит 8deae1a)

Сделано:

- **Тулчейн**: Vite 8.1 + TypeScript 6.0 (strict, project references как в
  pacman) + ESLint 10 (flat config) + Vitest 4.1; scripts `dev/build/lint/
  preview/test` идентичны pacman; `base: '/tetris-pixi/'`.
- **ESLint-охрана core** (в pacman её не было — требование CLAUDE.md): для
  `src/game/core/**/*.{ts,tsx}` запрещены `Math.random`, `Date.now`,
  `performance.now` (no-restricted-properties — детерминизм: время в core
  приходит только тиками), импорты pixi.js/react (no-restricted-imports),
  window/document/navigator/globalThis (no-restricted-globals). Проверено
  намеренными нарушениями — стреляют все. Date.now/performance.now/.tsx-скоуп
  добавлены по итогам адверсариального ревью (исходный глоб `**/*.ts`
  пропускал .tsx, а wall-clock — главный вектор недетерминизма Фазы 3).
  Осознанная дыра: динамический `import()` не ловится — на ревью.
- **`core/rng.ts`** — seeded PRNG mulberry32, функциональный стиль pacman:
  `nextRandom(state) → {state, value}`, state — plain number в GameState;
  golden-тест по значениям, вычисленным из спецификации алгоритма.
- **`core/loop.ts`** — fixed-timestep аккумулятор, вынесенный в чистый core
  (у pacman был inline в render/app.ts и без тестов; SPEC Тетриса требует
  тесты нарезки и клампа): `advanceFrame(accMs, deltaMs) → {accMs', ticks,
  alpha}`; кламп дельты 250 мс = 15 тиков (subtract-loop, НЕ floor-деление —
  float64 даёт 14.999…); guard нулевой/отрицательной дельты (таймер-глитчи).
- **`core/gameState.ts`** — каркас: `{status, tickCount, rngState}`,
  `createGame(seed)`, `tickGame(state): TickEvent[]` — мутирует, события
  возвращает массивом (конвенция pacman); тикает сразу, меню — Фаза 6.
- **`bridge.ts`** — порт типизированного эмиттера pacman (on/off/emit,
  unsubscribe-фн, итерация по копии при emit); события минимальные.
- **`render/app.ts`** — Pixi v8 (async `app.init`), тикер → advanceFrame →
  tickGame; заглушка колодца 10×20: рамка + тонкая сетка; dev-only
  `__PIXI_APP__`. **`ui/GameCanvas.tsx`** — порт паттерна pacman
  (cancelled-флаг против StrictMode double-mount, destroy, dev-only `__GAME__`).
- **verify-скилл** портирован из pacman (`.claude/skills/verify/SKILL.md`):
  Playwright MCP-рецепт, gotcha про base path и 120 Гц дисплеи.

Решения:

- Тестовые тоталы времени НЕ на границе k×TICK_MS (3008 мс, а не 3000):
  адверсариальная проверка плана поймала float64-нестабильность на границе
  (рваная нарезка давала 179 vs 180 тиков). Кратность клампа тику
  проверяется целой арифметикой `(MAX_FRAME_MS·LOGIC_HZ) % 1000 === 0`.
- vite 8.1.4 + vitest 4.1.10 — связка легитимна: peer range vitest
  `"^6.0.0 || ^7.0.0 || ^8.0.0"`, npm install без единого warning.
- TypeScript ~6.0.3, НЕ latest 7.0.2: peer range typescript-eslint 8.63 —
  `">=4.8.4 <6.1.0"`, TS 7 исключён.
- Канвас фиксированный 280×520 CSS px, центр через CSS flex; letterbox и
  адаптивный скейл — Фаза 6.

Проверено: `npm run build` + 25 тестов + `npm run lint` — чисто. Браузер
(Playwright MCP): тик 59.96/с при рендере 120.5 FPS (120 Гц дисплей —
аккумулятор корректно отвязывает логику от кадров), один canvas (StrictMode-
двойник уничтожен), devicePixelRatio 2 учтён (560×1040 device px @ 280 CSS px),
консоль 0 errors/warnings, `rngState === DEFAULT_SEED` (потребителей
случайности в Фазе 1 нет). Скриншот колодца — в session scratchpad.

Дальше: Фаза 2 (см. «Состояние для продолжения» выше).

Известные проблемы: нет.
