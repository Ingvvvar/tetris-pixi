// T-spin detection (SPEC §12). Validation tests written BEFORE the data:
// the corner geometry and the front-corner table are pinned by invariants
// (and cross-checked against the ACTUAL T-piece geometry) rather than by
// re-transcribing the numbers, so a wrong literal fails here. Golden-board
// behaviour lives in the detection describe block below.

import { describe, expect, it } from 'vitest'
import { BOARD_COLS, BOARD_ROWS } from './constants'
import { createBoard, setCell } from './board'
import { PIECES, type RotationState } from './pieces'
import { detectSpin, isCornerBlocked, T_CORNER_OFFSETS, T_FRONT_CORNERS } from './tspin'

const ROTATIONS: RotationState[] = [0, 1, 2, 3]
const T_ID = 3

const key = (o: readonly [number, number]): string => `${o[0]},${o[1]}`

/**
 * Independent of the front-corner table: the T's "point" cell is the one NOT
 * in the 3-cell straight bar. Grouping the four cells by y (then x) leaves the
 * bar as the group of 3 and the point as the singleton.
 */
function pointCell(rotation: RotationState): readonly [number, number] {
  const cells = PIECES[T_ID].cells[rotation]
  for (const axis of [0, 1] as const) {
    const groups = new Map<number, Array<readonly [number, number]>>()
    for (const c of cells) {
      const g = groups.get(c[axis]) ?? []
      g.push(c)
      groups.set(c[axis], g)
    }
    // The bar is 3 collinear cells on one axis; the point is the singleton
    // on THAT axis. Only trust an axis that actually shows the 3-cell bar.
    if ([...groups.values()].some((g) => g.length === 3)) {
      for (const [, g] of groups) if (g.length === 1) return g[0]
    }
  }
  throw new Error(`no unique point cell for rotation ${rotation}`)
}

describe('T-spin corner geometry (validation before data)', () => {
  it('has exactly 4 distinct corners of the 3x3 bbox centre (1,1)', () => {
    expect(T_CORNER_OFFSETS).toHaveLength(4)
    expect(new Set(T_CORNER_OFFSETS.map(key)).size).toBe(4)
    for (const [x, y] of T_CORNER_OFFSETS) {
      // A corner is a diagonal of the centre: both coords are 0 or 2, never 1.
      expect([0, 2]).toContain(x)
      expect([0, 2]).toContain(y)
    }
  })

  it('never overlaps a T cell in any rotation (corners are the empty diagonals)', () => {
    for (const rot of ROTATIONS) {
      const occupied = new Set(PIECES[T_ID].cells[rot].map(key))
      for (const corner of T_CORNER_OFFSETS) {
        expect(occupied.has(key(corner)), `rot ${rot} corner ${key(corner)}`).toBe(false)
      }
    }
  })

  it('front-corner table: exactly 2 fronts per rotation, each a real corner', () => {
    const cornerSet = new Set(T_CORNER_OFFSETS.map(key))
    for (const rot of ROTATIONS) {
      const fronts = T_FRONT_CORNERS[rot]
      expect(fronts, `rot ${rot}`).toHaveLength(2)
      expect(new Set(fronts.map(key)).size, `rot ${rot} distinct`).toBe(2)
      for (const f of fronts) expect(cornerSet.has(key(f)), `rot ${rot} ${key(f)}`).toBe(true)
    }
  })

  it('back corners are exactly the 2 corners NOT in front (a clean partition)', () => {
    for (const rot of ROTATIONS) {
      const fronts = new Set(T_FRONT_CORNERS[rot].map(key))
      const backs = T_CORNER_OFFSETS.filter((c) => !fronts.has(key(c)))
      expect(backs, `rot ${rot}`).toHaveLength(2)
    }
  })

  it('front corners sit on the side the T points (matches actual T geometry)', () => {
    // The point cell sticks out along one axis to 0 or 2; both front corners
    // must share that extreme coordinate on that axis.
    for (const rot of ROTATIONS) {
      const [px, py] = pointCell(rot)
      const axis = px === 1 ? 1 : 0 // the axis on which the point is extreme (0/2)
      const extreme = axis === 1 ? py : px
      expect([0, 2], `rot ${rot} point ${px},${py}`).toContain(extreme)
      for (const f of T_FRONT_CORNERS[rot]) {
        expect(f[axis], `rot ${rot} front ${key(f)} axis ${axis}`).toBe(extreme)
      }
    }
  })
})

describe('isCornerBlocked (walls/floor block, open sky does not)', () => {
  it('treats side walls and the floor as blocked', () => {
    const b = createBoard()
    expect(isCornerBlocked(b, -1, 5)).toBe(true) // left wall
    expect(isCornerBlocked(b, BOARD_COLS, 5)).toBe(true) // right wall
    expect(isCornerBlocked(b, 5, -1)).toBe(true) // floor
  })

  it('treats above-the-field as OPEN (not blocked) — never throws off the top', () => {
    const b = createBoard()
    expect(isCornerBlocked(b, 5, BOARD_ROWS)).toBe(false)
    expect(isCornerBlocked(b, 5, BOARD_ROWS + 3)).toBe(false)
  })

  it('reads the stack: filled = blocked, empty = open (exact in-field boundaries)', () => {
    const b = createBoard()
    expect(isCornerBlocked(b, 0, 0)).toBe(false)
    expect(isCornerBlocked(b, BOARD_COLS - 1, BOARD_ROWS - 1)).toBe(false)
    setCell(b, 0, 0, 3)
    setCell(b, BOARD_COLS - 1, BOARD_ROWS - 1, 5)
    expect(isCornerBlocked(b, 0, 0)).toBe(true)
    expect(isCornerBlocked(b, BOARD_COLS - 1, BOARD_ROWS - 1)).toBe(true)
  })
})

// --- detectSpin golden boards (canon defined here, before the data) ---
//
// Fixture: a T in rotation 2 (point DOWN) at anchor (col=3, row=5), placed in
// open space so ONLY the cells we fill affect the corners.
//   T cells (board):        (4,5) (5,6) (4,6) (3,6)
//   corners: BL(3,5) BR(5,5) [FRONT, point-down side] · TL(3,7) TR(5,7) [BACK]
// None of the corners overlap the T cells, so the T is always placeable.
const T = 3
const S = 4 // a non-T piece
const ANCHOR = { rot: 2 as RotationState, col: 3, row: 5 }
const BL: [number, number] = [3, 5]
const BR: [number, number] = [5, 5]
const TL: [number, number] = [3, 7]
const TR: [number, number] = [5, 7]

function boardWith(...filled: Array<[number, number]>) {
  const b = createBoard()
  for (const [c, r] of filled) setCell(b, c, r, 7)
  return b
}
const detect = (
  board: ReturnType<typeof createBoard>,
  opts: { piece?: number; lastRotation?: boolean; kick?: number | null } = {},
) =>
  detectSpin(
    board,
    (opts.piece ?? T) as 1 | 2 | 3 | 4 | 5 | 6 | 7,
    ANCHOR.rot,
    ANCHOR.col,
    ANCHOR.row,
    opts.lastRotation ?? true,
    opts.kick ?? 1,
  )

describe('detectSpin (SPEC §12 golden boards)', () => {
  it('FULL: both front corners + one back occupied', () => {
    expect(detect(boardWith(BL, BR, TL))).toBe('full')
  })

  it('FULL: all four corners occupied', () => {
    expect(detect(boardWith(BL, BR, TL, TR))).toBe('full')
  })

  it('MINI: exactly one front + two backs occupied', () => {
    expect(detect(boardWith(BL, TL, TR))).toBe('mini')
  })

  it('NONE: only two corners occupied (below the 3-corner rule)', () => {
    expect(detect(boardWith(BL, TL))).toBe('none')
    expect(detect(boardWith(BL, BR))).toBe('none') // both fronts but only 2 corners
  })

  it('NONE: 3 corners but the last action was NOT a rotation', () => {
    expect(detect(boardWith(BL, BR, TL), { lastRotation: false })).toBe('none')
  })

  it('NONE: a non-T piece never spins, even with all corners occupied', () => {
    expect(detect(boardWith(BL, BR, TL, TR), { piece: S })).toBe('none')
  })

  it('TST promotion: a mini becomes FULL when the last kick was test 5', () => {
    expect(detect(boardWith(BL, TL, TR), { kick: 5 })).toBe('full')
  })

  it('no promotion: the same mini stays mini for a non-5 kick', () => {
    expect(detect(boardWith(BL, TL, TR), { kick: 3 })).toBe('mini')
    expect(detect(boardWith(BL, TL, TR), { kick: null })).toBe('mini')
  })

  it('promotion never upgrades a NON-spin (under 3 corners) to full', () => {
    expect(detect(boardWith(BL, TL), { kick: 5 })).toBe('none')
  })

  it('open sky above the field cannot supply a corner (top-row negative)', () => {
    // T rot 2 at row 38: back corners TL/TR land on row 40 (sky, never blocked),
    // so at most the two front corners can block → under the 3-corner rule.
    const b = createBoard()
    setCell(b, 3, 38, 7) // BL front
    setCell(b, 5, 38, 7) // BR front
    expect(detectSpin(b, T, 2, 3, 38, true, 1)).toBe('none')
  })
})
