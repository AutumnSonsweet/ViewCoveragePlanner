/**
 * Where a camera may stand: on spheres around a point of the model, looking at that point, inside
 * limits of azimuth, elevation and distance; or, with `free`, also anywhere in the open space
 * around the model, aimed at a point of its surface. Kept apart from what is photographed and
 * from what blocks the view, so that a scene can later give all three separately.
 */

import type { Bvh } from './bvh.ts';
import {
  add,
  anglesOf,
  type Camera,
  DEG,
  fitDistance,
  fitOrthoHalfHeight,
  type Lens,
  type Orbit,
  orbitCamera,
  scale,
  sub,
  type UpAxis,
  upVector,
} from './camera.ts';
import type { Bounds, Vec3 } from './mesh.ts';
import { GOLDEN } from './rng.ts';
import { type Ball, CLEARANCE, hasRoom, isOutside } from './standing.ts';
import * as trig from './trig.ts';
import type { SeenRule } from './visibility.ts';
import { cellSize } from './voxel.ts';

export interface Constraints {
  upAxis: UpAxis;
  lens: Lens;
  /** Limits in degrees; azimuth as [from, to] with from < to and at most a full turn. */
  azimuth: [number, number];
  elevation: [number, number];
  /** [nearest, farthest] in model units, or `null` for the distance that just frames the model. */
  distance: [number, number] | null;
  /** Keep the whole model in every picture. */
  frameAll: boolean;
  /**
   * No limits of azimuth, elevation or distance: besides the cameras around the model, cameras
   * anywhere in the open space outside it, each aimed at a point of the surface. The limits must
   * be left full.
   */
  free: boolean;
  /** With `free`: let cameras into gaps and hollows too, not only where they stand outside. */
  cavities?: boolean;
}

export const FULL_AZIMUTH: [number, number] = [-180, 180];
export const FULL_ELEVATION: [number, number] = [-90, 90];
/** Room left around the model when it is framed whole, as a factor on its bounding radius. */
export const FRAME_MARGIN = 1.05;
/** A camera aimed at the surface stands at least this many cells of the space grid off it. */
const AIMED_LEAST_CELLS = 1.5;

/** How far off the surface a camera aimed at a point of it stands. */
export interface AimedRange {
  /** The farthest: the distance that frames the whole model. Nearer where the way back is blocked. */
  distance: number;
  /**
   * The nearest, and nothing of the surface anywhere round the camera may come nearer. In a
   * cavity it is no more than keeps the camera out of the cells the surface passes through.
   */
  least: number;
  /** Whether it may stand in a gap or a hollow; see `isOutside` in standing.ts. */
  cavities: boolean;
}

export interface CameraSpace extends Orbit {
  azimuth: [number, number];
  elevation: [number, number];
  /** The distances cameras are placed at, nearest first. */
  distances: number[];
  /** Whether every camera in the space has the whole model in its picture. */
  framesAll: boolean;
  /** Cameras aimed at the surface allowed (the free preset), or `null`: around the model only. */
  aimed: AimedRange | null;
}

export class ConstraintError extends Error {}

/** The camera space of a model under the constraints; throws ConstraintError when there is none. */
export function cameraSpace(bounds: Bounds, c: Constraints): CameraSpace {
  const [azFrom, azTo] = c.azimuth;
  const [elFrom, elTo] = c.elevation;
  if (!(azFrom < azTo) || azTo - azFrom > 360) throw new ConstraintError('azimuth');
  if (!(elFrom <= elTo) || elFrom < -90 || elTo > 90) throw new ConstraintError('elevation');
  if (!(c.lens.fovY > 0 && c.lens.fovY < 180) || !(c.lens.aspect > 0))
    throw new ConstraintError('lens');
  const full = azTo - azFrom >= 360 && elFrom <= -90 && elTo >= 90 && c.distance === null;
  if (c.free && !full) throw new ConstraintError('free-limits');

  const fit = fitDistance(bounds.radius, c.lens, FRAME_MARGIN);
  let near = fit;
  let far = fit;
  if (c.distance) {
    [near, far] = c.distance;
    if (!(near <= far)) throw new ConstraintError('distance');
    // Nearer than this an orthographic picture is the same; a perspective one is cropped.
    const least = c.frameAll && !c.lens.ortho ? fit : bounds.radius * 1.001;
    if (far < least) throw new ConstraintError(c.frameAll ? 'distance-frame' : 'distance-inside');
    near = Math.max(near, least);
  }
  const distances =
    near === far || c.lens.ortho
      ? [near]
      : // The nearest, the farthest, and the one as many times the first as it is of the last.
        [near, Math.sqrt(near * far), far];
  return {
    center: bounds.center,
    upAxis: c.upAxis,
    lens: c.lens,
    orthoHalfHeight: fitOrthoHalfHeight(bounds.radius, c.lens, FRAME_MARGIN),
    radius: bounds.radius,
    azimuth: c.azimuth,
    elevation: c.elevation,
    distances,
    framesAll: c.lens.ortho || near >= fit,
    aimed: c.free ? aimedRange(bounds, fit, c.cavities ?? false) : null,
  };
}

function aimedRange(bounds: Bounds, distance: number, cavities: boolean): AimedRange {
  const cells = AIMED_LEAST_CELLS * cellSize(bounds);
  return {
    distance,
    least: cavities ? cells : Math.max(cells, CLEARANCE * bounds.radius),
    cavities,
  };
}

/**
 * Whether a camera that sees a point of the surface from `p` may stand there: with room around
 * it and, unless cavities are allowed, outside the model. Only asked with the free preset: the
 * spheres the others stand on hold the whole model.
 * @param ball a sphere that holds the whole model
 */
export function mayStand(bvh: Bvh, ball: Ball, { least, cavities }: AimedRange, p: Vec3): boolean {
  return hasRoom(bvh, ball, p, least) && (cavities || isOutside(bvh, ball, p));
}

/**
 * The farthest a camera aimed at the surface may stand from a point it sees at incidence `cos`
 * (the cosine), for the picture to be as fine as the rule asks.
 */
export function aimedReach(space: CameraSpace, rule: SeenRule, cos: number): number {
  const range = space.aimed as AimedRange;
  if (!(rule.minDensity > 0) || space.lens.ortho) return range.distance;
  const pixels = rule.imageHeight / 2 / trig.tan((space.lens.fovY * DEG) / 2);
  // A little inside the limit, so that rounding does not put the point just short of it.
  return Math.min(range.distance, ((pixels * cos) / rule.minDensity) * 0.99);
}

/** The camera `distance` from `point` along the unit `direction`, aimed at the point. */
export function aimedCamera(
  space: CameraSpace,
  rule: SeenRule,
  point: ArrayLike<number>,
  direction: ArrayLike<number>,
  distance: number,
): Camera {
  const position = add(point, scale(direction, distance));
  const camera: Camera = {
    position,
    target: [point[0], point[1], point[2]],
    up: upVector(space.upAxis),
    fovY: space.lens.fovY,
    aspect: space.lens.aspect,
    near: distance * 1e-2,
    // Past the far side of the sphere that holds the model, wherever in it the camera stands.
    far: trig.norm(...sub(position, space.center)) + space.radius * 1.01,
  };
  if (space.lens.ortho) {
    // As much as the picture holds, or as little as the rule needs for its pixels to be fine.
    const fine = rule.minDensity > 0 ? (rule.imageHeight / 2 / rule.minDensity) * 0.99 : Infinity;
    camera.orthoHalfHeight = Math.min(space.orthoHalfHeight, fine);
  }
  return camera;
}

export interface Direction {
  azimuth: number;
  elevation: number;
}

/**
 * `n` directions spread evenly over the allowed part of the sphere: a Fibonacci lattice, equal in
 * area. With one elevation allowed it is a ring. `phase` turns the lattice, in turns of a circle.
 */
export function spreadDirections(
  n: number,
  azimuth: [number, number],
  elevation: [number, number],
  phase = 0,
): Direction[] {
  const zLo = trig.sin(elevation[0] * DEG);
  const zHi = trig.sin(elevation[1] * DEG);
  const span = azimuth[1] - azimuth[0];
  const out: Direction[] = [];
  for (let i = 0; i < n; i++) {
    const z = zLo + ((zHi - zLo) * (i + 0.5)) / n;
    const turn = (i * GOLDEN + phase) % 1;
    out.push({ azimuth: azimuth[0] + span * turn, elevation: trig.asin(z) / DEG });
  }
  return out;
}

/** About `n` cameras spread over the space, the same number at each of its distances. */
export function candidateCameras(space: CameraSpace, n: number): Camera[] {
  const levels = space.distances.length;
  const perLevel = Math.max(1, Math.round(n / levels));
  return space.distances.flatMap((distance, level) =>
    spreadDirections(perLevel, space.azimuth, space.elevation, level / levels).map((d) =>
      orbitCamera(space, d.azimuth, d.elevation, distance),
    ),
  );
}

/** Whether a direction from the centre lies inside the limits of the space. */
export function allowsDirection(space: CameraSpace, direction: ArrayLike<number>): boolean {
  const { azimuth, elevation } = anglesOf(direction, space.upAxis);
  const eps = 1e-9;
  if (elevation < space.elevation[0] - eps || elevation > space.elevation[1] + eps) return false;
  const [from, to] = space.azimuth;
  if (to - from >= 360 - eps) return true;
  // The azimuth as the turn from `from`, in [0, 360).
  const turn = (((azimuth - from) % 360) + 360) % 360;
  return turn <= to - from + eps;
}

/** The camera of the space that stands in a direction from the centre, at one of its distances. */
export function cameraToward(
  space: CameraSpace,
  direction: ArrayLike<number>,
  distance: number,
): Camera {
  const { azimuth, elevation } = anglesOf(direction, space.upAxis);
  return orbitCamera(space, azimuth, elevation, distance);
}
