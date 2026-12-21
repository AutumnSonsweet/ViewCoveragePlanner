/** What the page and the worker that holds a model say to each other. */

import type { DisplayMesh } from '../app/display.ts';
import type { ModelInfo } from '../app/document.ts';
import type { Fault } from '../app/fault.ts';
import type { PlanRequest } from '../app/request.ts';
import type { Draft, Job, Outcome, Step, Uniform } from '../app/session.ts';
import type { Counted } from '../app/shade.ts';
import type { Camera } from '../core/camera.ts';
import type { TransparentMode } from '../core/scene.ts';

export interface GivenFile {
  path: string;
  size: number;
  file: File;
}

/** What colours each triangle drawn. */
export interface Shades {
  counted: Counted;
  open: Uint8Array;
}

export interface Opened {
  info: ModelInfo;
  display: DisplayMesh;
  /** For each corner drawn, what colours it and how open it lies, as far as it is known. */
  cover: Uint8Array<ArrayBuffer> | null;
  light: Uint8Array<ArrayBuffer> | null;
  /** Pictures the model refers to that were not given. */
  missing: string[];
}

export type ToWorker =
  /** Asked once, first. `model` is one of `files`, by index; `shades`: worked out before. */
  | { type: 'open'; files: GivenFile[]; model: number; flip: boolean; shades?: Shades }
  | { type: 'plan'; id: number; job: Job }
  | { type: 'cancel'; id: number }
  /** Points of the surface these cameras see; see `Session.cloud`. */
  | { type: 'cloud'; id: number; request: PlanRequest; cameras: Camera[] }
  /** The plan likely to be asked for, if any: what can be worked out ahead is. */
  | { type: 'warm'; request: PlanRequest | null }
  /** No more of that for now. */
  | { type: 'rest' };

/** What a draft does not have yet. */
export type Rest = Pick<Outcome, 'document' | 'causes'>;

export type FromWorker =
  /** `id`: of the plan; none for the opening of a model. */
  | { type: 'step'; id?: number; step: Step; done?: number; total?: number }
  | ({ type: 'opened' } & Opened)
  | { type: 'not-opened'; fault: Fault }
  /** How open the surface drawn lies. */
  | { type: 'lit'; mode: TransparentMode; light: Uint8Array<ArrayBuffer> }
  /** All that was to be worked out ahead is. */
  | { type: 'warmed' }
  /** A plan is answered in parts: the draft, the curve to compare with, and the rest. */
  | { type: 'drafted'; id: number; draft: Draft }
  | { type: 'compared'; id: number; uniform: Uniform }
  | { type: 'planned'; id: number; rest: Rest }
  | { type: 'cancelled'; id: number }
  | { type: 'clouded'; id: number; points: Float64Array<ArrayBuffer> }
  | { type: 'failed'; id: number; fault: Fault };
