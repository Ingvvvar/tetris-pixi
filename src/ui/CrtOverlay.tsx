import type { CrtConfig } from '../game/settings'

/**
 * The DOM half of the CRT effect (phase 8 CP1): scanlines, vignette, flicker
 * and noise as a full-screen overlay. It sits UNDER the HUD/overlays in the
 * z-stack (so text stays crisp) and is `pointer-events: none`, so it never
 * touches the px→column hit-testing. Chromatic aberration and bloom are the
 * Pixi half (render/crt.ts); this component owns only the CSS-cheap effects.
 */
export function CrtOverlay({ config }: { config: CrtConfig }) {
  const anyCss = config.scanlines || config.vignette || config.flicker || config.noise
  if (!anyCss) return null
  const classes = ['crt']
  if (config.scanlines) classes.push('crt--scanlines')
  if (config.vignette) classes.push('crt--vignette')
  if (config.flicker) classes.push('crt--flicker')
  return (
    <div className={classes.join(' ')} aria-hidden="true" data-testid="crt-overlay">
      {config.noise && <div className="crt-noise" />}
    </div>
  )
}
