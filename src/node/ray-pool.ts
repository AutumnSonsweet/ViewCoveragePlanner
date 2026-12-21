/**
 * Ray visibility on worker threads. The tree and the samples are in shared memory, so a thread
 * starts without a copy of the model.
 */
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Bvh } from '../core/bvh.ts';
import type { TreeData } from '../rays/jobs.ts';
import { poolOf, type RayPool, type RayThread } from '../rays/pool.ts';

/** The threads used when none are asked for: the machine is shared with whoever sits at it. */
export const DEFAULT_THREADS = Math.max(1, Math.min(4, availableParallelism() - 1));

/** `bvh` must have been built shared. */
export function rayPool(bvh: Bvh, threads = DEFAULT_THREADS): RayPool {
  if (!(bvh.nodes instanceof SharedArrayBuffer))
    throw new TypeError('the tree is not in shared memory');
  const tree: TreeData = { nodes: bvh.nodes, tri: bvh.tri, triId: bvh.triId };
  return poolOf(
    Array.from({ length: Math.max(1, Math.floor(threads)) }, () => thread(tree)),
    share,
  );
}

function thread(tree: TreeData): RayThread {
  const worker = new Worker(new URL('./ray-worker.ts', import.meta.url), { workerData: tree });
  let to: Parameters<RayThread['listen']>[0] = null;
  let failed: Error | null = null;
  const fail = (error: Error) => {
    failed ??= error;
    to?.fail(failed);
  };
  // An error is always listened for: one nobody hears would end the process.
  worker
    .on('message', (bits: Uint32Array) => to?.answer(bits))
    .on('error', fail)
    .on('exit', () => fail(new Error('a ray thread stopped')));
  return {
    post: (job) => worker.postMessage(job),
    listen: (next) => {
      to = next;
      if (failed) to?.fail(failed);
    },
    close: () => worker.terminate(),
  };
}

/** The array in shared memory: itself if it is there, a copy if not. */
function share<T extends Float64Array | Float32Array | Uint32Array>(array: T): T {
  if (array.buffer instanceof SharedArrayBuffer) return array;
  const Ctor = array.constructor as new (buffer: SharedArrayBuffer) => T;
  const copy = new Ctor(new SharedArrayBuffer(array.byteLength));
  copy.set(array);
  return copy;
}
