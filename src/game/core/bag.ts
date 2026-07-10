// 7-bag randomizer (SPEC §3): a bag of all 7 pieces, shuffled with
// Fisher-Yates on the seeded PRNG. Canonical form (pinned by golden tests):
// start from [1..7] in id order, i = 6..1, j = nextIntBelow(state, i + 1),
// swap; pieces are drawn from index 0 by the caller (gameState).

import { PIECE_IDS } from './pieces'
import type { PieceId } from './pieces'
import { nextIntBelow } from './rng'

export interface BagResult {
  state: number
  bag: PieceId[]
}

export function refillBag(rngState: number): BagResult {
  const bag = [...PIECE_IDS]
  let state = rngState
  for (let i = bag.length - 1; i >= 1; i--) {
    const r = nextIntBelow(state, i + 1)
    state = r.state
    ;[bag[i], bag[r.value]] = [bag[r.value], bag[i]]
  }
  return { state, bag }
}
