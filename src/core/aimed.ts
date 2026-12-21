/**
 * Cameras aimed at the surface, for the free preset. Each looks at a point of the surface from in
 * front of it, backed off along a line clear of the model: as far as framing the whole model
 * takes, or less where the line runs into the model or the rule wants finer pixels. They are made
 * for the surface the other cameras see too seldom, which is where they can add anything. A point
 * shut in by the surface gets none, and so does one with no place in front where a camera may
 * stand.
 */

import { type Bits, getBit } from './bits.ts';
import { type Bvh, firstHit } from './bvh.ts';
import { add, type Camera, DEG, scale, tangents } from './camera.ts';
import type { Vec3 } from './mesh.ts';
import type { Samples } from './sampling.ts';
import { type AimedRange, aimedCamera, aimedReach, type CameraSpace, mayStand } from './space.ts';
import type { Ball } from './standing.ts';
import * as trig from './trig.ts';
import type { SeenRule } from './visibility.ts';
import { reachAt, spaceAt, type VoxelGrid } from './voxel.ts';

export interface AimedCameras {
  cameras: Camera[];
  /** Places tried whose space in front is open to the outside but where no camera may stand. */
  noRoom: number;
}

/** Angles off the normal a camera may look from, besides straight on, in degrees. */
const TILTS = [30, 60];
/** Directions around the normal at each tilt. */
const TURNS = 6;
/** Points tried at each place before it is given up. */
const TRIES = 4;
/** A camera stands at most this share of the way to whatever is behind it. */
const BACK_OFF = 0.8;

/**
 * Up to `count` cameras aimed at the samples in `wanted`, each where the space lets it stand.
 * Those whose space in front is shut in are passed over. The rest are in an order that keeps
 * neighbours together, so they are cut into `count` runs of neighbours, a place each, and a few
 * points of each run are tried until one takes a camera.
 */
export function aimedCameras(
  bvh: Bvh,
  grid: VoxelGrid,
  space: CameraSpace,
  samples: Samples,
  wanted: Bits,
  rule: SeenRule,
  ball: Ball,
  count: number,
): AimedCameras {
  // Each sample with the side of it that faces open space.
  const seeds: { i: number; side: number }[] = [];
  const sides = rule.sides === 'either' ? [1, -1] : [1];
  for (let i = 0; i < samples.n; i++) {
    if (!getBit(wanted, i)) continue;
    const side = sides.find(
      (s) =>
        reachAt(
          grid,
          bvh,
          pointOf(samples, i),
          normalOf(samples, i, s),
          rule.offset,
          samples.tri[i],
        ) === 'outside',
    );
    if (side !== undefined) seeds.push({ i, side });
  }
  const places = Math.min(count, seeds.length);
  const cameras: Camera[] = [];
  let noRoom = 0;
  for (let place = 0; place < places; place++) {
    const from = Math.floor((place * seeds.length) / places);
    const to = Math.floor(((place + 1) * seeds.length) / places);
    let made: Camera | null = null;
    let last = -1;
    for (let k = 0; k < TRIES && !made; k++) {
      const at = from + Math.floor(((k + 0.5) * (to - from)) / TRIES);
      if (at === last) continue;
      last = at;
      const { i, side } = seeds[at];
      const at3 = pointOf(samples, i);
      made = standInFront(bvh, grid, space, rule, ball, at3, normalOf(samples, i, side));
    }
    if (made) cameras.push(made);
    else noRoom++;
  }
  return { cameras, noRoom };
}

function pointOf(samples: Samples, i: number): Vec3 {
  return [samples.pos[3 * i], samples.pos[3 * i + 1], samples.pos[3 * i + 2]];
}

function normalOf(samples: Samples, i: number, side: number): Vec3 {
  return [samples.nrm[3 * i] * side, samples.nrm[3 * i + 1] * side, samples.nrm[3 * i + 2] * side];
}

/**
 * The camera aimed at the point `p` (normal `n`) that stands farthest back, the farther the more
 * head-on; `null` when every way back is blocked too soon or ends where none may stand.
 */
function standInFront(
  bvh: Bvh,
  grid: VoxelGrid,
  space: CameraSpace,
  rule: SeenRule,
  ball: Ball,
  p: Vec3,
  n: Vec3,
): Camera | null {
  const range = space.aimed as AimedRange;
  const [t1, t2] = tangents(n);
  const o = add(p, scale(n, rule.offset));
  const ways: { direction: Vec3; distance: number; score: number }[] = [];
  const place = (way: (typeof ways)[number]) => add(p, scale(way.direction, way.distance));
  const mayStandAt = (at: Vec3) => spaceAt(grid, at) === 'open' && mayStand(bvh, ball, range, at);
  for (const tilt of [0, ...TILTS.filter((angle) => angle < rule.maxIncidence)]) {
    const cos = trig.cos(tilt * DEG);
    const sin = trig.sin(tilt * DEG);
    const reach = aimedReach(space, rule, cos);
    if (reach < range.least) continue;
    for (let turn = 0; turn < (tilt === 0 ? 1 : TURNS); turn++) {
      const phi = (2 * Math.PI * turn) / TURNS;
      const direction = add(
        scale(n, cos),
        add(scale(t1, sin * trig.cos(phi)), scale(t2, sin * trig.sin(phi))),
      );
      const hit = firstHit(bvh, o, direction, 0, reach / BACK_OFF);
      const room = hit ? Math.min(hit.t * BACK_OFF, hit.t - range.least) : reach;
      const distance = Math.min(reach, room);
      if (distance >= range.least) ways.push({ direction, distance, score: distance * cos });
    }
    // Straight on and as far back as it may go: nothing tilted does better.
    if (tilt === 0 && ways[0]?.distance === reach && mayStandAt(place(ways[0]))) break;
  }
  // Those before others where they come out even.
  ways.sort((a, b) => b.score - a.score);
  const best = ways.find((way) => mayStandAt(place(way)));
  return best ? aimedCamera(space, rule, p, best.direction, best.distance) : null;
}
