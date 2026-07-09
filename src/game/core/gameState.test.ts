import { describe, expect, it } from 'vitest'
import { createGame, tickGame, type GameState } from './gameState'

const SEED = 20260709

/** Runs totalTicks in frame-sized chunks (cycled), snapshotting the final state. */
function chunkedRun(chunkSizes: number[], totalTicks: number): GameState {
  const game = createGame(SEED)
  let done = 0
  for (let i = 0; done < totalTicks; i++) {
    const chunk = Math.min(chunkSizes[i % chunkSizes.length], totalTicks - done)
    for (let t = 0; t < chunk; t++) tickGame(game)
    done += chunk
  }
  // tickGame mutates: snapshot by value, never by reference.
  return structuredClone(game)
}

describe('game state (phase 1: tick-counting scaffold)', () => {
  it('creates an identical, independent initial state for the same seed', () => {
    const a = createGame(SEED)
    const b = createGame(SEED)
    expect(b).toEqual(a)
    expect(b).not.toBe(a)
  })

  it('counts ticks and returns an events array', () => {
    const game = createGame(SEED)
    const events = tickGame(game)
    expect(Array.isArray(events)).toBe(true)
    expect(game.tickCount).toBe(1)
    tickGame(game)
    expect(game.tickCount).toBe(2)
  })

  it('reaches a deep-equal state after 600 ticks regardless of chunking', () => {
    const oneByOne = chunkedRun([1], 600)
    const bigFrames = chunkedRun([60], 600)
    const ragged = chunkedRun([1, 3, 7, 2, 13, 40], 600)
    expect(bigFrames).toEqual(oneByOne)
    expect(ragged).toEqual(oneByOne)
    expect(oneByOne.tickCount).toBe(600)
  })
})
