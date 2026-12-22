/** What can be done on the page, whichever control asks for it. */

import { baseName, PAGE_BYTES, pickModel } from '../app/files.ts';
import type { Remedy } from '../app/findings.ts';
import { sameModel } from '../app/match.ts';
import {
  INITIAL,
  type Params,
  readTyped,
  type Saved,
  savedPlan,
  type Typed,
  toArguments,
  toRequest,
  typed,
  usualUp,
} from '../app/params.ts';
import type { Cause, OnStep } from '../app/session.ts';
import { upVector } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';
import { type CamerasRead, type CameraText, readCameraTexts } from '../export/read.ts';
import { Said, t } from '../text/index.ts';
import type { GivenFile } from '../worker/messages.ts';
import { ModelWorker } from './model-worker.ts';
import { readTexts } from './read-files.ts';
import { loadSample, MODEL as SAMPLE, type Sample } from './sample.ts';
import {
  type Busy,
  type Given,
  get,
  type Model,
  NOTHING_YET,
  outdated,
  type Planned,
  set,
} from './store.ts';

const isPlan = ({ path }: GivenFile) => /\.vcp\.json$/i.test(path);

/**
 * Opens the model among the files, and the plan. What is on the page stays until the new model
 * is read.
 */
export async function importFiles(files: GivenFile[]): Promise<void> {
  const plan = files.find(isPlan);
  if (plan && files.length === 1) return openPlan(plan.file);
  await importModel(files);
  if (plan && get().model?.files === files) await openPlan(plan.file);
}

async function importModel(files: GivenFile[]): Promise<void> {
  const picked = pickModel(files);
  if ('error' in picked) return set({ problem: () => t.problems.import(picked.error()) });
  const { model } = picked;
  const name = baseName(model.path);
  const size = files.reduce((sum, file) => sum + file.size, 0);
  if (size > PAGE_BYTES) {
    const megabytes = (bytes: number) => Math.ceil(bytes / 2 ** 20);
    return set({
      problem: () =>
        t.problems.importFile(name, t.problems.tooLarge(megabytes(size), megabytes(PAGE_BYTES))),
    });
  }
  await open(name, files, files.indexOf(model));
}

/** Opens the model again with its fronts and backs changed over. */
export async function flipNormals(): Promise<void> {
  const { model, params } = get();
  if (!model) return;
  const { file, files, info } = model;
  const flip = !info.flipped_normals;
  await open(info.file, files, files.indexOf(file), { flip, up: params.upAxis });
}

export async function openSample(): Promise<void> {
  get().busy?.cancel();
  let given = false;
  const cancel = () => {
    given = true;
    set({ busy: null, step: null });
  };
  const title = () => t.status.opening(SAMPLE);
  set({
    busy: { kind: 'open', title, since: performance.now(), cancel },
    step: null,
    problem: null,
  });
  const sample = await loadSample().catch(() => null);
  // Something else was opened while the sample was on its way.
  if (given) return;
  if (!sample) return set({ busy: null, problem: () => t.problems.sample });
  setParams(INITIAL);
  await open(sample.files[0].path, sample.files, 0, { sample });
}

async function open(
  name: string,
  files: GivenFile[],
  model: number,
  how: { sample?: Sample; flip?: boolean; up?: Params['upAxis'] } = {},
): Promise<void> {
  const { sample, flip = false } = how;
  get().busy?.cancel();
  const outcome = sample?.outcome ?? null;
  const worker = new ModelWorker();
  let given = false;
  const cancel = () => {
    given = true;
    worker.close();
    set({ busy: null, step: null });
  };
  set({
    busy: {
      kind: 'open',
      title: () => t.status.opening(name),
      since: performance.now(),
      cancel,
    },
    step: null,
    problem: null,
  });
  try {
    const tell: OnStep = (step, done, total) => {
      if (!given) set({ step: { step, done, total } });
    };
    const opened = await worker.open(files, model, flip, tell, sample?.shades);
    get().model?.worker.close();
    worker.onLit = (mode, light) => {
      const { model } = get();
      if (model?.worker === worker && model.drawn === mode) set({ model: { ...model, light } });
    };
    const upAxis = how.up ?? usualUp(opened.info.format);
    set({
      typed: { ...get().typed, upAxis },
      params: { ...get().params, upAxis },
      model: {
        ...opened,
        drawn: 'opaque',
        worker,
        file: files[model],
        files,
        sample: sample !== undefined,
      },
      planned: outcome && { outcome, params: INITIAL, given: null, seconds: null },
      rest: outcome ?? NOTHING_YET,
      given: null,
      selected: null,
      tab: 'model',
      located: null,
      busy: null,
      step: null,
    });
  } catch (error) {
    if (given) return;
    worker.close();
    const why = said(error);
    set({ busy: null, step: null, problem: () => t.problems.importFile(name, why()) });
  }
}

export function canPlan(): boolean {
  const { model, busy, errors } = get();
  return model !== null && busy === null && Object.keys(errors).length === 0;
}

/** Plans anew; cameras taken in to be kept are. */
export function startPlan(): Promise<void> {
  return run(get().given, false);
}

/** How much the cameras of a file cover, as they are. */
export function evaluate(given: Given): Promise<void> {
  return run(given, true);
}

/** Cameras of a file; what it leaves out of them is as the form has it. @throws CamerasError */
export function camerasOf(files: CameraText[], params: Params, center: number[]): CamerasRead {
  const { upAxis, fov, resolution } = params;
  return readCameraTexts(files, {
    position: [0, 0, 0],
    target: center as Vec3,
    upAxis,
    up: upVector(upAxis),
    fovY: fov,
    aspect: resolution[0] / resolution[1],
  });
}

/**
 * Opens a plan from its file: its parameters go into the form, and the model is coloured as its
 * cameras see it.
 */
export async function openPlan(file: File): Promise<void> {
  const fail = (why: () => string) => set({ problem: () => t.problems.openPlan(file.name, why()) });
  let saved: Saved | null;
  let text: CameraText;
  try {
    [text] = await readTexts([file]);
    saved = savedPlan(jsonOf(text.text));
  } catch (error) {
    return fail(said(error));
  }
  if (!saved) return fail(() => t.problems.notAPlan);
  const { document, params, request, unknown } = saved;
  const { model, cameras } = document;
  if (cameras.length === 0) return fail(() => t.problems.emptyPlan);
  const open = get().model?.info;
  if (!open || !sameModel(model, open)) return fail(() => t.problems.otherPlan(model.file));
  const given = (of: typeof cameras): Given => ({
    name: file.name,
    files: [{ name: file.name, text: JSON.stringify({ cameras: of }) }],
    count: of.length,
    place: null,
  });
  const whole = given(cameras);
  try {
    camerasOf(whole.files, params, open.center);
  } catch (error) {
    return fail(said(error));
  }
  get().busy?.cancel();
  if (model.flipped_normals === !open.flipped_normals) await flipNormals();
  setParams(params);
  // The cameras that were there before the plan are kept by the next one too.
  const kept = cameras.filter(({ source }) => source === 'given');
  const evaluation = request.command === 'evaluate';
  set({ given: !evaluation && kept.length > 0 ? { ...given(kept), kept: true } : null });
  await run(whole, true, { document, request });
  const { planned } = get();
  if (planned?.given !== whole) return;
  const notes: (() => string)[] = [];
  if (planned.outcome.document !== document && isEvaluation(planned) && !evaluation)
    notes.push(() => t.problems.reevaluated);
  if (unknown.length > 0) notes.push(() => t.problems.notOnPage(unknown));
  if (notes.length > 0)
    set({ problem: () => t.problems.about(file.name, t.clauses(notes.map((note) => note()))) });
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Said(() => t.cameras.notJson);
  }
}

const EVALUATE = { command: 'evaluate', goal: { kind: 'evaluate', compare: true } } as const;

/** @param saved the plan that the cameras given are of */
async function run(
  given: Given | null,
  evaluating: boolean,
  saved?: Pick<Saved, 'document' | 'request'>,
): Promise<void> {
  const { model, params } = get();
  if (!model || !canPlan()) return;
  const { worker, info } = model;
  const since = performance.now();
  // Given up for the import of another model, the page is already busy with that; and once the
  // draft is there it is free for something else.
  const waiting = () => get().busy === busy;
  let planned: Planned | null = null;
  const shown = () => planned !== null && get().planned === planned;
  const { rest, cancel } = worker.plan(
    {
      request: {
        ...(saved?.request ?? toRequest(params, info.radius)),
        ...(evaluating ? EVALUATE : {}),
      },
      given: given ? camerasOf(given.files, params, info.center).cameras : [],
      drawn: model.drawn,
      saved: saved?.document,
    },
    (step, done, total) => {
      if (waiting()) set({ step: { step, done, total } });
    },
    {
      draft: (outcome) => {
        if (!waiting()) return;
        const seconds = saved ? null : (performance.now() - since) / 1000;
        planned = { outcome, params, given, seconds };
        const { display, cover } = outcome;
        const anew = display ? { display, drawn: params.transparent, light: null } : {};
        set({
          planned,
          rest: NOTHING_YET,
          model: { ...(get().model as Model), cover, ...anew },
          selected: null,
          tab: 'model',
          located: null,
          busy: null,
          step: null,
        });
      },
      uniform: (uniform) => {
        if (shown()) set({ rest: { ...get().rest, uniform } });
      },
    },
  );
  const busy: Busy = {
    kind: 'plan',
    title: () => titleOf(evaluating, saved !== undefined),
    since,
    cancel,
  };
  set({ busy, step: { step: 'prepare' }, problem: null });
  try {
    const done = await rest;
    if (waiting()) set({ busy: null, step: null });
    else if (done && shown()) set({ rest: { ...get().rest, ...done } });
  } catch (error) {
    const why = said(error);
    const failed = () => t.problems[evaluating ? 'evaluate' : 'plan'](why());
    if (waiting()) set({ busy: null, step: null, problem: failed });
    else if (shown()) set({ problem: () => t.problems.causes(why()) });
  }
}

function titleOf(evaluating: boolean, opening: boolean): string {
  if (opening) return t.status.openingPlan;
  return evaluating ? t.status.evaluating : t.status.planning;
}

function said(error: unknown): () => string {
  return error instanceof Said ? error.say : () => t.problems.bug(String(error));
}

/** Takes what was typed or chosen into the form. */
export function type(change: Partial<Typed>): void {
  const next = { ...get().typed, ...change };
  const { params, errors } = readTyped(next, get().params);
  const same = JSON.stringify(params) === JSON.stringify(get().params);
  set({ typed: next, errors, ...(same ? {} : { params }) });
}

export function setParams(change: Partial<Params>): void {
  const params = { ...get().params, ...change };
  set({ params, typed: typed(params), errors: {} });
}

export function remedy(cause: Cause, what: Remedy): void {
  if (what.kind === 'locate') return locate(cause);
  const { busy, planned } = get();
  if (busy || !planned) return;
  const { given } = planned;
  setParams(what.change);
  if (given && what.kind === 'change' && isEvaluation(planned)) {
    evaluate(given);
    return;
  }
  set({ given });
  startPlan();
}

export function isEvaluation({ outcome }: Planned): boolean {
  return outcome.document.settings.command === 'evaluate';
}

/** Marks the places of a cause on the model, or takes the marks away. */
export function locate(cause: Cause | null): void {
  set({ located: cause, ...(cause ? { tab: 'model' as const } : {}) });
}

export function select(camera: number | null): void {
  const count = get().planned?.outcome.document.cameras.length ?? 0;
  const selected = camera !== null && camera >= 0 && camera < count ? camera : null;
  set({ selected, ...(selected === null ? { tab: 'model' as const } : {}) });
}

/** The next camera, or with -1 the one before; from none, the first or the last. */
export function step(by: 1 | -1): void {
  const count = get().planned?.outcome.document.cameras.length ?? 0;
  if (count === 0) return;
  const { selected } = get();
  if (selected === null) select(by > 0 ? 0 : count - 1);
  else select(Math.min(count - 1, Math.max(0, selected + by)));
}

/** A file of cameras as it is listed. */
export function nameOf({ name, kept }: Given): string {
  return kept ? t.tree.keptOf(name) : name;
}

/** The same run on the command line. */
export function commandLine(): string | null {
  const { model, params, given } = get();
  if (!model) return null;
  const quoted = (file: string) => (/\s/.test(file) ? `"${file}"` : file);
  return [
    'node src/cli/main.ts plan',
    quoted(model.info.file),
    ...toArguments(params, model.info.radius),
    ...(model.info.flipped_normals ? ['--flip-normals'] : []),
    ...(given ? ['--cameras', quoted(nameOf(given))] : []),
  ].join(' ');
}

/** Says in the status bar that something was done, for a few seconds. */
export function tell(done: () => string): void {
  set({ done });
  setTimeout(() => {
    if (get().done === done) set({ done: null });
  }, 4000);
}

/** What the user does next, for the status bar. */
export function nextStep(): { text: string; bad?: boolean } {
  const state = get();
  const { model, planned, rest, busy, step: at, errors, done } = state;
  const words = t.status;
  if (done) return { text: done() };
  if (busy) {
    const share = at?.total ? ` ${Math.floor((100 * (at.done ?? 0)) / at.total)}%` : '';
    const title = busy.title();
    return { text: at ? words.during(title, `${t.steps[at.step]}${share}`) : title };
  }
  if (!model) return { text: words.nextImport };
  if (Object.keys(errors).length > 0) return { text: words.wrong, bad: true };
  if (!planned) return { text: words.nextPlan };
  const evaluation = isEvaluation(planned);
  if (outdated(state)) return { text: evaluation ? words.changedEvaluated : words.changed };
  if (planned.outcome.document.result.views === 0) return { text: words.nowhere, bad: true };
  if (model.sample) return { text: words.sampleDone };
  if (!rest.causes) return { text: words.accounting };
  if (evaluation) return { text: words.evaluated };
  return { text: words.nextExport(planned.outcome.views.length) };
}
