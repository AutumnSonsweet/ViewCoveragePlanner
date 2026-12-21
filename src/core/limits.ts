/**
 * Which of the limits asked for keeps surface out of every picture: each limit is lifted by
 * itself, then all those on where cameras may stand together, and what then comes into sight is
 * put down to it. The order settles what several could answer for: a camera lower down sees
 * better what would else be seen at a grazing angle. Looked for the way the planner looks: among
 * the candidate cameras first, then along lines of sight.
 */
import { type Bits, clearFrom, getBit, makeBits, orInto, popcount, unionOf } from './bits.ts';
import { anglesOf, sub } from './camera.ts';
import type { PlanDetail, PlanOptions } from './plan.ts';
import type { RayVisibility } from './providers.ts';
import { ballOf } from './reach.ts';
import type { Samples } from './sampling.ts';
import { boundsFor, type Scene } from './scene.ts';
import {
  type Constraints,
  cameraSpace,
  candidateCameras,
  FULL_AZIMUTH,
  FULL_ELEVATION,
} from './space.ts';
import { rowOf, type SeenRule } from './visibility.ts';

export const LIMITS = [
  'elevation',
  'incidence',
  'azimuth',
  'distance',
  'density',
  'position',
] as const;
export type Limit = (typeof LIMITS)[number];

/**
 * The samples the constraints keep out of sight, by limit; `several`: lifting one is not enough.
 */
export async function splitByLimit(
  scene: Scene,
  options: PlanOptions,
  detail: PlanDetail,
  rays: RayVisibility,
): Promise<Record<Limit | 'several', Bits>> {
  const { samples, rule, missed } = detail;
  const left = missed.constraints.slice();
  const none = () => new Uint32Array(left.length);
  const found = {
    incidence: none(),
    elevation: none(),
    azimuth: none(),
    distance: none(),
    density: none(),
    position: none(),
    several: left,
  };
  const bounds = boundsFor(scene, options);
  for (const limit of LIMITS) {
    const lifted = without(limit, options.constraints, rule);
    if (!lifted || left.every((word) => word === 0)) continue;
    const space = cameraSpace(bounds, lifted.constraints);
    const cameras = candidateCameras(space, options.candidates);
    const seen = await rays.seenByAny(samples, cameras, lifted.rule, left);
    const rest = left.slice();
    clearFrom(rest, seen);
    const target = { ...ballOf(scene), space };
    const probed = await rays.probe(
      samples,
      target,
      lifted.rule,
      options.sightLines,
      rest,
      'reachable',
    );
    orInto(found[limit], unionOf(samples.n, seen, probed));
    clearFrom(left, found[limit]);
  }
  return found;
}

/** How many of the samples lost are asked about, and how much of what can be had is enough. */
const ASKED = 3000;
const MOST_OF_IT = 0.9;

/**
 * How far to let the cameras down, or up, for most of what the limits on elevation keep out of
 * sight: to which multiple of ten degrees, and what share of it that brings.
 */
export async function widerElevation(
  scene: Scene,
  options: PlanOptions,
  { samples, rule }: PlanDetail,
  lost: Bits,
  rays: RayVisibility,
): Promise<{ elevation: [number, number]; share: number } | null> {
  const lifted = without('elevation', options.constraints, rule);
  const some = someOf(samples, lost);
  if (!lifted || some.n === 0) return null;
  const [low, high] = options.constraints.elevation;
  const space = cameraSpace(boundsFor(scene, options), lifted.constraints);
  const beyond = candidateCameras(space, options.candidates)
    .map((camera) => ({
      camera,
      at: anglesOf(sub(camera.position, space.center), space.upAxis).elevation,
    }))
    .filter(({ at }) => at < low || at > high);
  const vis = await rays.matrix(
    some,
    beyond.map(({ camera }) => camera),
    rule,
  );
  /** How many of the samples the cameras let in by a wider range see. */
  const brings = ([from, to]: [number, number]) => {
    const seen = makeBits(some.n);
    beyond.forEach(({ at }, c) => {
      if (at >= from && at <= to) orInto(seen, rowOf(vis, c));
    });
    return popcount(seen);
  };
  const below = tens(-low).map((angle): [number, number] => [-angle, high]);
  const above = tens(high).map((angle): [number, number] => [low, angle]);
  const best = [below, above]
    .filter((ranges) => ranges.length > 0)
    .map((ranges) => ({ ranges, most: brings(ranges[ranges.length - 1]) }))
    .reduce((a, b) => (b.most > a.most ? b : a));
  if (best.most === 0) return null;
  for (const elevation of best.ranges) {
    const seen = brings(elevation);
    if (seen >= MOST_OF_IT * best.most) return { elevation, share: seen / some.n };
  }
  return null;
}

/** The multiples of ten from above an angle up to 90. */
function tens(angle: number): number[] {
  const out: number[] = [];
  for (let a = (Math.floor(angle / 10) + 1) * 10; a <= 90; a += 10) out.push(a);
  return out;
}

/** At most `ASKED` of the samples in a set, evenly from all of it. */
function someOf(samples: Samples, set: Bits): Samples {
  const each = Math.max(1, popcount(set) / ASKED);
  const which: number[] = [];
  for (let i = 0, k = 0; i < samples.n; i++)
    if (getBit(set, i) && k++ >= which.length * each) which.push(i);
  return {
    ...samples,
    n: which.length,
    pos: Float64Array.from(which.flatMap((i) => [...samples.pos.subarray(3 * i, 3 * i + 3)])),
    nrm: Float32Array.from(which.flatMap((i) => [...samples.nrm.subarray(3 * i, 3 * i + 3)])),
    tri: Uint32Array.from(which, (i) => samples.tri[i]),
  };
}

/** The constraints with none on where cameras may stand, but outside the model. */
function freeOf(c: Constraints): Constraints {
  const everywhere = { azimuth: FULL_AZIMUTH, elevation: FULL_ELEVATION, distance: null };
  return { ...c, ...everywhere, frameAll: true, free: true };
}

/** The constraints and the rule without one limit, or `null` where it is not in effect. */
function without(
  limit: Limit,
  c: Constraints,
  rule: SeenRule,
): { constraints: Constraints; rule: SeenRule } | null {
  switch (limit) {
    case 'incidence':
      return rule.maxIncidence < 90
        ? { constraints: c, rule: { ...rule, maxIncidence: 90 } }
        : null;
    case 'density':
      return rule.minDensity > 0 ? { constraints: c, rule: { ...rule, minDensity: 0 } } : null;
    case 'elevation':
      return c.elevation[0] > -90 || c.elevation[1] < 90
        ? { constraints: { ...c, elevation: FULL_ELEVATION }, rule }
        : null;
    case 'azimuth':
      return c.azimuth[1] - c.azimuth[0] < 360
        ? { constraints: { ...c, azimuth: FULL_AZIMUTH }, rule }
        : null;
    case 'distance':
      return c.distance ? { constraints: { ...c, distance: null }, rule } : null;
    case 'position':
      return c.free ? null : { constraints: freeOf(c), rule };
  }
}
