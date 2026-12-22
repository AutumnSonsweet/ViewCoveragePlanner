/** The model that comes with the page, and its plan (written by scripts/sample.ts). */
import type { Outcome, Places } from '../app/session.ts';
import type { GivenFile, Shades } from '../worker/messages.ts';

const FOLDER = 'sample';
export const MODEL = 'marble_bust.glb';

export interface Sample {
  files: GivenFile[];
  outcome: Outcome;
  shades: Shades;
}

/** The plan as stored: the arrays are in a file of their own, one after the other. */
export interface StoredPlan extends Omit<Outcome, 'counted' | 'cover' | 'display' | 'causes'> {
  triangles: number;
  causes: { [K in keyof Outcome['causes']]: Omit<Places, 'positions'> };
}

/** Pauses before a file that did not come is asked for again, in ms. */
const AGAIN_AFTER = [500, 2000];

async function load<T>(name: string, read: (response: Response) => Promise<T>): Promise<T> {
  for (let failed = 0; ; failed++) {
    try {
      const response = await fetch(`${FOLDER}/${name}`);
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return await read(response);
    } catch (error) {
      if (failed === AGAIN_AFTER.length) throw error;
      await new Promise((done) => setTimeout(done, AGAIN_AFTER[failed]));
    }
  }
}

export async function loadSample(): Promise<Sample> {
  const [model, plan, arrays] = await Promise.all([
    load(MODEL, (r) => r.blob()),
    load('plan.json', (r) => r.json() as Promise<StoredPlan>),
    load('plan.bin', (r) => r.arrayBuffer()),
  ]);
  return {
    files: [{ path: MODEL, size: model.size, file: new File([model], MODEL) }],
    ...unpack(plan, arrays),
  };
}

function unpack({ triangles, causes, ...rest }: StoredPlan, arrays: ArrayBuffer) {
  let at = 0;
  const places: Outcome['causes'] = {};
  for (const [cause, stored] of Object.entries(causes)) {
    const size = stored.count * 12;
    places[cause as keyof typeof places] = {
      ...stored,
      positions: new Float32Array(arrays.slice(at, at + size)),
    };
    at += size;
  }
  const [seen, tone, open] = [0, 1, 2].map(
    (i) => new Uint8Array(arrays, at + i * triangles, triangles),
  );
  const counted = { seen, tone };
  // What colours the model comes from the worker, made of these.
  const outcome = { ...rest, causes: places, counted, cover: new Uint8Array(0), display: null };
  return { outcome, shades: { counted, open } };
}
