import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  formatRecordValue,
  isBetter,
  loadRecord,
  parseRecord,
  saveRecord,
  submitRun,
  type RunResult,
} from './records'

function result(over: Partial<RunResult> = {}): RunResult {
  return { score: 1000, lines: 10, level: 2, timeTicks: 3600, completed: true, ...over }
}

/** In-memory localStorage (the node test env has none). */
function stubStorage(): void {
  const map = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  })
}

describe('isBetter — record comparison by mode', () => {
  it('marathon/ultra: higher score wins; first result is a record; equal is not better', () => {
    for (const mode of ['marathon', 'ultra'] as const) {
      expect(isBetter(mode, result({ score: 500 }), null)).toBe(true)
      expect(isBetter(mode, result({ score: 500 }), result({ score: 400 }))).toBe(true)
      expect(isBetter(mode, result({ score: 400 }), result({ score: 500 }))).toBe(false)
      expect(isBetter(mode, result({ score: 500 }), result({ score: 500 }))).toBe(false)
    }
  })

  it('sprint: FEWER ticks win; first completed result is a record; equal is not better', () => {
    expect(isBetter('sprint', result({ timeTicks: 3000 }), null)).toBe(true)
    expect(isBetter('sprint', result({ timeTicks: 3000 }), result({ timeTicks: 3600 }))).toBe(true)
    expect(isBetter('sprint', result({ timeTicks: 3600 }), result({ timeTicks: 3000 }))).toBe(false)
    expect(isBetter('sprint', result({ timeTicks: 3000 }), result({ timeTicks: 3000 }))).toBe(false)
  })

  it('min-vs-max order: the SAME numbers give opposite winners for sprint vs marathon', () => {
    const lower = result({ score: 100, timeTicks: 100 })
    const higher = result({ score: 200, timeTicks: 200 })
    expect(isBetter('marathon', higher, lower)).toBe(true) // higher score
    expect(isBetter('marathon', lower, higher)).toBe(false)
    expect(isBetter('sprint', lower, higher)).toBe(true) // fewer ticks
    expect(isBetter('sprint', higher, lower)).toBe(false)
  })

  it('sprint DNF is NEVER a record, even with far fewer ticks than the record', () => {
    const dnf = result({ timeTicks: 1, completed: false })
    expect(isBetter('sprint', dnf, null)).toBe(false)
    expect(isBetter('sprint', dnf, result({ timeTicks: 9999 }))).toBe(false)
  })

  it('completed is ignored for marathon/ultra — a top-out result still counts (Ultra)', () => {
    expect(isBetter('ultra', result({ score: 500, completed: false }), null)).toBe(true)
    expect(isBetter('marathon', result({ score: 500, completed: false }), result({ score: 400 }))).toBe(
      true,
    )
  })
})

describe('formatRecordValue — the headline metric per mode', () => {
  it('sprint shows the time as MM:SS.d', () => {
    expect(formatRecordValue('sprint', result({ timeTicks: 3594 }))).toBe('0:59.9')
    expect(formatRecordValue('sprint', result({ timeTicks: 35994 }))).toBe('9:59.9')
  })
  it('marathon/ultra show the score', () => {
    expect(formatRecordValue('marathon', result({ score: 12345 }))).toBe('12345')
    expect(formatRecordValue('ultra', result({ score: 9999 }))).toBe('9999')
  })
})

describe('parseRecord — degrade gracefully, never throw', () => {
  it('round-trips a valid record', () => {
    const r = result()
    expect(parseRecord(JSON.stringify(r))).toEqual(r)
  })
  it('null (missing key) → null', () => expect(parseRecord(null)).toBeNull())
  it('empty string → null', () => expect(parseRecord('')).toBeNull())
  it('corrupt JSON → null', () => expect(parseRecord('{not json')).toBeNull())
  it('foreign / wrong-shape values → null', () => {
    expect(parseRecord('{"foo":1}')).toBeNull()
    expect(parseRecord('{"score":"x","lines":1,"level":1,"timeTicks":1,"completed":true}')).toBeNull()
    expect(parseRecord('null')).toBeNull()
    expect(parseRecord('42')).toBeNull()
    expect(parseRecord('[1,2,3]')).toBeNull()
  })
  it('non-finite numbers → null (Number.isFinite guard)', () => {
    expect(parseRecord('{"score":null,"lines":1,"level":1,"timeTicks":1,"completed":true}')).toBeNull()
  })
})

describe('loadRecord / saveRecord / submitRun (stubbed storage)', () => {
  beforeEach(stubStorage)
  afterEach(() => vi.unstubAllGlobals())

  it('save then load round-trips, per independent mode key', () => {
    saveRecord('marathon', result({ score: 1234 }))
    expect(loadRecord('marathon')).toEqual(result({ score: 1234 }))
    expect(loadRecord('sprint')).toBeNull()
  })

  it('submitRun: first run is a record and persists', () => {
    const { best, isNew } = submitRun('marathon', result({ score: 500 }))
    expect(isNew).toBe(true)
    expect(best).toEqual(result({ score: 500 }))
    expect(loadRecord('marathon')).toEqual(result({ score: 500 }))
  })

  it('submitRun: beating the record updates it', () => {
    submitRun('marathon', result({ score: 500 }))
    const { isNew, best } = submitRun('marathon', result({ score: 900 }))
    expect(isNew).toBe(true)
    expect(best?.score).toBe(900)
    expect(loadRecord('marathon')?.score).toBe(900)
  })

  it('submitRun: NOT beating keeps the old record', () => {
    submitRun('marathon', result({ score: 900 }))
    const { isNew, best } = submitRun('marathon', result({ score: 500 }))
    expect(isNew).toBe(false)
    expect(best?.score).toBe(900)
    expect(loadRecord('marathon')?.score).toBe(900)
  })

  it('submitRun: a Sprint DNF never records, even if faster than the record', () => {
    submitRun('sprint', result({ timeTicks: 5000, completed: true }))
    const { isNew, best } = submitRun('sprint', result({ timeTicks: 100, completed: false }))
    expect(isNew).toBe(false)
    expect(best?.timeTicks).toBe(5000)
    expect(loadRecord('sprint')?.timeTicks).toBe(5000)
  })

  it('a corrupt stored value degrades to "no record" — the next run records', () => {
    localStorage.setItem('tetris-record-marathon', '{corrupt')
    expect(loadRecord('marathon')).toBeNull()
    expect(submitRun('marathon', result({ score: 1 })).isNew).toBe(true)
  })

  it('records store integer ticks → two equal Sprint runs are bit-identical', () => {
    const a = submitRun('sprint', result({ timeTicks: 3594, completed: true }))
    vi.unstubAllGlobals()
    stubStorage()
    const b = submitRun('sprint', result({ timeTicks: 3594, completed: true }))
    expect(a.best?.timeTicks).toBe(b.best?.timeTicks)
    expect(Number.isInteger(a.best?.timeTicks)).toBe(true)
  })
})
