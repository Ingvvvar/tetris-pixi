/**
 * CRT effects toggle (phase 8 CP1), shown in the menu and pause settings.
 * Persisted across sessions; drops focus after a click so a following Space
 * hard-drops instead of re-toggling (mirrors the HUD mute/pause buttons).
 */
export function CrtToggle({ enabled, onToggle }: { enabled: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="settings-toggle"
      data-testid="crt-toggle"
      role="switch"
      aria-checked={enabled}
      onClick={(e) => {
        e.currentTarget.blur()
        onToggle()
      }}
    >
      CRT effects: {enabled ? 'On' : 'Off'}
    </button>
  )
}
