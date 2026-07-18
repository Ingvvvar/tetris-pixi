// Row-collapse animation state (phase 7 CP3). Pure & unit-tested: no Pixi.
// After a clear, redrawPieces draws the POST-clear board; the tracker tells
// the renderer how many rows HIGHER each row must be drawn right now so the
// stack visually slides down into place. Visual-only: core state never sees
// this. Timings are effect-local constants, not gameplay constants.

export const COLLAPSE_MS = 120

interface ActiveCollapse {
  /** Cleared row indices (ascending) in the board of THIS collapse's time. */
  rows: number[]
  elapsedMs: number
}

export interface CollapseTracker {
  /** Register a clear (linesCleared.rows — pre-clear indices, any order). */
  add(clearedRows: readonly number[]): void
  update(deltaMs: number): void
  /** Rows to draw post-clear row `row` HIGHER than at rest (≥ 0, eased). */
  offsetRows(row: number): number
  readonly active: boolean
  reset(): void
}

/**
 * k(r) per the reviewed plan: how many cleared rows sit at-or-below the
 * pre-clear position of post-clear row r — a scan over sorted cleared rows
 * ("k++ while cᵢ ≤ r + k", each match shifts r's pre-clear position up one).
 */
function shiftFor(sortedClearedRows: readonly number[], row: number): number {
  let k = 0
  for (const cleared of sortedClearedRows) {
    if (cleared <= row + k) k++
    else break
  }
  return k
}

/** Remaining-offset factor: 1 − easeOutCubic(p) = (1−p)³ (1 at start, 0 at end). */
function remaining(elapsedMs: number, durationMs: number): number {
  const inv = 1 - elapsedMs / durationMs
  return inv * inv * inv
}

export function createCollapseTracker(durationMs = COLLAPSE_MS): CollapseTracker {
  /** Chronological order (oldest first); offsetRows walks it newest→oldest. */
  const collapses: ActiveCollapse[] = []

  return {
    add(clearedRows) {
      if (clearedRows.length === 0) return
      collapses.push({ rows: [...clearedRows].sort((a, b) => a - b), elapsedMs: 0 })
    },

    update(deltaMs) {
      if (deltaMs <= 0) return // timer glitch: never advance nor rewind
      for (let i = collapses.length - 1; i >= 0; i--) {
        collapses[i].elapsedMs += deltaMs
        if (collapses[i].elapsedMs >= durationMs) collapses.splice(i, 1)
      }
    },

    offsetRows(row) {
      // Each collapse's rows index the board of its own time, so the row is
      // chain-mapped through every NEWER collapse first (mapped += its k)
      // before an older collapse's k is looked up — see collapse.test.ts
      // for the stale-index pin.
      let offset = 0
      let mapped = row
      for (let i = collapses.length - 1; i >= 0; i--) {
        const k = shiftFor(collapses[i].rows, mapped)
        offset += k * remaining(collapses[i].elapsedMs, durationMs)
        mapped += k
      }
      return offset
    },

    get active() {
      return collapses.length > 0
    },

    reset() {
      collapses.length = 0
    },
  }
}
