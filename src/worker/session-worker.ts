/** Holds one model for the page: opens it, and plans when asked. */

import type { DisplayMesh } from '../app/display.ts';
import { faultOf } from '../app/fault.ts';
import { findFile } from '../app/files.ts';
import type { PlanRequest } from '../app/request.ts';
import { type OnStep, Session } from '../app/session.ts';
import type { TransparentMode } from '../core/scene.ts';
import { decodersFor } from '../io/decoders.ts';
import { imageFiles } from '../io/gltf.ts';
import { browserRays, SHARED } from './browser-rays.ts';
import { dracoWasm } from './draco-wasm.ts';
import type { FromWorker, GivenFile, ToWorker } from './messages.ts';

const scope = self as unknown as {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

/** In workers only, so not among the types of the page. */
declare const FileReaderSync: new () => { readAsArrayBuffer(file: Blob): ArrayBuffer };

let session: Session | null = null;
/** The plans asked for and not answered, each with the way to give it up. */
const asked = new Map<number, AbortController>();
/** One plan at a time: one given up may still be on its way to its next pause. */
let last: Promise<void> = Promise.resolve();

const stepOf = (id?: number) =>
  throttled((step, done, total) => scope.postMessage({ type: 'step', id, step, done, total }));

scope.onmessage = ({ data }) => {
  if (data.type === 'open') open(data);
  else if (data.type === 'plan') {
    asked.set(data.id, new AbortController());
    if (ahead && ahead.question !== questionOf(data.job.request)) ahead.stop.abort();
    last = last.then(() => plan(data)).then(workAhead);
  } else if (data.type === 'cloud') {
    ahead?.stop.abort();
    last = last.then(() => cloud(data)).then(workAhead);
  } else if (data.type === 'warm') {
    likely = data.request;
    resting = false;
    last = last.then(workAhead);
  } else if (data.type === 'rest') {
    resting = true;
    ahead?.stop.abort();
  } else asked.get(data.id)?.abort();
};

/** What will likely be asked for, until it is worked out; and what is being worked out of it. */
let likely: PlanRequest | null = null;
let resting = false;
/** What is done with transparent triangles in what is drawn, and whether its light is known. */
let drawn: { mode: TransparentMode; lit: boolean } = { mode: 'opaque', lit: false };
let ahead: { question: string; stop: AbortController } | null = null;

/** What of a request the work ahead turns on: not how many cameras are wanted. */
function questionOf({ command: _, goal: __, ...rest }: PlanRequest): string {
  return JSON.stringify(rest);
}

/**
 * First what a plan takes: one that asks for the same waits for it, and is told how far it is,
 * and another ends it. Then the light, which any plan ends. Done again after each plan.
 */
async function workAhead(): Promise<void> {
  const stop = new AbortController();
  // A plan that is waiting is not to be held up by guesses.
  const free = () => asked.size === 0 && !resting && !stop.signal.aborted;
  // What goes wrong is said when planning comes to it again.
  try {
    if (session && likely && free()) {
      ahead = { question: questionOf(likely), stop };
      const tell = throttled((step, done, total) => {
        for (const id of asked.keys()) scope.postMessage({ type: 'step', id, step, done, total });
      });
      await session.warmUp(likely, stop.signal, tell);
      likely = null;
      scope.postMessage({ type: 'warmed' });
    }
    if (session && !drawn.lit && free()) {
      ahead = { question: '', stop };
      await light(session, drawn.mode, stop.signal);
    }
  } catch {}
  ahead = null;
}

async function light(from: Session, mode: TransparentMode, signal: AbortSignal): Promise<void> {
  const open = await from.openness(mode, signal);
  const { light } = from.dress(mode, { open });
  if (!light) return;
  drawn.lit = true;
  scope.postMessage({ type: 'lit', mode, light }, [light.buffer]);
}

async function open({ files, model: index, flip, shades }: Open): Promise<void> {
  const model = files[index];
  const read = (given: GivenFile) =>
    new Uint8Array(new FileReaderSync().readAsArrayBuffer(given.file));
  const step = stepOf();
  try {
    step('read');
    const bytes = read(model);
    const decoders = await decodersFor(bytes, dracoWasm);
    const opened = new Session(
      bytes,
      model.path.replace(/^.*[/\\]/, ''),
      (uri) => {
        const file = findFile(files, model, uri);
        return file && read(file);
      },
      browserRays,
      SHARED,
      { onStep: step, decoders, flip },
    );
    session = opened;
    const { info, display } = opened;
    const { cover, light } = opened.dress('opaque', shades ?? {});
    drawn.lit = light !== null;
    const arrays = [cover, light].flatMap((array) => (array ? [array.buffer] : []));
    const named = info.format === 'glb' || info.format === 'gltf' ? imageFiles(bytes) : [];
    const missing = named.filter((uri) => !findFile(files, model, uri));
    scope.postMessage({ type: 'opened', info, display, cover, light, missing }, [
      ...buffersOf(display),
      ...arrays,
    ]);
  } catch (error) {
    const fault = faultOf(error);
    // What reading a file throws when it is gone or has changed.
    const unreadable = error instanceof DOMException;
    scope.postMessage({
      type: 'not-opened',
      fault: unreadable ? { kind: 'unreadable', detail: fault.detail } : fault,
    });
    return;
  }
  // While the page shows the model and its user looks at it.
  setTimeout(() => {
    try {
      if (asked.size === 0) session?.prepare();
    } catch {}
  });
}

type Open = Extract<ToWorker, { type: 'open' }>;

async function cloud({ id, request, cameras }: Extract<ToWorker, { type: 'cloud' }>) {
  try {
    if (!session) throw new Error('no model');
    const points = await session.cloud(request, cameras);
    scope.postMessage({ type: 'clouded', id, points }, [points.buffer]);
  } catch (error) {
    scope.postMessage({ type: 'failed', id, fault: faultOf(error) });
  }
}

async function plan({ id, job }: Extract<ToWorker, { type: 'plan' }>): Promise<void> {
  const { signal } = asked.get(id) as AbortController;
  try {
    signal.throwIfAborted();
    if (!session) throw new Error('no model');
    const { document, causes } = await session.plan(job, signal, stepOf(id), {
      draft: (draft) => {
        const { counted, cover, display } = draft;
        if (display) drawn = { mode: job.request.transparent, lit: false };
        const buffers = display ? buffersOf(display) : [];
        for (const array of [cover, ...Object.values(counted)]) buffers.push(array.buffer);
        scope.postMessage({ type: 'drafted', id, draft }, buffers);
      },
      uniform: (uniform) => scope.postMessage({ type: 'compared', id, uniform }),
    });
    const buffers = Object.values(causes).map((places) => places.positions.buffer);
    scope.postMessage({ type: 'planned', id, rest: { document, causes } }, buffers);
  } catch (error) {
    scope.postMessage(
      signal.aborted ? { type: 'cancelled', id } : { type: 'failed', id, fault: faultOf(error) },
    );
  } finally {
    asked.delete(id);
  }
}

function buffersOf(display: DisplayMesh): Transferable[] {
  return [display.positions.buffer, display.normals.buffer];
}

/** Passes on each new step, and within one at most a word every 50 ms. */
function throttled(send: OnStep): OnStep {
  let last = '';
  let at = 0;
  return (name, done, total) => {
    const now = performance.now();
    if (name === last && now - at < 50) return;
    last = name;
    at = now;
    send(name, done, total);
  };
}
