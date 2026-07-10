import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
    },
  },
  {
    // Purity guard for the core (CLAUDE.md rules 1-2): the only randomness is
    // the seeded PRNG in rng.ts, time arrives as ticks (never the wall clock),
    // and core never touches Pixi, React or the DOM.
    // Not bulletproof (dynamic import() escapes) — deliberate evasion is on review.
    files: ['src/game/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Core must use the seeded PRNG (rng.ts), never Math.random.',
        },
        {
          object: 'Date',
          property: 'now',
          message: 'Core is deterministic: time arrives as ticks from the loop, never the wall clock.',
        },
        {
          object: 'performance',
          property: 'now',
          message: 'Core is deterministic: time arrives as ticks from the loop, never the wall clock.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['pixi.js', 'pixi.js/*', 'react', 'react/*', 'react-dom', 'react-dom/*'],
              message: 'Core must stay free of Pixi and React imports.',
            },
            {
              // Core is flat: any parent-relative import escapes src/game/core
              // and can drag in Pixi/DOM transitively. Revisit if core ever
              // grows subdirectories.
              group: ['..', '../*', '../**'],
              message: 'Core must not import from outside src/game/core.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Core is deterministic: argless new Date() reads the wall clock.',
        },
        {
          selector: "CallExpression[callee.name='Date']",
          message: 'Core is deterministic: Date() reads the wall clock.',
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'Core must not touch the DOM.' },
        { name: 'document', message: 'Core must not touch the DOM.' },
        { name: 'navigator', message: 'Core must not touch the DOM.' },
        { name: 'globalThis', message: 'Core must not reach for host globals.' },
        { name: 'location', message: 'Core must not touch the DOM (parse URL params in render/ui).' },
        { name: 'history', message: 'Core must not touch the DOM.' },
        { name: 'localStorage', message: 'Core must not persist state; persistence lives outside core.' },
        { name: 'crypto', message: 'Core must use the seeded PRNG (rng.ts), never crypto randomness.' },
      ],
    },
  },
])
