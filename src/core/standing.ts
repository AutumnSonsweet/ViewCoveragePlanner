/**
 * Whether a camera at some place photographs the model from outside it. Two things are asked of
 * the place: room, which is a least distance to the surface all round; and that a good part of
 * the directions from it lead clear of the model. Down in a gap or a hollow next to none do,
 * while in front of a wall half of them do, and where two walls meet at right angles a quarter.
 */
import { type Bvh, occluder, surfaceWithin } from './bvh.ts';
import type { Vec3 } from './mesh.ts';
import { GOLDEN } from './rng.ts';
import * as trig from './trig.ts';

/** The least distance from a camera outside to the surface, in radii of the bounding sphere. */
export const CLEARANCE = 0.05;
/** The least share of the directions from a camera outside that lead clear of the model. */
export const OPEN_SHARE = 0.15;

/** The directions looked in, spread evenly over the sphere. */
const LOOKS = 128;
const DIRECTIONS: Vec3[] = Array.from({ length: LOOKS }, (_, i) => {
  const z = 1 - (2 * i + 1) / LOOKS;
  const r = Math.sqrt(1 - z * z);
  const turn = 2 * Math.PI * ((i * GOLDEN) % 1);
  return [r * trig.cos(turn), r * trig.sin(turn), z];
});

/** A sphere that holds the whole model. */
export interface Ball {
  center: Vec3;
  radius: number;
}

/** Whether nothing of the surface is nearer to `p` than `least`. */
export function hasRoom(bvh: Bvh, ball: Ball, p: Vec3, least: number): boolean {
  return fromBall(ball, p) >= least || !surfaceWithin(bvh, p, least);
}

/** Whether `p` is beyond the sphere: whatever is seen from there is seen from outside. */
export function standsOff(ball: Ball, p: Vec3): boolean {
  return fromBall(ball, p) >= 0;
}

/** Whether at least `OPEN_SHARE` of the directions from `p` lead clear of the model. */
export function isOutside(bvh: Bvh, ball: Ball, p: Vec3): boolean {
  // Beyond the sphere the model lies all to one side.
  if (standsOff(ball, p)) return true;
  const far = 2.001 * ball.radius;
  const wanted = Math.ceil(OPEN_SHARE * LOOKS);
  let clear = 0;
  let blocker = -1;
  for (const [i, d] of DIRECTIONS.entries()) {
    if (clear + LOOKS - i < wanted) return false;
    blocker = occluder(bvh, p[0], p[1], p[2], d[0], d[1], d[2], far, -1, blocker);
    if (blocker < 0 && ++clear >= wanted) return true;
  }
  return false;
}

function fromBall({ center, radius }: Ball, p: Vec3): number {
  return trig.norm(p[0] - center[0], p[1] - center[1], p[2] - center[2]) - radius;
}
