// Validation tests written BEFORE the transition table (CLAUDE.md rule 6).
// The golden table below is a second, independent transcription of the
// SPEC §10 graph — machine.ts data must match it, not the other way around.

import { describe, expect, it } from 'vitest'
import type { Command } from './gameState'
import {
  GAME_PHASES,
  PHASE_ACTIONS,
  filterCommandsOnPause,
  isCommandAllowed,
  transitionPhase,
  type GamePhase,
  type PhaseAction,
} from './machine'

const ALL_COMMANDS: readonly Command[] = [
  'moveLeft',
  'moveRight',
  'rotateCW',
  'rotateCCW',
  'softDropOn',
  'softDropOff',
  'hardDrop',
  'hold',
]

/** The soft-drop press/release STATE pair — must never be split by gating. */
const SOFT_STATE_COMMANDS: readonly Command[] = ['softDropOn', 'softDropOff']

describe('phase transition table (SPEC §10): invariants before data', () => {
  it('enumerates exactly four unique phases and six unique actions', () => {
    expect([...GAME_PHASES].sort()).toEqual(['gameover', 'menu', 'paused', 'playing'])
    expect([...PHASE_ACTIONS].sort()).toEqual([
      'gameOver',
      'pause',
      'quitToMenu',
      'restart',
      'resume',
      'start',
    ])
  })

  it('is total: every phase x action yields null or a known phase', () => {
    for (const phase of GAME_PHASES) {
      for (const action of PHASE_ACTIONS) {
        const next = transitionPhase(phase, action)
        if (next !== null) {
          expect(GAME_PHASES, `${phase} --${action}--> ${String(next)}`).toContain(next)
        }
      }
    }
  })

  it('has exactly 7 valid transitions (anti-vacuity)', () => {
    let valid = 0
    for (const phase of GAME_PHASES) {
      for (const action of PHASE_ACTIONS) {
        if (transitionPhase(phase, action) !== null) valid++
      }
    }
    expect(valid).toBe(7)
  })

  it('never transitions a phase into itself', () => {
    for (const phase of GAME_PHASES) {
      for (const action of PHASE_ACTIONS) {
        expect(transitionPhase(phase, action), `${phase} --${action}-->`).not.toBe(phase)
      }
    }
  })

  it('reaches every phase from menu (BFS over the table)', () => {
    const seen = new Set<GamePhase>(['menu'])
    const frontier: GamePhase[] = ['menu']
    while (frontier.length > 0) {
      const phase = frontier.pop()
      if (phase === undefined) break
      for (const action of PHASE_ACTIONS) {
        const next = transitionPhase(phase, action)
        if (next !== null && !seen.has(next)) {
          seen.add(next)
          frontier.push(next)
        }
      }
    }
    expect([...seen].sort()).toEqual([...GAME_PHASES].sort())
  })

  it("allows 'gameOver' only from playing and 'start' only from menu", () => {
    for (const phase of GAME_PHASES) {
      expect(transitionPhase(phase, 'gameOver'), `${phase} --gameOver-->`).toBe(
        phase === 'playing' ? 'gameover' : null,
      )
      expect(transitionPhase(phase, 'start'), `${phase} --start-->`).toBe(
        phase === 'menu' ? 'playing' : null,
      )
    }
  })

  it('matches the SPEC §10 graph verbatim (golden)', () => {
    // menu → playing ⇄ paused → gameover → (restart) playing;
    // quit to menu from paused and from gameover.
    const golden: ReadonlyArray<[GamePhase, PhaseAction, GamePhase]> = [
      ['menu', 'start', 'playing'],
      ['playing', 'pause', 'paused'],
      ['playing', 'gameOver', 'gameover'],
      ['paused', 'resume', 'playing'],
      ['paused', 'quitToMenu', 'menu'],
      ['gameover', 'restart', 'playing'],
      ['gameover', 'quitToMenu', 'menu'],
    ]
    for (const [from, action, to] of golden) {
      expect(transitionPhase(from, action), `${from} --${action}-->`).toBe(to)
    }
  })
})

describe('isCommandAllowed: the single gated command sink', () => {
  it('allows every command while playing', () => {
    for (const command of ALL_COMMANDS) {
      expect(isCommandAllowed('playing', command), command).toBe(true)
    }
  })

  it('outside playing passes BOTH soft-drop state commands and drops every one-shot', () => {
    // Both halves of the press/release pair pass in ANY phase: dropping only
    // On leaves the adapter's softOn out of sync with core (a ↓ pressed while
    // paused would keep soft drop dead after resume), dropping only Off
    // strands core soft-dropping at x20 (the phase 5 pairing invariant).
    for (const phase of ['menu', 'paused', 'gameover'] as const) {
      for (const command of ALL_COMMANDS) {
        const expected = SOFT_STATE_COMMANDS.includes(command)
        expect(isCommandAllowed(phase, command), `${phase} / ${command}`).toBe(expected)
      }
    }
  })
})

describe('filterCommandsOnPause: buffer filter on playing → paused', () => {
  it('keeps only soft-drop state commands, preserving their order', () => {
    const buffered: Command[] = [
      'hardDrop',
      'softDropOn',
      'moveLeft',
      'softDropOff',
      'rotateCW',
      'softDropOn',
    ]
    expect(filterCommandsOnPause(buffered)).toEqual(['softDropOn', 'softDropOff', 'softDropOn'])
  })

  it('drops a buffer of pure one-shots entirely', () => {
    expect(filterCommandsOnPause(['hardDrop', 'hold', 'moveRight', 'rotateCCW'])).toEqual([])
  })

  it('returns a fresh array and leaves the input untouched', () => {
    const input: Command[] = ['softDropOff']
    const out = filterCommandsOnPause(input)
    expect(out).toEqual(['softDropOff'])
    expect(out).not.toBe(input)
    expect(input).toEqual(['softDropOff'])
  })

  it('handles an empty buffer', () => {
    expect(filterCommandsOnPause([])).toEqual([])
  })
})
