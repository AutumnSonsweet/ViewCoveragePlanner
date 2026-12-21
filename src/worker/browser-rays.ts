/**
 * Ray visibility on the browser's workers. Where the page is cross-origin isolated they read one
 * tree in shared memory; where it is not, as on most static hosts, each gets a copy.
 */
import type { Bvh } from '../core/bvh.ts';
import type { Job, TreeData } from '../rays/jobs.ts';
import { poolOf, type RayPool, type RayThread } from '../rays/pool.ts';

export const SHARED = typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated === true;

/** As many as the command line takes: the machine is shared with whoever sits at it. */
const THREADS = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));

export function browserRays(bvh: Bvh): RayPool {
  const tree: TreeData = { nodes: bvh.nodes, tri: bvh.tri, triId: bvh.triId };
  return poolOf(
    Array.from({ length: THREADS }, () => thread(tree)),
    SHARED ? share : undefined,
  );
}

/** The first message to a ray worker is its tree, the others are jobs. */
export type ToRayWorker = { kind: 'tree'; tree: TreeData } | Job;

function thread(tree: TreeData): RayThread {
  const worker = new Worker(new URL('./ray-worker.ts', import.meta.url), { type: 'module' });
  let to: Parameters<RayThread['listen']>[0] = null;
  let failed: Error | null = null;
  worker.onmessage = ({ data }: MessageEvent<Uint32Array>) => to?.answer(data);
  worker.onerror = (event) => {
    event.preventDefault();
    failed ??= new Error(event.message);
    to?.fail(failed);
  };
  const post = (message: ToRayWorker) => worker.postMessage(message);
  post({ kind: 'tree', tree });
  return {
    post,
    listen: (next) => {
      to = next;
      if (failed) to?.fail(failed);
    },
    close: async () => worker.terminate(),
  };
}

function share<T extends Float64Array | Float32Array | Uint32Array>(array: T): T {
  if (array.buffer instanceof SharedArrayBuffer) return array;
  const Ctor = array.constructor as new (buffer: SharedArrayBuffer) => T;
  const copy = new Ctor(new SharedArrayBuffer(array.byteLength));
  copy.set(array);
  return copy;
}
