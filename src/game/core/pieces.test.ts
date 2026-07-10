import { describe, expect, it } from 'vitest'
import { isPieceId, PIECES, PIECE_IDS } from './pieces'
import type { CellOffset, PieceDef } from './pieces'

// Validation tests written BEFORE the piece data (CLAUDE.md rule 6).
// Coordinate convention: x right, y UP inside the bounding box — matching the
// sign convention of the SRS kick tables in SPEC §5. All golden literals below
// were hand-converted from the standard SRS diagrams (which are drawn y-down):
// y_up = size − 1 − y_down.

/** CW rotation inside an n×n bbox, defined here independently of the data. */
function rotateCW(cell: CellOffset, size: number): CellOffset {
  const [x, y] = cell
  return [y, size - 1 - x]
}

/** Canonical form for set-comparison of cell lists. */
function sortCells(cells: readonly CellOffset[]): CellOffset[] {
  return [...cells].map(([x, y]): CellOffset => [x, y]).sort(
    (a, b) => a[0] - b[0] || a[1] - b[1],
  )
}

function allPieces(): PieceDef[] {
  return PIECE_IDS.map((id) => PIECES[id])
}

describe('piece ids', () => {
  it('has exactly 7 pieces with unique ids 1..7 (0 is the empty cell)', () => {
    expect(PIECE_IDS).toHaveLength(7)
    expect([...PIECE_IDS].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7])
    for (const id of PIECE_IDS) {
      expect(PIECES[id].id).toBe(id)
    }
  })

  it('isPieceId accepts exactly the ids 1..7', () => {
    for (const id of PIECE_IDS) expect(isPieceId(id)).toBe(true)
    for (const bad of [0, 8, -1, 3.5, NaN]) expect(isPieceId(bad)).toBe(false)
  })

  it('has unique names covering I, O, T, S, Z, J, L', () => {
    const names = allPieces().map((p) => p.name)
    expect([...names].sort()).toEqual(['I', 'J', 'L', 'O', 'S', 'T', 'Z'])
  })

  it('uses a 4x4 bbox for I and O and 3x3 for the rest', () => {
    for (const piece of allPieces()) {
      expect(piece.size).toBe(piece.name === 'I' || piece.name === 'O' ? 4 : 3)
    }
  })
})

describe('piece cell invariants', () => {
  it('every piece has 4 rotation states of exactly 4 pairwise-distinct cells', () => {
    for (const piece of allPieces()) {
      expect(piece.cells).toHaveLength(4)
      for (const state of piece.cells) {
        expect(state).toHaveLength(4)
        const keys = new Set(state.map(([x, y]) => `${x},${y}`))
        expect(keys.size).toBe(4)
      }
    }
  })

  it('every cell offset lies inside the bounding box', () => {
    for (const piece of allPieces()) {
      for (const state of piece.cells) {
        for (const [x, y] of state) {
          expect(Number.isInteger(x)).toBe(true)
          expect(Number.isInteger(y)).toBe(true)
          expect(x).toBeGreaterThanOrEqual(0)
          expect(x).toBeLessThan(piece.size)
          expect(y).toBeGreaterThanOrEqual(0)
          expect(y).toBeLessThan(piece.size)
        }
      }
    }
  })
})

describe('rotation-state connectivity', () => {
  // O is excluded by definition: per SRS it does not rotate, so its states are
  // four identical tables and are NOT 90° rotations of each other.
  it('for all pieces except O, each state is the CW rotation of the previous one', () => {
    for (const piece of allPieces().filter((p) => p.name !== 'O')) {
      for (let r = 0; r < 4; r++) {
        const rotated = piece.cells[r].map((c) => rotateCW(c, piece.size))
        expect(sortCells(rotated), `${piece.name}: state ${r} → ${(r + 1) % 4}`)
          .toEqual(sortCells(piece.cells[(r + 1) % 4]))
      }
    }
  })

  it('O has four identical rotation states', () => {
    const o = allPieces().find((p) => p.name === 'O')
    expect(o).toBeDefined()
    if (!o) return
    for (let r = 1; r < 4; r++) {
      expect(sortCells(o.cells[r])).toEqual(sortCells(o.cells[0]))
    }
  })
})

describe('golden shapes (hand-converted from the standard SRS reference)', () => {
  // Spawn states, flat side down. In the y-down SRS diagrams JLSTZ occupy the
  // TOP two bbox rows (y_up 1..2), I occupies the second row from the top
  // (y_up 2), O the top two rows of its 4x4 (y_up 2..3).
  const spawnShapes: Record<PieceDef['name'], CellOffset[]> = {
    I: [[0, 2], [1, 2], [2, 2], [3, 2]],
    O: [[1, 2], [2, 2], [1, 3], [2, 3]],
    T: [[1, 2], [0, 1], [1, 1], [2, 1]],
    S: [[1, 2], [2, 2], [0, 1], [1, 1]],
    Z: [[0, 2], [1, 2], [1, 1], [2, 1]],
    J: [[0, 2], [0, 1], [1, 1], [2, 1]],
    L: [[2, 2], [0, 1], [1, 1], [2, 1]],
  }

  it('spawn (state 0) shapes match the SRS reference for all 7 pieces', () => {
    for (const piece of allPieces()) {
      expect(sortCells(piece.cells[0]), piece.name)
        .toEqual(sortCells(spawnShapes[piece.name]))
    }
  })

  // R states of T and I anchor the CW direction: if both the data author and
  // the rotateCW helper flipped the direction the same way, the connectivity
  // test above would still pass — these literals would not.
  it('T in state R is the vertical bar at x=1 plus a right nub', () => {
    const t = allPieces().find((p) => p.name === 'T')
    expect(t).toBeDefined()
    if (!t) return
    expect(sortCells(t.cells[1]))
      .toEqual(sortCells([[1, 0], [1, 1], [1, 2], [2, 1]]))
  })

  it('I in state R is the full column at x=2', () => {
    const i = allPieces().find((p) => p.name === 'I')
    expect(i).toBeDefined()
    if (!i) return
    expect(sortCells(i.cells[1]))
      .toEqual(sortCells([[2, 0], [2, 1], [2, 2], [2, 3]]))
  })
})
