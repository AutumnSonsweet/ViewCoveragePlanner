/**
 * Cameras. One convention inside: right-handed world, the camera looks from `position` to
 * `target` (down its own -Z, with +Y up, as in glTF, three.js and Blender).
 */

import type { Vec3 } from './mesh.ts';
import * as trig from './trig.ts';

export type UpAxis = 'y' | 'z';

/** What stays the same from one view to the next. */
export interface Lens {
  /** Vertical field of view in degrees. An orthographic camera keeps it only to place itself. */
  fovY: number;
  /** Width over height. */
  aspect: number;
  ortho: boolean;
}

export interface Camera {
  position: Vec3;
  target: Vec3;
  up: Vec3;
  /** Vertical field of view in degrees. */
  fovY: number;
  /** Width over height. */
  aspect: number;
  /** Orthographic: half the height of the view, in model units. Perspective when left out. */
  orthoHalfHeight?: number;
  /** Clip distances along the view direction; nothing is clipped when left out. */
  near?: number;
  far?: number;
}

export const DEG = Math.PI / 180;

/**
 * Unit direction from the centre to a camera at an azimuth and elevation, in degrees. Y up:
 * azimuth 0 is +Z and 90 is +X. Z up: azimuth 0 is +X and 90 is +Y. Elevation is positive upwards.
 */
export function directionOf(azimuth: number, elevation: number, upAxis: UpAxis): Vec3 {
  const a = azimuth * DEG;
  const e = elevation * DEG;
  const c = trig.cos(e);
  return upAxis === 'y'
    ? [c * trig.sin(a), trig.sin(e), c * trig.cos(a)]
    : [c * trig.cos(a), c * trig.sin(a), trig.sin(e)];
}

/** Azimuth in (-180, 180] and elevation of a direction, in degrees. */
export function anglesOf(
  d: ArrayLike<number>,
  upAxis: UpAxis,
): { azimuth: number; elevation: number } {
  const length = trig.norm(d[0], d[1], d[2]);
  // No direction at all, as of a camera at the very centre: called straight ahead.
  if (length === 0) return { azimuth: 0, elevation: 0 };
  const [h1, h2, up] = upAxis === 'y' ? [d[0], d[2], d[1]] : [d[1], d[0], d[2]];
  return {
    azimuth: trig.atan2(h1, h2) / DEG,
    elevation: trig.asin(Math.max(-1, Math.min(1, up / length))) / DEG,
  };
}

/** The distance from which a sphere of this radius just fits in the narrower field of view. */
export function fitDistance(radius: number, lens: Lens, margin: number): number {
  const halfY = (lens.fovY * DEG) / 2;
  const halfX = trig.atan2(trig.tan(halfY) * lens.aspect, 1);
  return (radius * margin) / trig.sin(Math.min(halfX, halfY));
}

/** Half the view height at which an orthographic camera holds a sphere of this radius. */
export function fitOrthoHalfHeight(radius: number, lens: Lens, margin: number): number {
  return (radius * margin) / Math.min(1, lens.aspect);
}

export interface Orbit {
  center: Vec3;
  upAxis: UpAxis;
  lens: Lens;
  /** Orthographic cameras: half the view height. */
  orthoHalfHeight: number;
  /** Radius of the sphere around `center` that holds the model: sets the clip distances. */
  radius: number;
}

/** A camera on the sphere of radius `distance` around the centre, looking at the centre. */
export function orbitCamera(
  orbit: Orbit,
  azimuth: number,
  elevation: number,
  distance: number,
): Camera {
  const { center, lens } = orbit;
  const d = directionOf(azimuth, elevation, orbit.upAxis);
  const camera: Camera = {
    position: [
      center[0] + d[0] * distance,
      center[1] + d[1] * distance,
      center[2] + d[2] * distance,
    ],
    target: [center[0], center[1], center[2]],
    up: upVector(orbit.upAxis),
    fovY: lens.fovY,
    aspect: lens.aspect,
    near: Math.max((distance - orbit.radius) * 0.5, distance * 1e-3),
    far: distance + orbit.radius * 2,
  };
  if (lens.ortho) camera.orthoHalfHeight = orbit.orthoHalfHeight;
  return camera;
}

export interface Basis {
  /** Unit vectors of the camera in the world: where it looks, its right, its up. */
  forward: Vec3;
  right: Vec3;
  up: Vec3;
}

export function cameraBasis(camera: Camera): Basis {
  const f = normalize(sub(camera.target, camera.position));
  let ref = normalize(camera.up);
  // Looking straight along the up vector leaves the roll open: a fixed second choice settles it.
  if (Math.abs(dot(f, ref)) > 0.9999)
    ref = Math.abs(ref[1]) > 0.5 ? [0, 0, f[1] > 0 ? 1 : -1] : [0, 1, 0];
  const r = normalize(cross(f, ref));
  return { forward: f, right: r, up: cross(r, f) };
}

/** Why a camera cannot be used, or `null` when it can. */
export function cameraProblem(camera: Camera): string | null {
  const numbers = [...camera.position, ...camera.target, ...camera.up, camera.fovY, camera.aspect];
  if (!numbers.every(Number.isFinite)) return 'not a finite number';
  if (trig.norm(...sub(camera.target, camera.position)) === 0) return 'position equals target';
  if (trig.norm(...camera.up) === 0) return 'up vector is zero';
  if (!(camera.fovY > 0 && camera.fovY < 180)) return 'field of view outside (0, 180)';
  if (!(camera.aspect > 0)) return 'aspect ratio not positive';
  const { orthoHalfHeight: ortho, near, far } = camera;
  if (ortho !== undefined && !(ortho > 0 && Number.isFinite(ortho)))
    return 'ortho scale not positive';
  if ((near !== undefined && !(near >= 0)) || (far !== undefined && !(far > (near ?? 0))))
    return 'clip distances out of order';
  return null;
}

export function sub(a: ArrayLike<number>, b: ArrayLike<number>): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function add(a: ArrayLike<number>, b: ArrayLike<number>): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function scale(a: ArrayLike<number>, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: ArrayLike<number>, b: ArrayLike<number>): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function normalize(v: ArrayLike<number>): Vec3 {
  const length = trig.norm(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}

/** The world's up direction. */
/** The camera, moved without turning. */
export function moved(camera: Camera, by: Vec3): Camera {
  return { ...camera, position: add(camera.position, by), target: add(camera.target, by) };
}

export function upVector(upAxis: UpAxis): Vec3 {
  return upAxis === 'y' ? [0, 1, 0] : [0, 0, 1];
}

/** Two unit vectors that with the unit vector `n` make a right-handed frame. */
export function tangents(n: ArrayLike<number>): [Vec3, Vec3] {
  const a: Vec3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const t = normalize(cross(n, a));
  return [t, cross(n, t)];
}
