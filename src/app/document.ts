/**
 * The file of cameras a run ends in: everything needed to set the cameras up again
 * elsewhere, and the numbers of the report. Nothing in it depends on when or where it was made.
 */
import { add, moved } from '../core/camera.ts';
import type { MeshReport } from '../core/inspect.ts';
import type { Bounds, Vec3 } from '../core/mesh.ts';
import { MISS_REASONS, type MissReason, type PlanResult } from '../core/plan.ts';
import { wilsonInterval } from '../core/stats.ts';
import { cameraConventions, cameraFields } from '../export/json.ts';
import type { Format, ImportNote } from '../io/common.ts';
import type { PlanRequest } from './request.ts';

export const FORMAT = 'view-coverage-planner/1';

/** A part of the surface: its area, how much of it is covered, and the 95 % interval of that. */
export interface Share {
  area: number;
  covered_area: number;
  coverage: number;
  interval: [number, number];
}

export interface CameraEntry {
  index: number;
  source: 'given' | 'planned' | 'extra';
  /** The free preset: aimed at a point of the surface (`target`), not at the aim point. */
  aimed_at_surface: boolean;
  /** It stands in a gap or a hollow of the model. */
  in_cavity: boolean;
  position: number[];
  target: number[];
  up: number[];
  camera_to_world: number[][];
  azimuth: number;
  elevation: number;
  distance: number;
  projection: 'perspective' | 'orthographic';
  fov_y: number;
  aspect: number;
  ortho_scale?: number;
  clip_start?: number;
  clip_end?: number;
  width: number;
  height: number;
  fx?: number;
  fy?: number;
  cx: number;
  cy: number;
  /** Surface of the exterior this view adds to the views before it. */
  new_area: number;
  new_coverage: number;
  /** And surface that is not of the exterior. */
  new_area_in_cavities: number;
}

export interface ModelInfo {
  file: string;
  format: Format;
  units: 'm' | null;
  bounds: { min: number[]; max: number[] };
  center: number[];
  radius: number;
  /** Turned over on request: the front of each triangle is what is its back in the file. */
  flipped_normals: boolean;
  inspection: Inspection;
  notes: ImportNote[];
}

/** The mesh report under the names this file uses. */
export interface Inspection {
  triangles: number;
  vertices: number;
  welded_vertices: number;
  components: number;
  surface_area: number;
  degenerate_faces: number;
  invalid_faces: number;
  duplicate_faces: number;
  boundary_edges: number;
  non_manifold_edges: number;
  inconsistent_edges: number;
  watertight: boolean;
  consistent_normals: boolean;
  inward_normals: boolean | null;
  /** Triangles of materials that can be seen through (glTF: blended, cut out or transmitting). */
  transparent_faces: number;
  transparent_area: number;
}

export interface Document {
  format: typeof FORMAT;
  model: ModelInfo;
  conventions: Record<string, string>;
  settings: Record<string, unknown>;
  result: {
    views: number;
    check_samples: number;
    coverage: { all: Share; exterior: Share; reachable: Share };
    /** Surface in gaps and hollows: open to the outside, but in no straight line from there. */
    cavities: Share;
    missed: Record<MissReason, { area: number; share: number }>;
    target: { coverage: number; of: string; reached: boolean } | null;
    /**
     * Views after which no candidate added coverage, when that came before the number asked for
     * or the coverage asked for.
     */
    ran_out_at: number | null;
    /** What the choice saw on its own samples, and the most that many candidates could cover. */
    selection: { coverage: number; bound: number } | null;
    /** `evaluate`: what choosing as many views covers, as a share of the exterior. */
    comparison: { views: number; coverage: number; coverage_min_views?: number } | null;
    /** Given cameras, counted from 1, that the constraints would not allow. */
    given_outside_constraints: number[];
    /** The free preset: cameras aimed at the surface made, and places with no room for one. */
    aimed_at_surface: { cameras: number; no_room: number } | null;
    /** Candidates added by the second, targeted search, of `settings.candidates`. */
    researched_cameras: number;
    /** With --min-views above 1: the surface seen by at least that many views. */
    min_views: {
      views: number;
      coverage: { all: Share; exterior: Share; reachable: Share };
    } | null;
    /** Overlap: the share of the exterior seen by at least 1, 2, ... views. */
    overlap: { views: number; area: number; share: number }[];
  };
  cameras: CameraEntry[];
  /** `coverage_min_views`: with --min-views above 1, the share seen that many times. */
  curve: { views: number; coverage: number; coverage_min_views?: number }[];
  baselines: { layout: string; views: number; coverage: number; elevation?: number }[];
}

export function modelInfo(
  file: string,
  format: Format,
  units: 'm' | null,
  bounds: Bounds,
  origin: Vec3,
  flipped: boolean,
  inspection: MeshReport,
  notes: ImportNote[],
): ModelInfo {
  return {
    file,
    format,
    units,
    ...placeInfo(bounds, origin),
    flipped_normals: flipped,
    inspection: {
      triangles: inspection.triangles,
      vertices: inspection.vertices,
      welded_vertices: inspection.weldedVertices,
      components: inspection.components,
      surface_area: inspection.totalArea,
      degenerate_faces: inspection.degenerateFaces,
      invalid_faces: inspection.invalidFaces,
      duplicate_faces: inspection.duplicateFaces,
      boundary_edges: inspection.boundaryEdges,
      non_manifold_edges: inspection.nonManifoldEdges,
      inconsistent_edges: inspection.inconsistentEdges,
      watertight: inspection.watertight,
      consistent_normals: inspection.consistentNormals,
      inward_normals: inspection.inwardNormals,
      transparent_faces: inspection.transparentFaces,
      transparent_area: inspection.transparentArea,
    },
    notes,
  };
}

/** Where a model lies, in its own coordinates. */
export function placeInfo({ min, max, center, radius }: Bounds, origin: Vec3) {
  return {
    bounds: { min: [...add(min, origin)], max: [...add(max, origin)] },
    center: [...add(center, origin)],
    radius,
  };
}

/** Points from the mesh's origin, in the model's own coordinates. */
export function placed(points: Float64Array, origin: Vec3): Float64Array<ArrayBuffer> {
  return Float64Array.from(points, (v, i) => v + origin[i % 3]);
}

/** @param origin of the mesh the result is of: the document has the model's own coordinates */
export function buildDocument(
  model: ModelInfo,
  request: PlanRequest,
  result: PlanResult,
  origin: Vec3,
): Document {
  const { counts, areaPerSample: unit } = result;
  const share = (part: number, covered = counts.covered): Share => ({
    area: part * unit,
    covered_area: covered * unit,
    coverage: part > 0 ? covered / part : 0,
    interval: wilsonInterval(covered, part),
  });
  const k = result.minViews;
  const coveredK = result.overlap[k - 1];
  const { inner } = result;
  const [width, height] = request.resolution;
  const { goal, constraints } = request;
  return {
    format: FORMAT,
    model,
    conventions: {
      ...cameraConventions(constraints.upAxis, model.units),
      azimuth:
        constraints.upAxis === 'y'
          ? 'around +Y from the aim point: 0 is +Z, 90 is +X'
          : 'around +Z from the aim point: 0 is +X, 90 is +Y',
      coverage: 'shares between 0 and 1; interval is the 95 % Wilson interval',
      exterior: 'surface that a straight line from outside the model meets, whatever the limits',
      shares_of_exterior:
        'new_coverage, curve, overlap, baselines and comparison are shares of the exterior',
    },
    settings: {
      command: request.command,
      preset: request.preset,
      goal:
        goal.kind === 'views'
          ? { views: goal.views, exact: goal.exact }
          : goal.kind === 'coverage'
            ? { coverage: goal.coverage, of: goal.of, max_views: goal.maxViews }
            : { compare: goal.compare },
      azimuth: result.space.azimuth,
      elevation: result.space.elevation,
      distances: result.space.distances,
      aimed_distance: result.space.aimed && {
        nearest: result.space.aimed.least,
        farthest: result.space.aimed.distance,
      },
      frame_all: constraints.frameAll,
      allow_cavities: constraints.cavities ?? false,
      aim: [...add(result.space.center, origin)],
      projection: constraints.lens.ortho ? 'orthographic' : 'perspective',
      fov_y: constraints.lens.fovY,
      resolution: [width, height],
      max_incidence: request.maxIncidence,
      min_density: request.minDensity,
      sides: request.sides,
      min_views: k,
      transparent: request.transparent,
      candidates: result.candidates,
      candidates_asked_for: request.candidates,
      samples: request.samples,
      check_samples: request.checkSamples,
      seed: request.seed,
    },
    result: {
      views: result.views.length,
      check_samples: counts.all,
      coverage: {
        all: share(counts.all, counts.covered + inner.covered),
        exterior: share(counts.exterior),
        reachable: share(counts.reachable),
      },
      cavities: share(inner.covered + result.missed['no-sight'], inner.covered),
      missed: Object.fromEntries(
        MISS_REASONS.map((reason) => [
          reason,
          { area: result.missed[reason] * unit, share: result.missed[reason] / counts.all },
        ]),
      ) as Document['result']['missed'],
      target:
        goal.kind === 'coverage'
          ? { coverage: goal.coverage, of: goal.of, reached: result.reached === true }
          : null,
      ran_out_at: result.ranOutAt,
      selection: result.estimate && {
        coverage: result.estimate.covered,
        bound: result.estimate.bound,
      },
      comparison: result.comparison && {
        views: result.comparison.views,
        coverage: ratio(result.comparison.covered, counts.exterior),
        ...(k > 1 ? { coverage_min_views: ratio(result.comparison.atLeast, counts.exterior) } : {}),
      },
      given_outside_constraints: result.givenOutside.map((i) => i + 1),
      aimed_at_surface: result.aimed && {
        cameras: result.aimed.cameras,
        no_room: result.aimed.noRoom,
      },
      researched_cameras: result.researched,
      min_views:
        k > 1
          ? {
              views: k,
              coverage: {
                all: share(counts.all, coveredK + inner.atLeast),
                exterior: share(counts.exterior, coveredK),
                reachable: share(counts.reachable, coveredK),
              },
            }
          : null,
      overlap: result.overlap.map((seen, i) => ({
        views: i + 1,
        area: seen * unit,
        share: ratio(seen, counts.exterior),
      })),
    },
    cameras: result.views.map((view, i) => ({
      index: i + 1,
      source: view.source,
      aimed_at_surface: view.aimed,
      in_cavity: view.inCavity,
      ...cameraFields(moved(view.camera, origin), width, height),
      azimuth: view.azimuth,
      elevation: view.elevation,
      distance: view.distance,
      new_area: view.gain * unit,
      new_coverage: ratio(view.gain, counts.exterior),
      new_area_in_cavities: view.innerGain * unit,
    })),
    curve: result.curve.map((point) => ({
      views: point.views,
      coverage: ratio(point.covered, counts.exterior),
      ...(k > 1 ? { coverage_min_views: ratio(point.atLeast, counts.exterior) } : {}),
    })),
    baselines: result.baselines.map((b) => ({
      layout: b.id,
      views: b.views,
      coverage: ratio(b.covered, counts.exterior),
      ...(b.elevation === undefined ? {} : { elevation: b.elevation }),
    })),
  };
}

function ratio(part: number, whole: number): number {
  return whole > 0 ? part / whole : 0;
}
