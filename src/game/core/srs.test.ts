import { describe, expect, it } from 'vitest'
import { createBoard, setCell } from './board'
import { I_KICKS, JLSTZ_KICKS, tryRotate } from './srs'
import type { KickTransition } from './srs'

// Validation tests written BEFORE the kick-table data (CLAUDE.md rule 6).
// Convention: offsets are (x right, y UP) — SPEC §5 tables are already in it
// (they match the canonical SRS verbatim, checked row by row), so the golden
// literals below are a second independent transcription from SPEC §5:
// the data author and this test must agree cell-for-cell.
// Rotation states: 0 = spawn, 1 = R, 2 = 180°, 3 = L.

const TRANSITIONS: readonly KickTransition[] = [
  '0>1', '1>0', '1>2', '2>1', '2>3', '3>2', '3>0', '0>3',
]

const MIRROR_PAIRS: ReadonlyArray<readonly [KickTransition, KickTransition]> = [
  ['0>1', '1>0'],
  ['1>2', '2>1'],
  ['2>3', '3>2'],
  ['3>0', '0>3'],
]

describe('kick tables — structure (before data)', () => {
  it('both tables cover exactly the 8 transitions with 5 tests each, test 1 = (0,0)', () => {
    for (const table of [JLSTZ_KICKS, I_KICKS]) {
      expect(Object.keys(table).sort()).toEqual([...TRANSITIONS].sort())
      for (const transition of TRANSITIONS) {
        const kicks = table[transition]
        expect(kicks).toHaveLength(5)
        expect(kicks[0]).toEqual([0, 0])
      }
    }
  })

  it('keeps every offset small and integer (|dx| ≤ 2, |dy| ≤ 2)', () => {
    for (const table of [JLSTZ_KICKS, I_KICKS]) {
      for (const transition of TRANSITIONS) {
        for (const [dx, dy] of table[transition]) {
          expect(Number.isInteger(dx)).toBe(true)
          expect(Number.isInteger(dy)).toBe(true)
          expect(Math.abs(dx)).toBeLessThanOrEqual(2)
          expect(Math.abs(dy)).toBeLessThanOrEqual(2)
        }
      }
    }
  })

  it('forward and backward transitions are element-wise sign inversions', () => {
    const negate = (v: number): number => (v === 0 ? 0 : -v) // avoid -0 vs +0
    for (const table of [JLSTZ_KICKS, I_KICKS]) {
      for (const [forward, backward] of MIRROR_PAIRS) {
        expect(table[forward].map(([dx, dy]) => [negate(dx), negate(dy)]))
          .toEqual(table[backward])
      }
    }
  })
})

describe('kick tables — golden rows, verbatim from SPEC §5', () => {
  // Structure and symmetry alone pass a CONSISTENTLY mixed-up transcription;
  // only pinning all 16 rows anchors the actual content.
  it('JLSTZ table matches SPEC row for row', () => {
    expect(JLSTZ_KICKS).toEqual({
      '0>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
      '1>0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
      '1>2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
      '2>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
      '2>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
      '3>2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
      '3>0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
      '0>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    })
  })

  it('I table matches SPEC row for row', () => {
    expect(I_KICKS).toEqual({
      '0>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
      '1>0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
      '1>2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
      '2>1': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
      '2>3': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
      '3>2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
      '3>0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
      '0>3': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    })
  })
})

describe('tryRotate — behaviour (kick test index asserted)', () => {
  it('rotates freely in open space via test 1 (0,0)', () => {
    const result = tryRotate(createBoard(), 3, 0, 3, 10, 'cw') // T mid-air
    expect(result).toEqual({ rotation: 1, col: 3, row: 10, kickTest: 1 })
  })

  it('CW then CCW returns to the original state and position in open space', () => {
    const board = createBoard()
    const cw = tryRotate(board, 3, 0, 3, 10, 'cw')
    expect(cw).not.toBeNull()
    if (!cw) return
    const back = tryRotate(board, 3, cw.rotation, cw.col, cw.row, 'ccw')
    expect(back).toEqual({ rotation: 0, col: 3, row: 10, kickTest: 1 })
  })

  it('T against the right wall, L→2 (CCW): kick test 2 (−1,0)', () => {
    // T-L at anchor col 8 occupies cols 8-9; state 2 spans cols 8-10 → test 1
    // leaves the field, test 2 (−1,0) lands the anchor at col 7.
    const result = tryRotate(createBoard(), 3, 3, 8, 10, 'ccw')
    expect(result).toEqual({ rotation: 2, col: 7, row: 10, kickTest: 2 })
  })

  it('T against the left wall, R→2 (CW): kick test 2 (+1,0)', () => {
    // T-R at anchor col −1 occupies cols 0-1; state 2 spans cols −1..1 →
    // test 1 leaves the field, test 2 (+1,0) lands the anchor at col 0.
    const result = tryRotate(createBoard(), 3, 1, -1, 10, 'cw')
    expect(result).toEqual({ rotation: 2, col: 0, row: 10, kickTest: 2 })
  })

  it('vertical I hugging the left wall, R→2: kick test 3 (+2,0)', () => {
    // I-R at anchor −2 is the single column at col 0; horizontal state 2
    // spans cols −2..1 (test 1) and −3..0 (test 2) — both leave the field;
    // test 3 (+2,0) fits at cols 0..3.
    const result = tryRotate(createBoard(), 1, 1, -2, 10, 'cw')
    expect(result).toEqual({ rotation: 2, col: 0, row: 10, kickTest: 3 })
  })

  it('rejects rotation in a width-1 well: all 5 kicks collide', () => {
    // Vertical I in a well of width 1 at col 4: every kick of R→2 lands the
    // horizontal I across the filled band — rotation must be refused.
    const board = createBoard()
    for (let row = 6; row <= 16; row++) {
      for (let col = 0; col < 10; col++) {
        if (col !== 4) setCell(board, col, row, 1)
      }
    }
    expect(tryRotate(board, 1, 1, 2, 9, 'cw')).toBeNull() // I-R cells at col 4, rows 9..12
  })

  it('applies the FIRST fitting kick: test 2 blocked → test 3 wins', () => {
    // T 0→1 at (3,10): test 1 needs (4,10), test 2 (−1,0) needs (3,10) —
    // block both; test 3 (−1,+1) at anchor (2,11) is free.
    const board = createBoard()
    setCell(board, 4, 10, 1)
    setCell(board, 3, 10, 1)
    const result = tryRotate(board, 3, 0, 3, 10, 'cw')
    expect(result).toEqual({ rotation: 1, col: 2, row: 11, kickTest: 3 })
  })

  it('O rotates as a successful no-op without kicks', () => {
    const result = tryRotate(createBoard(), 2, 0, 3, 10, 'cw')
    expect(result).toEqual({ rotation: 1, col: 3, row: 10, kickTest: null })
  })
})
