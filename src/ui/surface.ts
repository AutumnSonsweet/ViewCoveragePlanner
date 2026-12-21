/** The model as the page draws it: plain, or coloured by how many cameras see it. */
import { BufferAttribute, type BufferGeometry, Color, GLSL3, ShaderMaterial, Vector3 } from 'three';
import { COLOURS } from './colours.ts';

const VERTEX = `
in vec4 shade;
in vec4 cover;
// No more than these two: with a million triangles it is what is handed on that takes the time.
out vec4 vShade;
out vec4 vMissed;
void main() {
  vShade = vec4((normalMatrix * shade.xyz).xy, shade.w, cover.x);
  // How much is missed, and for the place in the triangle: one at the first corner, and one at
  // the second.
  float own = cover.z * 255.0 / 127.0 - 128.0 / 127.0;
  vMissed = vec4(cover.y, own, cover.w < 0.25, abs(cover.w - 0.5) < 0.25);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = `
precision highp float;
uniform vec3 missed;
uniform vec3 seen[4];
uniform vec3 plain;
uniform vec3 from;
uniform vec4 light;
uniform float coloured;
uniform float faded;
uniform bool oneSided;
in vec4 vShade;
in vec4 vMissed;
out vec4 colour;

/**
 * How far the place is among what no camera sees: even from corner to corner, and raised or
 * lowered towards the middle, so that there it is what the triangle itself says.
 */
float missing() {
  vec2 part = vMissed.zw;
  return vMissed.x + 3.0 * min(min(part.x, part.y), 1.0 - part.x - part.y) * vMissed.y;
}

vec3 toScreen(vec3 c) {
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  bool back = !gl_FrontFacing;
  // The side that is seen faces the eye.
  vec2 across = back ? -vShade.xy : vShade.xy;
  vec3 n = normalize(vec3(across, sqrt(max(1.0 - dot(across, across), 0.0))));
  float open = mix(1.0, vShade.z, light.y);
  float lit = light.x * (0.8 + 0.2 * n.y) * open
    + light.z * max(dot(n, from), 0.0) * (0.4 + 0.6 * open);
  lit *= 1.0 - light.w * pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);

  vec3 base = back && oneSided ? plain * 0.5 : plain;
  if (coloured > 0.5 && !(back && oneSided)) {
    float tone = clamp(vShade.w, 0.0, 1.0) * 3.0;
    int below = int(min(tone, 2.0));
    base = mix(seen[below], seen[below + 1], tone - float(below));
    // The line between is where half of what is around is missed, a pixel wide.
    float amount = missing();
    float width = min(fwidth(amount), 0.5) * 0.7;
    float miss = smoothstep(0.5 - width, 0.5 + width, amount);
    base = mix(base, missed, miss);
    // Mostly in hollows, where it must not go down in the dark.
    lit = mix(lit, 0.55 + 0.45 * lit, miss);
  }
  base = mix(base, vec3(0.71), faded);
  colour = vec4(toScreen(min(base * lit, 1.0)), 1.0);
}`;

export function surfaceMaterial(): ShaderMaterial {
  const { missed, seen, plain, ambient, hollows, key, from, edge } = COLOURS;
  return new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: 2,
    uniforms: {
      missed: { value: linear(missed) },
      seen: { value: seen.map(linear) },
      plain: { value: linear(plain) },
      from: { value: new Vector3(...from).normalize() },
      light: { value: [ambient, hollows, key, edge] },
      coloured: { value: 0 },
      faded: { value: 0 },
      oneSided: { value: true },
    },
  });
}

/** Gives the legend the colours of the surface. */
export function paintLegend(legend: HTMLElement): void {
  const paint = (scale: string, background: string) => {
    const bar = legend.querySelector<HTMLElement>(`.${scale} i`);
    if (bar) bar.style.backgroundImage = background;
  };
  paint('missed', `linear-gradient(${COLOURS.missed}, ${COLOURS.missed})`);
  // Each colour over the middle of its number.
  const stops = COLOURS.seen.map((colour, i) => `${colour} ${12.5 + 25 * i}%`);
  paint('seen', `linear-gradient(to right, ${stops.join(', ')})`);
}

/** @param light for each corner, how open it lies: the fourth number of its normal */
export function setLight(geometry: BufferGeometry, light: Uint8Array): void {
  const shade = geometry.getAttribute('shade');
  if (!(shade instanceof BufferAttribute)) return;
  const array = shade.array as Int8Array;
  for (let i = 0; i < light.length; i++) array[4 * i + 3] = light[i];
  shade.needsUpdate = true;
}

/** Colours as they are on the page: the shader that gets them writes them without conversion. */
export function rgb(css: string): Vector3 {
  const { r, g, b } = new Color().setStyle(css, '');
  return new Vector3(r, g, b);
}

/** Colours as amounts of light, for shaders that light them. */
function linear(css: string): Vector3 {
  const { r, g, b } = new Color().setStyle(css, '').convertSRGBToLinear();
  return new Vector3(r, g, b);
}
