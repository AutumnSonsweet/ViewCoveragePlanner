/**
 * What a run starts from: the model measured, with its tree, and drawn from it for one set of
 * options the samples, the room for cameras, and what counts as seen.
 */
import { type Bvh, buildBvh } from './bvh.ts';
import {
  type Bounds,
  boundsOf,
  type Mesh,
  type TriangleGeometry,
  triangleGeometry,
  withoutTransparent,
} from './mesh.ts';
import type { PlanOptions } from './plan.ts';
import type { RayVisibility } from './providers.ts';
import type { Search } from './reach.ts';
import { deriveSeed } from './rng.ts';
import { type Samples, sampleSurface } from './sampling.ts';
import { type CameraSpace, cameraSpace } from './space.ts';
import { rayOffset, type SeenRule } from './visibility.ts';
import type { VoxelGrid } from './voxel.ts';

export interface Scene {
  mesh: Mesh;
  geometry: TriangleGeometry;
  bounds: Bounds;
  bvh: Bvh;
  /** Which space is open and which shut in; see `voxelsOf`. */
  voxels?: VoxelGrid;
  /** The samples last drawn, by how; see `samplesOf`. */
  samples?: Map<string, Samples>;
}

/** A mistake in what was asked for; `code` says which, for whoever words the message. */
export class PlanError extends Error {
  code: string;
  constructor(code: string, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

/**
 * What to do with triangles of materials that can be seen through: count them as `opaque`
 * surface, which blocks the view like any other, or `ignore` them: then they neither block the
 * view nor count as surface to photograph.
 */
export type TransparentMode = 'opaque' | 'ignore';

export interface SceneOptions {
  /** Put the tree in memory worker threads can use. */
  shared?: boolean;
  transparent?: TransparentMode;
}

/** Measures a mesh and builds its tree. */
export function prepareScene(model: Mesh, options: SceneOptions = {}): Scene {
  const mesh = options.transparent === 'ignore' ? withoutTransparent(model) : model;
  const geometry = triangleGeometry(mesh);
  if (!(geometry.totalArea > 0))
    throw new PlanError(mesh === model ? 'no-area' : 'all-transparent');
  return {
    mesh,
    geometry,
    bounds: boundsOf(mesh, geometry),
    bvh: buildBvh(mesh.positions, mesh.indices, options.shared),
  };
}

/** The bounds of the model, around the point the cameras look at. */
export function boundsFor(scene: Scene, { aim }: PlanOptions): Bounds {
  return aim ? boundsOf(scene.mesh, scene.geometry, aim) : scene.bounds;
}

/** Where the cameras may stand, and what counts as seen. */
export function groundOf(
  scene: Scene,
  options: PlanOptions,
): { space: CameraSpace; rule: SeenRule } {
  const bounds = boundsFor(scene, options);
  return {
    space: cameraSpace(bounds, options.constraints),
    rule: {
      sides: options.sides === 'either' ? 'either' : 'front',
      maxIncidence: options.maxIncidence,
      minDensity: options.minDensity,
      imageHeight: options.imageHeight,
      offset: rayOffset(scene.bounds.diagonal),
    },
  };
}

/** Sets of samples kept for a scene: those of the last plan and of the one before. */
const SAMPLES_KEPT = 4;

/** The samples the cameras are picked on, or the separate ones they are checked on. */
export function samplesOf(scene: Scene, options: PlanOptions, use: 'pick' | 'check'): Samples {
  const [n, stream] = use === 'pick' ? [options.samples, 1] : [options.checkSamples, 2];
  const bothSides = options.sides === 'both';
  const key = [n, stream, options.seed, bothSides].join();
  scene.samples ??= new Map();
  const kept = scene.samples;
  const samples =
    kept.get(key) ??
    sampleSurface(scene.mesh, scene.geometry, n, {
      seed: deriveSeed(options.seed, stream),
      bothSides,
    });
  // Last in the order of the map, which is the order they are let go in.
  kept.delete(key);
  kept.set(key, samples);
  for (const oldest of kept.keys()) {
    if (kept.size <= SAMPLES_KEPT) break;
    kept.delete(oldest);
  }
  return samples;
}

export function searchOf(scene: Scene, options: PlanOptions, rays: RayVisibility): Search {
  return {
    ...groundOf(scene, options),
    scene,
    samples: samplesOf(scene, options, 'check'),
    rays,
    lines: options.sightLines,
  };
}
