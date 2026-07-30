// Frame-loop crash guard (phase 10, showcase-pass finding).
//
// Pixi drives the whole frame from ticker listeners, and `Ticker._tick` only
// re-requests the next animation frame AFTER `update()` has returned — so ONE
// uncaught throw out of ANY listener cancels the rAF chain permanently. What
// the player gets is not an error: it is a live HUD over a game that stopped
// forever (status still `playing`, tickCount frozen at 0). That is exactly the
// symptom caught during the showcase pass, thrown from Pixi's filter pipeline
// while the GPU context was still cold — rare, unreproducible here, and a
// lottery on a public deploy where the driver is the visitor's.
//
// The guard turns a silent freeze into a graded, VISIBLE failure:
//   1st throw — retry the frame without the most fragile thing in it (the CRT
//               post-process) and keep playing;
//   2nd throw — the frame is unrecoverable: stop calling it (a listener that
//               throws 60×/s only floods the console) and tell the player.
//
// console.error stays on both paths: the developer needs the stack. The defect
// was never the logging, it was the silence toward the PLAYER.

export interface FrameGuardHandlers {
  /** First failure: strip the fragile effect. Runs once, before the retry. */
  onDegrade(error: unknown): void
  /** Second failure: the loop is stopped — surface it in the UI. Runs once. */
  onFatal(error: unknown): void
}

/** Recovery must never be the thing that throws — it is the last line of defence. */
function runHandler(handler: (error: unknown) => void, error: unknown): void {
  try {
    handler(error)
  } catch (handlerError) {
    console.error('frame guard: recovery handler threw', handlerError)
  }
}

/**
 * Wraps a per-frame callback so a throw degrades the frame instead of killing
 * the render loop. Generic in the argument so the handler is testable without
 * a Pixi Ticker; the call site passes `(ticker: Ticker) => void`.
 */
export function guardFrame<A>(
  frame: (arg: A) => void,
  handlers: FrameGuardHandlers,
): (arg: A) => void {
  let failures = 0
  return (arg: A): void => {
    if (failures >= 2) return // stopped: the player already has the panel
    try {
      frame(arg)
    } catch (error) {
      failures++
      if (failures === 1) {
        console.error('Frame error — dropping the CRT filter and continuing', error)
        runHandler(handlers.onDegrade, error)
      } else {
        console.error('Frame error after degrading — stopping the render loop', error)
        runHandler(handlers.onFatal, error)
      }
    }
  }
}
