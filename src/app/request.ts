/** What a run is asked for, whichever shell asks: the command line or the page. */
import { type Camera, moved, scale, sub } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';
import type { Goal, PlanOptions } from '../core/plan.ts';
import type { TransparentMode } from '../core/scene.ts';
import { type Constraints, FULL_ELEVATION } from '../core/space.ts';

export type Preset = 'orbit' | 'turntable' | 'free';
/** The limits of elevation each preset starts from. */
export const PRESET_ELEVATION: Record<Preset, [number, number]> = {
  orbit: FULL_ELEVATION,
  turntable: [0, 60],
  free: FULL_ELEVATION,
};

export interface PlanRequest {
  command: 'plan' | 'evaluate' | 'inspect';
  goal: Goal;
  /** How many views each place is wanted in. */
  minViews: number;
  constraints: Constraints;
  preset: Preset;
  aim?: Vec3;
  sides: 'front' | 'either' | 'both';
  transparent: TransparentMode;
  maxIncidence: number;
  minDensity: number;
  /** Width and height of the pictures, in pixels. */
  resolution: [number, number];
  candidates: number;
  samples: number;
  checkSamples: number;
  seed: number;
}

/** What is taken where nothing else is asked for. */
export const DEFAULTS = {
  views: 12,
  maxViews: 64,
  fov: 40,
  resolution: [1024, 1024] as [number, number],
  candidates: 1000,
  samples: 50_000,
  checkSamples: 100_000,
  seed: 1,
};

/** Lines of sight tried for a sample no candidate sees, to find a camera that does. */
const PROBES = 256;
/** And for one no camera sees, before it is counted out of sight. */
const SIGHT_LINES = 1024;

/** @param origin of the mesh planned for: the planner has everything from there */
export function planOptions(request: PlanRequest, origin: Vec3, given: Camera[] = []): PlanOptions {
  return {
    goal: request.goal,
    constraints: request.constraints,
    aim: request.aim && sub(request.aim, origin),
    sides: request.sides,
    maxIncidence: request.maxIncidence,
    minDensity: request.minDensity,
    imageHeight: request.resolution[1],
    given: given.map((camera) => moved(camera, scale(origin, -1))),
    candidates: request.candidates,
    samples: request.samples,
    checkSamples: request.checkSamples,
    seed: request.seed,
    probes: PROBES,
    sightLines: SIGHT_LINES,
    minViews: request.minViews,
  };
}

/** A number written out in full: no empty string, no trailing letters. NaN for anything else. */
export function toNumber(text: string): number {
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text.trim()) ? Number(text) : Number.NaN;
}
