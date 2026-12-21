/**
 * The second step of a run: what the cameras chosen see, counted with rays on samples they were
 * not chosen with, and how many of them make the plan.
 */
import { type Bits, both, clearFrom, makeBits, noneOf, orInto, popcount } from './bits.ts';
import { anglesOf, type Camera, sub } from './camera.ts';
import { aimAt, type Choice } from './choose.ts';
import type { Goal, OnStage, PlanDraft, PlannedView, PlanOptions, PlanResult } from './plan.ts';
import type { RayVisibility } from './providers.ts';
import { ballOf, exteriorOf, reachableOf } from './reach.ts';
import { type Scene, searchOf } from './scene.ts';
import { allowsDirection, type CameraSpace } from './space.ts';
import { isOutside, standsOff } from './standing.ts';
import * as trig from './trig.ts';
import { rowOf, seenAtLeast, type VisMatrix } from './visibility.ts';
import { spaceAt, voxelsOf } from './voxel.ts';

export interface Counted {
  draft: PlanDraft;
  /** What the plan's cameras see, of the exterior or not. */
  seen: Bits;
  /** What cameras tried see, and any allowed could; see `reachableOf`. */
  within: () => ReturnType<typeof reachableOf>;
}

/** @param k how many views are to see each place */
export async function count(
  scene: Scene,
  options: PlanOptions,
  k: number,
  choice: Choice,
  rays: RayVisibility,
  onStage: OnStage,
): Promise<Counted> {
  const { goal, given } = options;
  const { pool, order, extras } = choice;
  const search = searchOf(scene, options, rays);
  const { samples: check, space, rule } = search;
  const { n } = check;
  const ball = ballOf(scene);

  // One row for each camera chosen, the extra ones last.
  const verified = [...order, ...extras];
  const rows = await rays.matrix(
    check,
    verified.map((c) => pool[c]),
    rule,
    (done, total) => onStage('verifying', done, total),
  );
  const seenBy = (which: number[]) => {
    const seen = makeBits(n);
    for (const r of which) orInto(seen, rowOf(rows, r));
    return seen;
  };
  const every = verified.map((_, r) => r);

  // What any camera could see of the rest.
  const seenByOrder = seenBy(every);
  let { aimed } = choice;
  let candidates = pool.slice(given.length);
  if (space.aimed && !aimed) {
    // Nothing was chosen, so none were aimed at the surface: they are made now, for what is left.
    const others = await rays.seenByAny(check, candidates, rule, noneOf(n, seenByOrder));
    aimed = aimAt(scene, options, check, noneOf(n, seenByOrder, others));
    candidates = [...candidates, ...aimed.cameras];
  }
  // What a camera sees from beyond the sphere round the model needs no asking.
  const exterior = seenBy(every.filter((r) => standsOff(ball, pool[verified[r]].position)));
  orInto(exterior, await exteriorOf(search, noneOf(n, exterior)));
  let known: ReturnType<typeof reachableOf> | null = null;
  const within = () => {
    known ??= reachableOf(search, exterior, candidates, seenByOrder);
    return known;
  };
  // Coverage is told of the exterior; what the cameras see besides is told apart.
  const inner = noneOf(n, exterior);
  const outer = (seen: Bits) => both(seen, exterior);

  const counts = { all: n, exterior: popcount(exterior), reachable: 0 };
  if (goal.kind === 'coverage' && goal.of === 'reachable')
    counts.reachable = popcount((await within()).reachable);
  const { length, reached, ranOutAt } = lengthOf(goal, given.length, order.length, {
    rows,
    k,
    needed: goal.kind === 'coverage' ? goal.coverage * counts[goal.of] : 0,
    part: goal.kind === 'coverage' && goal.of === 'all' ? (seen) => seen : outer,
  });
  const seen = seenBy(every.slice(0, length));
  const covered = outer(seen);

  const views: PlannedView[] = [];
  const before = makeBits(n);
  verified.slice(0, length).forEach((c, r) => {
    const fresh = rowOf(rows, r).slice();
    clearFrom(fresh, before);
    orInto(before, fresh);
    const camera = pool[c];
    const offset = sub(camera.position, space.center);
    views.push({
      camera,
      source: c < given.length ? 'given' : r < order.length ? 'planned' : 'extra',
      aimed: choice.aimedAt[c],
      inCavity: !isOutside(scene.bvh, ball, camera.position),
      ...anglesOf(offset, space.upAxis),
      distance: trig.norm(...offset),
      gain: popcount(outer(fresh)),
      innerGain: popcount(both(fresh, inner)),
    });
  });

  const curve: PlanResult['curve'] = [];
  const running = new OverlapCounter(n, k);
  for (let r = 0; r < (goal.kind === 'evaluate' ? given.length : verified.length); r++) {
    running.add(outer(rowOf(rows, r)));
    if (r + 1 >= given.length)
      curve.push({
        views: r + 1,
        covered: popcount(running.atLeast(1)),
        atLeast: popcount(running.atLeast(k)),
      });
  }
  const overlap = new OverlapCounter(n, Math.max(k, OVERLAP_LEVELS));
  for (let r = 0; r < length; r++) overlap.add(outer(rowOf(rows, r)));

  const draft: PlanDraft = {
    space,
    views,
    counts: { all: n, exterior: counts.exterior, covered: popcount(covered) },
    inner: {
      covered: popcount(both(seen, inner)),
      atLeast: popcount(both(seenAtLeast(rows, k, length), inner)),
    },
    areaPerSample: check.areaPerSample,
    curve,
    minViews: k,
    overlap: overlap.counts(),
    comparison:
      goal.kind === 'evaluate' && goal.compare
        ? {
            views: order.length - given.length,
            covered: popcount(outer(seenBy(every.slice(given.length, order.length)))),
            atLeast: popcount(outer(seenAtLeast(rows, k, order.length, given.length))),
          }
        : null,
    estimate: choice.estimate(Math.min(length, order.length)),
    reached,
    ranOutAt,
    candidates: candidates.length,
    aimed: aimed && { cameras: aimed.cameras.length, noRoom: aimed.noRoom },
    researched: choice.researched,
    givenOutside: given.flatMap((camera, i) =>
      isAllowed(scene, space, camera, views[i].inCavity) ? [] : [i],
    ),
    detail: { samples: check, rule, exterior, covered },
  };
  return { draft, seen, within };
}

/**
 * How many of the cameras make the plan: as many as asked for, or the fewest whose rows reach
 * what a coverage goal needs, counted a view at a time.
 * @param chosen how many there are that add coverage, the given ones with them
 */
function lengthOf(
  goal: Goal,
  given: number,
  chosen: number,
  of: { rows: VisMatrix; k: number; needed: number; part: (seen: Bits) => Bits },
): { length: number; reached: boolean | null; ranOutAt: number | null } {
  const { rows, k, needed, part } = of;
  if (goal.kind === 'evaluate') return { length: given, reached: null, ranOutAt: null };
  if (goal.kind === 'views') {
    const ranOutAt = chosen < goal.views ? chosen : null;
    return { length: Math.min(goal.views, rows.nCams), reached: null, ranOutAt };
  }
  const counter = new OverlapCounter(rows.nSamples, k);
  let added = 0;
  const countTo = (views: number) => {
    for (; added < Math.min(views, rows.nCams); added++) counter.add(rowOf(rows, added));
    return popcount(part(counter.atLeast(k)));
  };
  let length = Math.max(given, 1);
  while (length < chosen && countTo(length) < needed) length++;
  const reached = length <= chosen && countTo(length) >= needed;
  const ranOutAt = !reached && chosen < goal.maxViews ? chosen : null;
  return { length: Math.min(length, chosen), reached, ranOutAt };
}

/** Whether a camera given stands where the constraints would let one; see `givenOutside`. */
function isAllowed(scene: Scene, space: CameraSpace, { position }: Camera, inCavity: boolean) {
  if (space.aimed) {
    const shut = spaceAt(voxelsOf(scene), position) === 'sealed';
    return !shut && (space.aimed.cavities || !inCavity);
  }
  const { center, radius } = scene.bounds;
  const inside = trig.norm(...sub(position, center)) < radius;
  return !inside && allowsDirection(space, sub(position, space.center));
}

/** How many views the overlap is told up to, at the least. */
export const OVERLAP_LEVELS = 10;

/** Samples seen at least once, twice, ... `levels` times by the rows added so far. */
class OverlapCounter {
  private readonly levels: Bits[];
  constructor(n: number, levels: number) {
    this.levels = Array.from({ length: levels }, () => makeBits(n));
  }
  add(row: Bits): void {
    const { levels } = this;
    for (let w = 0; w < row.length; w++) {
      const bits = row[w];
      if (!bits) continue;
      for (let j = levels.length - 1; j > 0; j--) levels[j][w] |= levels[j - 1][w] & bits;
      levels[0][w] |= bits;
    }
  }
  atLeast(j: number): Bits {
    return this.levels[j - 1];
  }
  counts(): number[] {
    return this.levels.map((level) => popcount(level));
  }
}
