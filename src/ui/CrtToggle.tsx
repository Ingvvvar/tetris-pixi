/**
 * CRT effects toggle (phase 8 CP1), shown in the menu and pause settings.
 * Persisted across sessions; drops focus after a click so a following Space
 * hard-drops instead of re-toggling (mirrors the HUD mute/pause buttons).
 *
 * `unavailable` (phase 10): the renderer threw and the frame guard stripped the
 * post-process. The effects are gone for this session and cannot be re-armed,
 * so the control says exactly that — a toggle reading "On" over dropped effects
 * would be a silent lie, which is the very defect this guard exists to avoid.
 */
export function CrtToggle({
  enabled,
  unavailable = false,
  onToggle,
}: {
  enabled: boolean
  unavailable?: boolean
  onToggle: () => void
}) {
  const on = enabled && !unavailable
  return (
    <button
      type="button"
      className="settings-toggle"
      data-testid="crt-toggle"
      role="switch"
      aria-checked={on}
      disabled={unavailable}
      title={unavailable ? 'The renderer dropped the CRT effects after a graphics error' : undefined}
      onClick={(e) => {
        e.currentTarget.blur()
        onToggle()
      }}
    >
      CRT effects: {unavailable ? 'Unavailable' : on ? 'On' : 'Off'}
    </button>
  )
}
