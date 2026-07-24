// Personal records (phase 9) — OUTSIDE core (CLAUDE.md rule 1: core stays pure
// and deterministic; persistence and record comparison live here). The record
// comparison is pure and unit-tested; the localStorage wrappers are thin env
// glue (same boundary as settings.ts mute/CRT), browser-verified. Records store
// the run's INTEGER tickCount, never ms: Sprint records compare times for
// equality/less-than, and a float TICK_MS would risk a last-digit drift between
// the recorded and compared value (the phase-4 gravity-curve discipline).

import type { GameMode } from './core/modes'
import { formatTime } from './stats'

/** A completed run's stored/compared result. `timeTicks` is the final tickCount. */
export interface RunResult {
  score: number
  lines: number
  level: number
  timeTicks: number
  /** Reached the mode's goal (Sprint: 40 lines; Ultra: time up). Marathon: n/a. */
  completed: boolean
}

const recordKey = (mode: GameMode): string => `tetris-record-${mode}`

/**
 * Is `candidate` a better record than `prev` for this mode? A Sprint DNF
 * (completed=false) is NEVER a record — a top-out before 40 lines is a failed
 * attempt, not a time. Marathon/Ultra ignore `completed` (Ultra top-out counts).
 * prev=null → any eligible candidate is the first record.
 */
export function isBetter(mode: GameMode, candidate: RunResult, prev: RunResult | null): boolean {
  if (mode === 'sprint' && !candidate.completed) return false // DNF
  if (prev === null) return true // first eligible result
  return mode === 'sprint' ? candidate.timeTicks < prev.timeTicks : candidate.score > prev.score
}

function isRunResult(x: unknown): x is RunResult {
  if (typeof x !== 'object' || x === null) return false
  const r = x as Record<string, unknown>
  const num = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v)
  return (
    num(r.score) && num(r.lines) && num(r.level) && num(r.timeTicks) && typeof r.completed === 'boolean'
  )
}

/**
 * Pure: parse a raw stored string into a record, or null. Degrades on anything
 * unexpected (missing key, empty, corrupt JSON, foreign shape) — never throws —
 * so a bad value just reads as "no record yet".
 */
export function parseRecord(raw: string | null): RunResult | null {
  if (raw === null || raw === '') return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  return isRunResult(value) ? value : null
}

export function loadRecord(mode: GameMode): RunResult | null {
  try {
    return parseRecord(localStorage.getItem(recordKey(mode)))
  } catch {
    return null // storage unavailable → no record
  }
}

export function saveRecord(mode: GameMode, result: RunResult): void {
  try {
    localStorage.setItem(recordKey(mode), JSON.stringify(result))
  } catch {
    // storage unavailable: the record just isn't persisted this session
  }
}

/**
 * Submit a finished run: persists it if it beats the stored record. Returns the
 * standing best after the run (the candidate if new, else the previous record —
 * null if there is none, e.g. a Sprint DNF with no prior record) and whether it
 * set a new record (drives the CP4 celebration).
 */
/** The mode's headline metric, formatted for display: Sprint = time, else score. */
export function formatRecordValue(mode: GameMode, record: RunResult): string {
  return mode === 'sprint' ? formatTime(record.timeTicks) : String(record.score)
}

export function submitRun(mode: GameMode, candidate: RunResult): { best: RunResult | null; isNew: boolean } {
  const prev = loadRecord(mode)
  const isNew = isBetter(mode, candidate, prev)
  if (isNew) saveRecord(mode, candidate)
  return { best: isNew ? candidate : prev, isNew }
}
