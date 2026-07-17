// Pure letterbox math (phase 6 CP4): fit content into the available box
// preserving aspect, centered. Unit-tested (project boundary: pure cores get
// unit tests even outside core/). No rounding here — the caller rounds the
// CANVAS size to integers, but the scale itself stays exact float math:
// getCellPx() = CELL_SIZE * scale feeds the phase-5 touch thresholds, and a
// rounded cellPx would shift their physical distances (user addition 2 pins
// the fractional-scale boundaries in the input tests).

export interface Layout {
  scale: number
  offsetX: number
  offsetY: number
}

/**
 * A zero layout means "nothing sensible to show" (display:none, a transient
 * 0-size during relayout): scale 0 collapses the scene invisibly and
 * getCellPx() -> 0 trips the phase-5 cellPx<=0 guards in the touch cores.
 */
const ZERO_LAYOUT: Layout = { scale: 0, offsetX: 0, offsetY: 0 }

export function computeLayout(
  availW: number,
  availH: number,
  contentW: number,
  contentH: number,
): Layout {
  if (
    !Number.isFinite(availW) ||
    !Number.isFinite(availH) ||
    !Number.isFinite(contentW) ||
    !Number.isFinite(contentH) ||
    availW <= 0 ||
    availH <= 0 ||
    contentW <= 0 ||
    contentH <= 0
  ) {
    return { ...ZERO_LAYOUT }
  }
  const scale = Math.min(availW / contentW, availH / contentH)
  return {
    scale,
    offsetX: (availW - contentW * scale) / 2,
    offsetY: (availH - contentH * scale) / 2,
  }
}
