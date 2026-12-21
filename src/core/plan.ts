/**
 * The whole run: candidate cameras, what each sees, which to take (choose.ts), then the count
 * that is reported, made with rays on samples the cameras were not chosen with (count.ts), and
 * why the rest is in no picture (account.ts).
 *
 * Three things a scene would give separately are separate here too, though one model gives them
 * all for now: what is photographed (the samples), what blocks the view (the tree in
 * `Scene.bvh`), and where a camera may stand (`CameraSpace`).
 */

import { account } from './account.ts';
import { type Bits, fullBits, getBit, popcount } from './bits.ts';
import { type Camera, cameraProblem } from './camera.ts';
import { choose } from './choose.ts';
import { count } from './count.ts';
import type { Vec3 } from './mesh.ts';
import type { RayVisibility, VisibilityProvider } from './providers.ts';
import { exteriorOf } from './reach.ts';
import type { Samples } from './sampling.ts';
import { PlanError, type Scene, samplesOf, searchOf } from './scene.ts';
import { type CameraSpace, type Constraints, candidateCameras } from './space.ts';
import type { SeenRule } from './visibility.ts';
import { voxelsOf } from './voxel.ts';

/**
 * What coverage is a share of: all the surface; the exterior, which is what can be seen from
 * outside the model along a straight line, whatever the constraints; and as much of that as the
 * constraints let a camera see. Each is a part of the one before.
 */
export type Denominator = 'all' | 'exterior' | 'reachable';

export type Goal =
  /** The most coverage from this many views. `exact`: fill up with second looks if coverage runs out. */
  | { kind: 'views'; views: number; exact: boolean }
  /** The fewest views that reach this share of a denominator. */
  | { kind: 'coverage'; coverage: number; of: Denominator; maxViews: number }
  /** Score the given cameras as they are. `compare`: also plan as many, to set beside them. */
  | { kind: 'evaluate'; compare: boolean };

export interface PlanOptions {
  goal: Goal;
  constraints: Constraints;
  /** The point cameras look at; the middle of the bounding box when left out. */
  aim?: Vec3;
  /** `both` counts the two sides of every triangle as surface of their own. */
  sides: 'front' | 'either' | 'both';
  maxIncidence: number;
  minDensity: number;
  imageHeight: number;
  /** Cameras to keep (planning adds to them) or to score (`evaluate`). */
  given: Camera[];
  candidates: number;
  /** Samples the cameras are chosen on, and the separate ones the result is counted on. */
  samples: number;
  checkSamples: number;
  seed: number;
  /** Lines of sight tried for a sample no candidate sees, to find a camera that does. */
  probes: number;
  /** And for one no camera sees, before it is called out of sight or out of reach. */
  sightLines: number;
  /**
   * Search again, before choosing, for cameras that see what no candidate does (default true):
   * up to a quarter as many again as `candidates`.
   */
  research?: boolean;
  /**
   * How many views each place is wanted in (1 when left out): the choice counts each sample's
   * views up to this many, and the result says how much is seen this many times.
   */
  minViews?: number;
}

/** Why a piece of surface is in no picture. */
export type MissReason =
  /** Shut in: the space in front of it does not join the outside. */
  | 'sealed'
  /** In a hollow open to the outside, with no line of sight out of it. */
  | 'no-sight'
  /** In a gap too narrow to tell which of the two. */
  | 'unresolved'
  /** Of the exterior, but seen from no place the constraints allow. */
  | 'constraints'
  /** A candidate camera sees it; that camera is not among those taken. */
  | 'budget'
  /** An allowed place sees it, but no candidate stood there. */
  | 'not-searched';

export const MISS_REASONS: MissReason[] = [
  'sealed',
  'no-sight',
  'unresolved',
  'constraints',
  'budget',
  'not-searched',
];

/** Where on the surface the counts lie: the samples they were made on, and sets of them. */
export interface PlanDetail {
  samples: Samples;
  rule: SeenRule;
  exterior: Bits;
  /** Of the exterior. What the cameras see besides is in neither `covered` nor `missed`. */
  covered: Bits;
  /** The samples not covered, by reason. */
  missed: Record<MissReason, Bits>;
}

export interface PlannedView {
  camera: Camera;
  /** `given` by the caller, `planned` for coverage, or `extra`: a second look, adding none. */
  source: 'given' | 'planned' | 'extra';
  /** One of the cameras of the free preset that are aimed at a point of the surface. */
  aimed: boolean;
  /** It stands in a gap or a hollow of the model; see `isOutside` in standing.ts. */
  inCavity: boolean;
  azimuth: number;
  elevation: number;
  distance: number;
  /** Samples of the exterior this view adds to those before it, and others it adds. */
  gain: number;
  innerGain: number;
}

export interface PlanResult {
  space: CameraSpace;
  views: PlannedView[];
  /** Counts of the samples the result was measured on. Each is a part of the one before. */
  counts: { all: number; exterior: number; reachable: number; covered: number };
  /**
   * Samples the views see that are not of the exterior, at least once and at least `minViews`
   * times: surface in a hollow, which only a camera near it has in sight.
   */
  inner: { covered: number; atLeast: number };
  /** The area one such sample stands for, in model units squared. */
  areaPerSample: number;
  /** Samples no view sees, by reason; with those that are seen they add up to `all`. */
  missed: Record<MissReason, number>;
  /**
   * Samples of the exterior covered by the first `views` of the greedy order, which runs past the plan, and of
   * those, the ones seen by at least `minViews`.
   */
  curve: { views: number; covered: number; atLeast: number }[];
  minViews: number;
  /**
   * Samples of the exterior the plan's views see at least once, twice, ...: entry j - 1 for j
   * views, up to `OVERLAP_LEVELS` or `minViews`, whichever is more. The first is `counts.covered`.
   */
  overlap: number[];
  /** Layouts used without planning, with as many cameras as the plan. */
  baselines: { id: string; views: number; covered: number; elevation?: number }[];
  /** `evaluate` with `compare`: what planning as many views covers, and sees `minViews` times. */
  comparison: { views: number; covered: number; atLeast: number } | null;
  /**
   * What the choosing itself saw, on its own samples, as shares of all the surface: the plan,
   * and the most any equal number of these candidates could cover (the given cameras kept, the
   * extra ones left out). `null` when nothing was chosen.
   */
  estimate: { covered: number; bound: number } | null;
  /** A coverage goal: whether it was reached. */
  reached: boolean | null;
  /**
   * The number of views after which no candidate added anything, if that came before the views
   * or the coverage asked for.
   */
  ranOutAt: number | null;
  /** How many candidate cameras there were: about as many as asked for, and those aimed at the surface. */
  candidates: number;
  /** The free preset: cameras aimed at the surface made, and places with no room for one. */
  aimed: { cameras: number; noRoom: number } | null;
  /** Candidates the second, targeted search added. */
  researched: number;
  /**
   * Given cameras, by index, that the constraints would not allow: inside the model's bounding
   * sphere, or outside the limits of azimuth and elevation; with the free preset, shut inside
   * the model or, unless cavities are allowed, in one. What they see is counted all the same.
   */
  givenOutside: number[];
  detail: PlanDetail;
}

/**
 * What is known of the result once the cameras are chosen and counted, before what they miss is
 * put down to its reasons and other layouts are set beside them.
 */
export interface PlanDraft extends Omit<PlanResult, 'counts' | 'missed' | 'baselines' | 'detail'> {
  counts: Omit<PlanResult['counts'], 'reachable'>;
  detail: Omit<PlanDetail, 'missed'>;
}

export type Stage =
  'sampling' | 'visibility' | 'aiming' | 'searching' | 'selecting' | 'verifying' | 'accounting';
export type OnStage = (stage: Stage, done?: number, total?: number) => void;

/** What the candidates see is worked out ahead only up to this size, in bytes. */
const MAX_AHEAD = 2 ** 26;

/**
 * Works out ahead what a plan with these options takes, for rays that remember what they were
 * asked (rays/memory.ts): first what does not turn on the constraints, then what the candidates
 * see. The plan asks the same questions, so it comes out the same with this or without.
 */
export async function warmUp(
  scene: Scene,
  options: PlanOptions,
  rays: RayVisibility,
  onStage: (stage: Stage, done?: number, total?: number) => void = () => {},
): Promise<void> {
  const pick = samplesOf(scene, options, 'pick');
  voxelsOf(scene);
  const search = searchOf(scene, options, rays);
  await exteriorOf(search, fullBits(search.samples.n));
  const { space, rule } = search;
  const shell = candidateCameras(space, options.candidates);
  if (shell.length * Math.ceil(options.samples / 8) <= MAX_AHEAD)
    await rays.matrix(pick, shell, rule, (done, total) => onStage('visibility', done, total));
}

/** The most points a cloud of the surface has: as many as splatting starts from without one. */
const CLOUD = 100_000;

/**
 * Points of the surface that at least one of the cameras sees, spread evenly, from the mesh's
 * origin as everything is.
 */
export async function cloudOf(
  scene: Scene,
  options: PlanOptions,
  cameras: Camera[],
  rays: RayVisibility,
): Promise<Float64Array> {
  const { samples, rule } = searchOf(scene, options, rays);
  const seen = await rays.seenByAny(samples, cameras, rule, fullBits(samples.n));
  const each = Math.max(1, popcount(seen) / CLOUD);
  const out: number[] = [];
  for (let i = 0, k = 0; i < samples.n; i++)
    if (getBit(seen, i) && k++ >= (out.length / 3) * each)
      out.push(samples.pos[3 * i], samples.pos[3 * i + 1], samples.pos[3 * i + 2]);
  return Float64Array.from(out);
}

/** @param onDraft waited for before the rest is worked out */
export async function plan(
  scene: Scene,
  options: PlanOptions,
  providers: { select: VisibilityProvider; verify: RayVisibility },
  onStage: OnStage = () => {},
  onDraft: (draft: PlanDraft) => Promise<void> | void = () => {},
): Promise<PlanResult> {
  const k = checked(options);
  onStage('sampling');
  samplesOf(scene, options, 'check');
  const choice = await choose(scene, options, k, providers.select, onStage);
  const counted = await count(scene, options, k, choice, providers.verify, onStage);
  await onDraft(counted.draft);
  onStage('accounting');
  return account(scene, counted, providers.verify);
}

/** How many views are to see each place. @throws PlanError for what cannot be planned */
function checked({ goal, given, minViews: k = 1 }: PlanOptions): number {
  given.forEach((camera, i) => {
    const problem = cameraProblem(camera);
    if (problem) throw new PlanError('bad-camera', `${i + 1}: ${problem}`);
  });
  if (goal.kind === 'evaluate' && given.length === 0) throw new PlanError('no-cameras');
  if (goal.kind === 'views' && given.length > goal.views)
    throw new PlanError('more-given-than-views');
  if (!(Number.isInteger(k) && k >= 1)) throw new PlanError('min-views', String(k));
  const most =
    goal.kind === 'views' ? goal.views : goal.kind === 'coverage' ? goal.maxViews : given.length;
  if (k > most) throw new PlanError('min-views-above-views', `${k} > ${most}`);
  return k;
}
