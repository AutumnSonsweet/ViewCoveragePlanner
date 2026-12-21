/** A thread of the ray pool in a browser: takes its tree, then answers jobs. */
import { jobRunner } from '../rays/jobs.ts';
import type { ToRayWorker } from './browser-rays.ts';

const scope = self as unknown as {
  postMessage(bits: Uint32Array, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<ToRayWorker>) => void) | null;
};

let answer: ReturnType<typeof jobRunner> | null = null;

scope.onmessage = ({ data }) => {
  if (data.kind === 'tree') answer = jobRunner(data.tree);
  else {
    const bits = answer?.(data);
    if (bits) scope.postMessage(bits, [bits.buffer]);
  }
};
