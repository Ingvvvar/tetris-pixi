// CRT post-process for the canvas (phase 8 CP1): a single-pass GLSL filter on
// the Pixi stage doing radial chromatic aberration + a cheap 4-tap "phosphor"
// bloom. NO geometric distortion — every sample offset is a fixed, tiny, radial
// colour shift, so the well's visual geometry (and thus the px→column touch
// hit-testing, which reads finger position, not rendered pixels) is unchanged.
// The DOM half (scanlines/vignette/flicker/noise) lives in ui/CrtOverlay.tsx.

import { Filter } from 'pixi.js'

/** Radial RGB split, in UV units (≈1.6px at the well's scale) — kept subtle. */
const ABERRATION = 0.0016
/** Bloom mix when enabled (full mode); 0 disables the extra taps entirely. */
const BLOOM_STRENGTH = 0.4

// The standard Pixi v8 filter vertex shader (maps the input frame to clip
// space) — required by the GlProgram type even though the runtime would
// default it. No geometry is touched here; the CRT effect is all in the frag.
const VERTEX = `
in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

vec4 filterVertexPosition(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord(void) {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
}
`

const FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uAberration;
uniform float uBloom;

void main(void) {
  vec2 uv = vTextureCoord;
  vec2 off = (uv - vec2(0.5)) * uAberration;
  vec4 c = texture(uTexture, uv);
  float r = texture(uTexture, uv + off).r;
  float b = texture(uTexture, uv - off).b;
  vec3 col = vec3(r, c.g, b);
  if (uBloom > 0.0) {
    vec2 e = vec2(0.0022);
    vec3 glow = texture(uTexture, uv + vec2(e.x, 0.0)).rgb
              + texture(uTexture, uv - vec2(e.x, 0.0)).rgb
              + texture(uTexture, uv + vec2(0.0, e.y)).rgb
              + texture(uTexture, uv - vec2(0.0, e.y)).rgb;
    col += glow * 0.25 * uBloom;
  }
  finalColor = vec4(col, c.a);
}
`

export interface CrtFilter {
  readonly filter: Filter
  /** Toggle the bloom taps (full mode only) without rebuilding the shader. */
  setBloom(on: boolean): void
  destroy(): void
}

export function createCrtFilter(): CrtFilter {
  const filter = Filter.from({
    gl: { vertex: VERTEX, fragment: FRAGMENT },
    resources: {
      crtUniforms: {
        uAberration: { value: ABERRATION, type: 'f32' },
        uBloom: { value: 0, type: 'f32' },
      },
    },
  })
  return {
    filter,
    setBloom(on: boolean): void {
      filter.resources.crtUniforms.uniforms.uBloom = on ? BLOOM_STRENGTH : 0
    },
    destroy(): void {
      filter.destroy()
    },
  }
}
