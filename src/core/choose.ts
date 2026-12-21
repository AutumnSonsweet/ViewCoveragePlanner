/** The first step of a run: the cameras there are to take, and which of them to take in turn. */
import { type AimedCameras, aimedCameras } from './aimed.ts';
import { type Bits, makeBits, noneOf, orInto, popcount } from './bits.ts';
import { type Camera, sub } from './camera.ts';
import type { OnStage, PlanOptions, PlanResult, Stage } from './plan.ts';
import type { Progress, VisibilityProvider } from './providers.ts';
import { ballOf } from './reach.ts';
import { type Found, searchAgain } from './research.ts';
import type { Samples } from './sampling.ts';
import { groundOf, PlanError, type Scene, samplesOf } from './scene.ts';
import { coverageBound, extraViews, lazyGreedy } from './select.ts';
import { candidateCameras } from './space.ts';
import { joinRows, rowOf, seenAtLeast, type VisMatrix } from './visibility.ts';
import { voxelsOf } from './voxel.ts';

export interface Choice {
  /** The given cameras, then those around the model, then those aimed at the surface. */
  pool: Camera[];
  /** Which of them are aimed at a point of the surface, not at the aim point. */
  aimedAt: boolean[];
  /** By index into `pool`: the given ones, then those chosen, the best first. */
  order: number[];
  /** Second looks, where more cameras are wanted than add coverage. */
  extras: number[];
  /** The free preset: those aimed at the surface; `null` when none have been made. */
  aimed: AimedCameras | null;
  /** How many the second, targeted search added. */
  researched: number;
  /** What the first `length` of the order see of the samples they were chosen on. */
  estimate(length: number): PlanResult['estimate'];
}

/**
 * The curve is carried on past the plan, to show what more views would buy: for eight more, and
 * to two dozen at least, the most that the pipelines these pictures go to commonly take.
 */
const CURVE_TAIL = 8;
const CURVE_LEAST = 24;
/** The most memory the matrix of what each camera sees of each sample may take. */
const MAX_MATRIX_BYTES = 2 ** 31;

/** @param k how many views are to see each place */
export async function choose(
  scene: Scene,
  options: PlanOptions,
  k: number,
  provider: VisibilityProvider,
  onStage: OnStage,
): Promise<Choice> {
  const { goal, given } = options;
  const { space, rule } = groundOf(scene, options);
  const shell = candidateCameras(space, options.candidates);
  const locked = given.map((_, i) => i);
  if (goal.kind === 'evaluate' && !goal.compare) return choiceOf(given, shell, null, null, locked);

  const research = options.research !== false;
  const stage =
    (name: Stage): Progress =>
    (done, total) =>
      onStage(name, done, total);
  // A bit for every camera and sample: asked for before it is, so that too much is refused in
  // words and not by the allocation failing.
  const most =
    given.length +
    shell.length +
    (space.aimed ? options.candidates : 0) +
    (research ? researchCount(options.candidates) : 0);
  if (most * Math.ceil(options.samples / 8) > MAX_MATRIX_BYTES)
    throw new PlanError('too-large', `${most} x ${options.samples}`);
  const pick = samplesOf(scene, options, 'pick');
  let vis = await provider.matrix(pick, [...given, ...shell], rule, stage('visibility'));
  let aimed: AimedCameras | null = null;
  if (space.aimed) {
    // Cameras aimed at what those around the model miss.
    onStage('aiming');
    aimed = aimAt(scene, options, pick, noneOf(pick.n, seenAtLeast(vis, k)));
    const more = await provider.matrix(pick, aimed.cameras, rule, stage('aiming'));
    vis = joinRows(vis, more);
  }
  let found: Found = { cameras: [], aimed: [] };
  if (research) {
    // What no candidate sees but a line of sight reaches: the camera on that line.
    onStage('searching');
    found = searchAgain(
      scene.bvh,
      voxelsOf(scene),
      space,
      rule,
      pick,
      noneOf(pick.n, seenAtLeast(vis, k)),
      ballOf(scene),
      options.probes,
      researchCount(options.candidates),
    );
    const more = await provider.matrix(pick, found.cameras, rule, stage('searching'));
    vis = joinRows(vis, more);
  }
  onStage('selecting');
  if (goal.kind === 'evaluate') {
    const { order } = lazyGreedy(vis, { limit: given.length, excluded: locked, views: k });
    return choiceOf(given, shell, aimed, found, [...locked, ...order]);
  }
  const limit =
    goal.kind === 'views'
      ? Math.max(goal.views + CURVE_TAIL, CURVE_LEAST)
      : Math.max(goal.maxViews, given.length);
  const { order } = lazyGreedy(vis, { limit, locked, views: k });
  const choice = choiceOf(given, shell, aimed, found, order);
  // Exactly so many views, and coverage ran out first: second looks make up the number.
  if (goal.kind === 'views' && goal.exact && order.length < goal.views)
    choice.extras = extraViews(vis, order, goal.views - order.length, (c) =>
      sub(choice.pool[c].position, space.center),
    );
  choice.estimate = (length) => estimateOf(vis, pick, order.slice(0, length), given.length);
  return choice;
}

/** Cameras aimed at the samples in `wanted`; see `aimedCameras`. */
export function aimAt(
  scene: Scene,
  options: PlanOptions,
  samples: Samples,
  wanted: Bits,
): AimedCameras {
  const { space, rule } = groundOf(scene, options);
  const { candidates } = options;
  const ball = ballOf(scene);
  return aimedCameras(scene.bvh, voxelsOf(scene), space, samples, wanted, rule, ball, candidates);
}

function choiceOf(
  given: Camera[],
  shell: Camera[],
  aimed: AimedCameras | null,
  found: Found | null,
  order: number[],
): Choice {
  const around = given.length + shell.length;
  const others = aimed?.cameras ?? [];
  return {
    pool: [...given, ...shell, ...others, ...(found?.cameras ?? [])],
    aimedAt: [
      ...Array.from({ length: around }, () => false),
      ...others.map(() => true),
      ...(found?.aimed ?? []),
    ],
    order,
    extras: [],
    aimed,
    researched: found?.cameras.length ?? 0,
    estimate: () => null,
  };
}

function estimateOf(vis: VisMatrix, pick: Samples, taken: number[], given: number) {
  const seen = makeBits(pick.n);
  for (const c of taken) orInto(seen, rowOf(vis, c));
  return {
    covered: popcount(seen) / pick.n,
    bound: coverageBound(vis, taken, taken.length - given) / pick.n,
  };
}

/** How many cameras the targeted search may add. */
function researchCount(candidates: number): number {
  return Math.ceil(candidates / 4);
}
