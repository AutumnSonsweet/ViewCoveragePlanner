/**
 * Ray visibility on several threads: the work is cut into jobs and handed out as the threads
 * come free. Any number of threads gives the same bits. What a thread is, the caller says: a
 * worker thread in Node (node/ray-pool.ts), a Worker in a browser (worker/browser-rays.ts).
 */
import { type Bits, makeBits, orInto, wordsFor } from '../core/bits.ts';
import type { RayVisibility } from '../core/providers.ts';
import type { Samples } from '../core/sampling.ts';
import type { Job } from './jobs.ts';

/** Cameras to a job: small enough that the threads finish together and progress moves. */
const CAMERAS_PER_JOB = 8;
/** Words of samples to a probe job. */
const WORDS_PER_PROBE = 64;

export interface RayThread {
  post(job: Job): void;
  /**
   * Who gets the answers and the failure of the thread from now on; `null`: nobody. A thread
   * that has failed already says so at once.
   */
  listen(to: { answer: (bits: Uint32Array) => void; fail: (error: Error) => void } | null): void;
  close(): Promise<unknown>;
}

export interface RayPool extends RayVisibility {
  /** The same rays, given up when the signal says so: what is asked then throws its reason. */
  until(signal: AbortSignal): RayVisibility;
}

/**
 * @param share puts an array where every thread can read it without a copy, if there is such a
 *   place; without it each job carries a copy
 */
export function poolOf(
  threads: RayThread[],
  share: <T extends Float64Array | Float32Array | Uint32Array>(array: T) => T = (array) => array,
): RayPool {
  let current: Samples | null = null;

  /** Tells every thread which samples come next, unless it has them. */
  const use = (samples: Samples) => {
    if (samples === current) return;
    current = samples;
    const { pos, nrm, tri } = samples;
    const job: Job = {
      kind: 'samples',
      samples: { ...samples, pos: share(pos), nrm: share(nrm), tri: share(tri) },
    };
    for (const thread of threads) thread.post(job);
  };

  /** Runs the jobs over the threads; `done` gets each answer with the index of its job. */
  const run = (
    jobs: Job[],
    done: (bits: Uint32Array, job: number) => void,
    signal: AbortSignal | undefined,
  ) =>
    new Promise<void>((resolve, reject) => {
      let next = 0;
      let open = 0;
      let finished = false;
      const finish = (error?: unknown) => {
        finished = true;
        for (const thread of threads) thread.listen(null);
        if (error !== undefined) reject(error);
        else resolve();
      };
      // Given up: no more jobs, and the answers still to come are waited for, so that they are
      // not taken for those of the next run.
      const ended = () => {
        if (open === 0) finish(signal?.aborted ? signal.reason : undefined);
      };
      for (const thread of threads) {
        let job = -1;
        const give = () => {
          if (next >= jobs.length || signal?.aborted) return;
          job = next++;
          open++;
          thread.post(jobs[job]);
        };
        thread.listen({
          answer: (bits) => {
            if (!signal?.aborted) done(bits, job);
            open--;
            give();
            ended();
          },
          fail: finish,
        });
        if (finished) return;
        give();
      }
      ended();
    });

  const rays = (signal?: AbortSignal): RayVisibility => ({
    exact: true,
    async matrix(samples, cameras, rule, progress) {
      signal?.throwIfAborted();
      use(samples);
      const words = wordsFor(samples.n);
      const bits = new Uint32Array(cameras.length * words);
      const jobs: Job[] = [];
      for (let c = 0; c < cameras.length; c += CAMERAS_PER_JOB) {
        jobs.push({ kind: 'rows', cameras: cameras.slice(c, c + CAMERAS_PER_JOB), rule });
      }
      let finished = 0;
      await run(
        jobs,
        (rows, job) => {
          bits.set(rows, job * CAMERAS_PER_JOB * words);
          finished += rows.length / words;
          progress?.(finished, cameras.length);
        },
        signal,
      );
      return { nCams: cameras.length, nSamples: samples.n, words, bits };
    },
    async seenByAny(samples, cameras, rule, given) {
      signal?.throwIfAborted();
      use(samples);
      // In shared memory, so that a job carries a reference to the mask and not a copy of it.
      const mask = share(given);
      const seen = makeBits(samples.n);
      const jobs: Job[] = [];
      // Interleaved, so that each thread's cameras are spread over the whole space and what one
      // camera of a job sees is seldom asked of the next.
      const perJob = Math.max(1, Math.ceil(cameras.length / (threads.length * 4)));
      const count = Math.ceil(cameras.length / perJob);
      for (let j = 0; j < count; j++) {
        jobs.push({ kind: 'any', cameras: cameras.filter((_, c) => c % count === j), rule, mask });
      }
      await run(jobs, (bits: Bits) => orInto(seen, bits), signal);
      return seen;
    },
    async probe(samples, target, rule, tries, given, sought) {
      signal?.throwIfAborted();
      use(samples);
      const mask = share(given);
      const found = makeBits(samples.n);
      const jobs: Extract<Job, { kind: 'probe' }>[] = [];
      for (let w = 0; w < mask.length; w += WORDS_PER_PROBE) {
        const toWord = Math.min(mask.length, w + WORDS_PER_PROBE);
        if (mask.subarray(w, toWord).some((word) => word !== 0)) {
          jobs.push({ kind: 'probe', target, rule, tries, mask, sought, fromWord: w, toWord });
        }
      }
      await run(jobs, (bits, job) => found.set(bits, jobs[job].fromWord), signal);
      return found;
    },
    async close() {
      await Promise.all(threads.map((thread) => thread.close()));
    },
  });
  return { ...rays(), until: rays };
}
