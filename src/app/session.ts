/**
 * One model on the page: opened once, planned for as often as asked. Knows nothing of the page
 * or of workers; the rays are handed in.
 */
import { baselines } from '../core/baselines.ts';
import { type Bits, clearFrom, getBit, makeBits, noneOf, orInto, popcount } from '../core/bits.ts';
import type { Bvh } from '../core/bvh.ts';
import { add, type Camera, dot, moved, scale, sub } from '../core/camera.ts';
import { quicken } from '../core/fast-rays.ts';
import { inspectMesh } from '../core/inspect.ts';
import { type Limit, splitByLimit, widerElevation } from '../core/limits.ts';
import { boundsOf, type Mesh, triangleGeometry, turned } from '../core/mesh.ts';
import {
  cloudOf,
  MISS_REASONS,
  type MissReason,
  type PlanDraft,
  type PlanResult,
  plan,
  type Stage,
  warmUp,
} from '../core/plan.ts';
import type { RayVisibility } from '../core/providers.ts';
import { PlanError, prepareScene, type Scene, type TransparentMode } from '../core/scene.ts';
import { rayOffset, rowOf } from '../core/visibility.ts';
import type { Decoders } from '../io/decoders.ts';
import { type ExternalFile, parseModel } from '../io/model.ts';
import { remembering } from '../rays/memory.ts';
import type { RayPool } from '../rays/pool.ts';
import { type DisplayMesh, displayMesh } from './display.ts';
import {
  buildDocument,
  type Document,
  type ModelInfo,
  modelInfo,
  placed,
  placeInfo,
} from './document.ts';
import { PAGE_TRIANGLES } from './files.ts';
import { type Region, regionOf } from './region.ts';
import { type PlanRequest, planOptions } from './request.ts';
import { type Counted, countCameras, coverOf, lightOf, openness, type Pieces } from './shade.ts';

/** The steps of opening a model and of planning, in order; those of the planner by its names. */
export type Step = 'read' | 'inspect' | 'prepare' | Stage | 'limits' | 'comparing' | 'colouring';
export type OnStep = (step: Step, done?: number, total?: number) => void;

/** Why surface is in no picture: the planner's reasons, with the constraints told apart. */
export type Cause = Exclude<MissReason, 'constraints'> | Limit | 'several';

/** The places of one cause: the samples that stand for them, and where most of them are. */
export interface Places {
  count: number;
  /** xyz for each. */
  positions: Float32Array<ArrayBuffer>;
  region: Region;
  /** Kept out by the limits on elevation: how far to widen them, and the share that brings. */
  wider?: { elevation: [number, number]; share: number };
}

/** Evenly spread cameras, for some numbers of them up to that of the plan. */
export type Uniform = { views: number; coverage: number }[];
export type Causes = Partial<Record<Cause, Places>>;

/**
 * What is known first: the cameras, what they cover, and where. In the document the parts about
 * what is missed and the layouts to compare with stand at nothing until the whole is there.
 */
export interface Draft {
  document: Document;
  /** The cameras of the document as planned, to the last bit: what is exported. */
  views: Camera[];
  /** For each drawn triangle, how many cameras of the plan see it, and what is made of it. */
  counted: Counted;
  /** For each drawn corner, what colours it; see `coverOf`. */
  cover: Uint8Array<ArrayBuffer>;
  /** What is drawn, when it is no longer what was drawn before. */
  display: DisplayMesh | null;
  /** The area one sample stands for. */
  areaPerSample: number;
}

/** All of it. */
export interface Outcome extends Draft {
  uniform: Uniform;
  causes: Causes;
}

/** One planning, or an evaluation of the cameras given. */
export interface Job {
  request: PlanRequest;
  /** Cameras there are already: kept, or evaluated as they are. */
  given?: Camera[];
  /** What the page draws now, by what is done with transparent triangles. */
  drawn: TransparentMode;
  /** The plan the cameras given are of: it stands for what is found here, if the two agree. */
  saved?: Document;
}

/** Told of the parts of an outcome as they are ready, before all of it is. */
export interface OnPart {
  draft?: (draft: Draft) => void;
  uniform?: (uniform: Uniform) => void;
}

export interface Opening {
  onStep?: OnStep;
  /** For compressed glTF, from `decodersFor`. */
  decoders?: Decoders;
  /** Whether the back of each triangle is to be its front. */
  flip?: boolean;
}

export class Session {
  readonly info: ModelInfo;
  /** What is drawn. Given away with the first answer: `pieces` is what the session keeps. */
  readonly display: DisplayMesh;
  private readonly mesh: Mesh;
  private readonly raysFor: (bvh: Bvh) => RayPool;
  private readonly shared: boolean;
  private current: { mode: TransparentMode; scene: Scene; rays: RayPool } | null = null;
  /** What is asked about the triangles drawn, by what is done with transparent ones. */
  private readonly pieces: Partial<Record<TransparentMode, Pieces>> = {};

  /**
   * @param raysFor rays for a tree, on as many threads as suits the machine
   * @param shared whether the tree goes in shared memory
   * @throws ModelError, PlanError
   */
  constructor(
    bytes: Uint8Array,
    name: string,
    external: ExternalFile,
    raysFor: (bvh: Bvh) => RayPool,
    shared: boolean,
    { onStep = () => {}, decoders, flip = false }: Opening = {},
  ) {
    this.raysFor = raysFor;
    this.shared = shared;
    onStep('read');
    const model = parseModel(bytes, name, external, decoders);
    const mesh = flip ? turned(model.mesh) : model.mesh;
    this.mesh = mesh;
    const triangles = mesh.indices.length / 3;
    if (triangles > PAGE_TRIANGLES) throw new PlanError('page-triangles', String(triangles));
    onStep('inspect');
    const geometry = triangleGeometry(mesh);
    if (!(geometry.totalArea > 0)) throw new PlanError('no-area');
    const { format, units, notes } = model;
    const bounds = boundsOf(mesh, geometry);
    const report = inspectMesh(mesh, geometry);
    this.info = modelInfo(name, format, units, bounds, mesh.origin, flip, report, notes);
    const { display, pieces } = displayMesh(mesh, geometry);
    this.display = display;
    this.pieces.opaque = pieces;
  }

  /**
   * How open each triangle drawn lies, by what is done with transparent ones.
   * @throws the signal's reason when given up
   */
  async openness(mode: TransparentMode, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    const { scene, rays } = this.prepare(mode);
    const { pieces } = this.drawnFor(scene, mode);
    const { bounds } = scene;
    const ask = yielding(rays.until(signal), signal);
    return openness(pieces, bounds, rayOffset(bounds.diagonal), ask);
  }

  /** For each corner drawn, what colours it and how open it lies. */
  dress(mode: TransparentMode, { counted, open }: { counted?: Counted; open?: Uint8Array }) {
    const { corners } = this.pieces[mode] as Pieces;
    return {
      cover: counted ? coverOf(corners, counted) : null,
      light: open ? lightOf(corners, open) : null,
    };
  }

  /** Builds what planning needs beforehand, so that the first plan does not wait for it. */
  prepare(mode: TransparentMode = 'opaque') {
    if (this.current?.mode !== mode) {
      this.current?.rays.close();
      this.current = null;
      const scene = prepareScene(this.mesh, { shared: this.shared, transparent: mode });
      quicken(scene.bvh);
      this.current = { mode, scene, rays: remembering(this.raysFor(scene.bvh)) };
    }
    return this.current;
  }

  /** Works out ahead most of what a plan for this takes; see `warmUp` in core/plan.ts. */
  async warmUp(request: PlanRequest, signal: AbortSignal, onStep?: OnStep): Promise<void> {
    const { scene, rays } = this.prepare(request.transparent);
    await warmUp(
      scene,
      planOptions(request, scene.mesh.origin),
      yielding(rays.until(signal), signal),
      onStep,
    );
  }

  /** @throws the signal's reason when given up; PlanError, ConstraintError */
  async plan(
    { request, given, drawn, saved }: Job,
    signal: AbortSignal,
    onStep: OnStep = () => {},
    onPart: OnPart = {},
  ): Promise<Outcome> {
    onStep('prepare');
    const { scene, rays: pool } = this.prepare(request.transparent);
    const rays = yielding(pool.until(signal), signal);
    const { origin } = scene.mesh;
    const options = planOptions(request, origin, given);
    const parts: { draft?: Draft; uniform?: Uniform } = {};
    const settled = (found: Document) => (saved && agree(saved, found) ? saved : found);
    const result = await plan(
      scene,
      options,
      { select: rays, verify: rays },
      onStep,
      async (found) => {
        onStep('colouring');
        parts.draft = {
          document: settled(
            buildDocument(
              this.infoFor(scene),
              request,
              {
                ...found,
                ...NOT_YET,
                counts: { ...found.counts, reachable: 0 },
                detail: { ...found.detail, missed: NONE_YET },
              },
              origin,
            ),
          ),
          views: found.views.map(({ camera }) => moved(camera, origin)),
          ...(await this.colour(scene, request, drawn, found, rays, onStep)),
          areaPerSample: found.areaPerSample,
        };
        onPart.draft?.(parts.draft);
        onStep('comparing');
        parts.uniform = await uniformCurve(found, rays);
        onPart.uniform?.(parts.uniform);
      },
    );
    onStep('limits');
    const limits = await splitByLimit(scene, options, result.detail, rays);
    const { constraints: _, ...others } = result.detail.missed;
    const causes = placesOf(result, { ...others, ...limits }, scene);
    if (causes.elevation) {
      const wider = await widerElevation(scene, options, result.detail, limits.elevation, rays);
      if (wider) causes.elevation.wider = wider;
    }
    return {
      ...(parts.draft as Draft),
      document: settled(buildDocument(this.infoFor(scene), request, result, origin)),
      uniform: parts.uniform as Uniform,
      causes,
    };
  }

  /** Points of the surface the cameras see, in the model's own coordinates; see `cloudOf`. */
  async cloud(request: PlanRequest, cameras: Camera[]): Promise<Float64Array<ArrayBuffer>> {
    const { scene, rays } = this.prepare(request.transparent);
    const { origin } = scene.mesh;
    const options = planOptions(request, origin, cameras);
    return placed(await cloudOf(scene, options, options.given, rays), origin);
  }

  /** How many of the cameras see each triangle drawn. */
  private async colour(
    scene: Scene,
    request: PlanRequest,
    drawn: TransparentMode,
    { views, detail }: PlanDraft,
    rays: RayVisibility,
    onStep: OnStep,
  ): Promise<Pick<Draft, 'counted' | 'cover' | 'display'>> {
    const mode = request.transparent;
    const { pieces, display } = this.drawnFor(scene, mode, mode !== drawn);
    const cameras = views.map((view) => view.camera);
    // A place counts as seen from either side unless only the front is asked for.
    const rule =
      request.sides === 'both' ? { ...detail.rule, sides: 'either' as const } : detail.rule;
    const counted = await countCameras(pieces, cameras, rule, rays, (done, total) =>
      onStep('colouring', done, total),
    );
    return { counted, cover: coverOf(pieces.corners, counted), display };
  }

  /** @param anew to be drawn anew, so that `display` is wanted as well */
  private drawnFor(scene: Scene, mode: TransparentMode, anew = false) {
    const known = this.pieces[mode];
    if (known && !anew) return { pieces: known, display: null };
    const { pieces, display } = displayMesh(scene.mesh, scene.geometry);
    this.pieces[mode] = pieces;
    return { pieces, display: anew ? display : null };
  }

  close(): void {
    this.current?.rays.close();
  }

  /** As the command line writes it: the bounds are those of what is planned for. */
  private infoFor({ bounds, mesh }: Scene): ModelInfo {
    return { ...this.info, ...placeInfo(bounds, mesh.origin) };
  }
}

/** Whether a plan covers what its cameras are found to cover now, to a hundredth of a percent. */
function agree(saved: Document, found: Document): boolean {
  const close = (of: 'all' | 'exterior') =>
    Math.abs(saved.result.coverage[of].coverage - found.result.coverage[of].coverage) < 1e-4;
  return saved.cameras.length === found.cameras.length && close('all') && close('exterior');
}

/** The parts of a result that a draft has yet to get. */
const NONE_YET = Object.fromEntries(
  MISS_REASONS.map((reason) => [reason, makeBits(0)]),
) as PlanResult['detail']['missed'];
const NOT_YET = {
  missed: Object.fromEntries(MISS_REASONS.map((reason) => [reason, 0])) as PlanResult['missed'],
  baselines: [],
};

/**
 * Between one question to the rays and the next the planner works without a pause; a turn of the
 * event loop before each question lets word of a cancel through.
 */
function yielding(rays: RayVisibility, signal: AbortSignal): RayVisibility {
  const turn = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    signal.throwIfAborted();
  };
  return {
    exact: true,
    matrix: (...args) => turn().then(() => rays.matrix(...args)),
    seenByAny: (...args) => turn().then(() => rays.seenByAny(...args)),
    probe: (...args) => turn().then(() => rays.probe(...args)),
    close: () => rays.close(),
  };
}

/** Evenly spread cameras at up to eight numbers of them, closer together where they are few. */
async function uniformCurve(result: PlanDraft, rays: RayVisibility): Promise<Uniform> {
  const { space, views, counts, detail } = result;
  const { samples, rule, exterior } = detail;
  const out: Uniform = [];
  if (views.length === 0) return out;
  const outside = noneOf(samples.n, exterior);
  for (const count of spread(views.length)) {
    const layout = baselines(space, count)[0];
    const vis = await rays.matrix(samples, layout.cameras, rule);
    const union = makeBits(samples.n);
    for (let c = 0; c < vis.nCams; c++) orInto(union, rowOf(vis, c));
    clearFrom(union, outside);
    out.push({ views: count, coverage: popcount(union) / counts.exterior });
  }
  return out;
}

/** Up to eight whole numbers from 1 to `most`, evenly apart on a log scale. */
export function spread(most: number): number[] {
  const steps = 7;
  return [...new Set(Array.from({ length: steps + 1 }, (_, i) => Math.round(most ** (i / steps))))];
}

function placesOf(result: PlanResult, sets: Record<Cause, Bits>, scene: Scene): Causes {
  const { samples, rule } = result.detail;
  const out: Causes = {};
  for (const [cause, set] of Object.entries(sets) as [Cause, Bits][]) {
    const count = popcount(set);
    if (count === 0) continue;
    const which = new Uint32Array(count);
    for (let i = 0, k = 0; i < samples.n; i++) if (getBit(set, i)) which[k++] = i;
    const positions = new Float32Array(3 * count);
    which.forEach((i, k) => {
      positions.set(samples.pos.subarray(3 * i, 3 * i + 3), 3 * k);
    });
    const region = regionOf(samples, which, scene.bounds);
    // Where either side will do, normals may point into the model; the cameras are outside it.
    const outwards = dot(region.normal, sub(region.center, scene.bounds.center)) >= 0;
    if (rule.sides === 'either' && !outwards) region.normal = scale(region.normal, -1);
    region.center = add(region.center, scene.mesh.origin);
    out[cause] = { count, positions, region };
  }
  return out;
}
