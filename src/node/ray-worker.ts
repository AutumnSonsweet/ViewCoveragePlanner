/** A thread of the ray pool in Node: answers the jobs rays/pool.ts hands out, on the shared tree. */
import { parentPort, workerData } from 'node:worker_threads';
import { type Job, jobRunner } from '../rays/jobs.ts';

const answer = jobRunner(workerData);

parentPort?.on('message', (job: Job) => {
  const bits = answer(job);
  if (bits) parentPort?.postMessage(bits, [bits.buffer]);
});
