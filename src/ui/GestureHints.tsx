/**
 * Animated touch onboarding (phase 8 CP3). Three gesture glyphs — drag to move,
 * tap to rotate, flick down to drop — each with a small CSS-animated "finger"
 * dot so the control scheme reads at a glance without prose. Shown on the menu
 * beside the keyboard hint. All motion is compositor-only (transform/opacity);
 * reduced motion freezes the finger while the glyphs stay legible.
 */

interface Gesture {
  key: string
  glyph: string
  verb: string
  what: string
}

const GESTURES: Gesture[] = [
  { key: 'drag', glyph: 'gesture-drag', verb: 'Drag', what: 'move' },
  { key: 'tap', glyph: 'gesture-tap', verb: 'Tap', what: 'rotate' },
  { key: 'flick', glyph: 'gesture-flick', verb: 'Flick', what: 'drop' },
  { key: 'swipe', glyph: 'gesture-swipe', verb: 'Swipe up', what: 'hold' },
]

export function GestureHints() {
  return (
    <ul className="gesture-hints" aria-label="Touch controls">
      {GESTURES.map((g) => (
        <li className="gesture" key={g.key}>
          <span className={`gesture-glyph ${g.glyph}`} aria-hidden="true">
            <i className="gesture-finger" />
          </span>
          <span className="gesture-label">
            <b>{g.verb}</b>
            {g.what}
          </span>
        </li>
      ))}
    </ul>
  )
}
