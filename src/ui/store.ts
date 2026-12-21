/**
 * What the page shows, in one place. Parts of the page listen for the keys they draw. What is kept
 * here to be read by people is kept as what makes the words, so that it follows the language.
 */

import type { DisplayMesh } from '../app/display.ts';
import type { ModelInfo } from '../app/document.ts';
import { type Field, INITIAL, type Params, type Place, type Typed, typed } from '../app/params.ts';
import type { Cause, Draft, Outcome, Step } from '../app/session.ts';
import type { TransparentMode } from '../core/scene.ts';
import type { CameraText } from '../export/read.ts';
import type { Language } from '../text/index.ts';
import type { GivenFile } from '../worker/messages.ts';
import type { ModelWorker } from './model-worker.ts';

export interface Model {
  info: ModelInfo;
  display: DisplayMesh;
  /** For each corner of `display`, how often it is covered and how open it lies, once known. */
  cover: Uint8Array<ArrayBuffer> | null;
  light: Uint8Array<ArrayBuffer> | null;
  /** What was done with transparent triangles in `display`. */
  drawn: TransparentMode;
  worker: ModelWorker;
  /** What was opened: the model's own file, and all that came with it. */
  file: GivenFile;
  files: GivenFile[];
  sample: boolean;
  /** Pictures the model refers to that did not come with it. */
  missing: string[];
}

/** Cameras from a file. They are read anew for each use: some may lack what the form says. */
export interface Given {
  name: string;
  /** Those there were before the plan of that file, and not all that are in it. */
  kept?: boolean;
  files: CameraText[];
  count: number;
  /** Where its cameras were allowed to stand, when it is a plan. */
  place: Place | null;
}

export interface Planned {
  outcome: Draft;
  /** What it was planned with. */
  params: Params;
  /** Cameras there were already: evaluated, or kept and added to. */
  given: Given | null;
  /** `null` for the sample, which comes planned. */
  seconds: number | null;
}

/** What comes after the draft of a plan, part by part. `null`: still being worked out. */
export interface Rest {
  uniform: Outcome['uniform'] | null;
  causes: Outcome['causes'] | null;
  /** The whole document, as the command line writes it. */
  document: Outcome['document'] | null;
}
export const NOTHING_YET: Rest = { uniform: null, causes: null, document: null };

export interface Busy {
  kind: 'open' | 'plan' | 'render';
  title: () => string;
  since: number;
  cancel: () => void;
}

export interface State {
  model: Model | null;
  planned: Planned | null;
  rest: Rest;
  /** Cameras that every plan keeps and adds to. */
  given: Given | null;
  /** The form: as typed, what was last read from it without a mistake, and the mistakes. */
  typed: Typed;
  params: Params;
  errors: Partial<Record<Field, string>>;
  busy: Busy | null;
  step: { step: Step | 'rendering'; done?: number; total?: number } | null;
  /** Why the last thing asked for was not done. */
  problem: (() => string) | null;
  /** That something without a trace on the page was done; for a few seconds. */
  done: (() => string) | null;
  /** The camera selected, by index. */
  selected: number | null;
  /** Whether the view is round the model or through the camera selected. */
  tab: 'model' | 'camera';
  /** The cause whose places are marked on the model. */
  located: Cause | null;
  /** The line about the sample has been closed. */
  noteClosed: boolean;
  showCameras: boolean;
  showCoverage: boolean;
  showGrid: boolean;
  /** Whether the cameras are listed with their numbers, or shown as small pictures. */
  listed: 'list' | 'shots';
  /** Of `text/`, which has it already: what writes words listens for it. */
  language: Language;
}

type Key = keyof State;

const state: State = {
  model: null,
  planned: null,
  rest: NOTHING_YET,
  given: null,
  typed: typed(INITIAL),
  params: INITIAL,
  errors: {},
  busy: null,
  step: null,
  problem: null,
  done: null,
  selected: null,
  tab: 'model',
  located: null,
  noteClosed: false,
  showCameras: true,
  showCoverage: true,
  showGrid: true,
  listed: 'list',
  language: 'zh',
};

const listeners: { keys: Key[]; run: (state: Readonly<State>) => void }[] = [];

export function get(): Readonly<State> {
  return state;
}

export function set(change: Partial<State>): void {
  const changed = (Object.keys(change) as Key[]).filter((key) => change[key] !== state[key]);
  if (changed.length === 0) return;
  Object.assign(state, change);
  for (const { keys, run } of listeners) if (keys.some((key) => changed.includes(key))) run(state);
}

/** Runs now and whenever one of the keys changes. */
export function on(keys: Key[], run: (state: Readonly<State>) => void): void {
  listeners.push({ keys, run });
  run(state);
}

/** Whether the form asks for something else than the result was planned with. */
export function outdated({ planned, params }: Readonly<State>): boolean {
  return planned !== null && JSON.stringify(planned.params) !== JSON.stringify(params);
}
