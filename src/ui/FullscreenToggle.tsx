import { useEffect, useState } from 'react'

/**
 * Fullscreen toggle (phase 8 task 3), shown in the menu and pause settings.
 * Requests fullscreen on the document element from the click gesture; when
 * already fullscreen a click exits (Esc also exits — the browser handles that
 * key itself, and the `fullscreenchange` listener keeps the label in sync
 * either way). A rejected request is swallowed (we stay windowed).
 *
 * Feature-detected: browsers without the Fullscreen API on the root element
 * (notably iOS Safari, which only fullscreens <video>) render nothing — there
 * the PWA "add to home screen" / standalone display is the fullscreen path.
 * Drops focus after a click so a following Space hard-drops, mirroring CrtToggle.
 */
const CAN_FULLSCREEN =
  typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function'

export function FullscreenToggle() {
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && document.fullscreenElement !== null,
  )

  useEffect(() => {
    const onChange = (): void => setIsFullscreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  if (!CAN_FULLSCREEN) return null

  return (
    <button
      type="button"
      className="settings-toggle"
      data-testid="fullscreen-toggle"
      role="switch"
      aria-checked={isFullscreen}
      onClick={(e) => {
        e.currentTarget.blur()
        if (document.fullscreenElement !== null) {
          void document.exitFullscreen().catch(() => {})
        } else {
          void document.documentElement.requestFullscreen().catch(() => {})
        }
      }}
    >
      Fullscreen: {isFullscreen ? 'On' : 'Off'}
    </button>
  )
}
