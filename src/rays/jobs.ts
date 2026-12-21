/** What a ray thread is asked and how it answers; the same in Node and in a browser. */
import { type Bits, makeBits } from '../core/bits.ts';
import { type Bvh, wrapBvh } from '../core/bvh.ts';
import type { Camera } from '../core/camera.ts';
import { fastRays } from '../core/fast-rays.ts';
import { type ProbeTarget, probeSamples, type Sought } from '../core/probe.ts';
import type { Samples } from '../core/sampling.ts';
import { type SeenRule, seenByAny, visMatrix } from '../core/visibility.ts';

/** The parts of a tree a thread needs to have it. */
export type TreeData = Pick<Bvh, 'nodes' | 'tri' | 'triId'>;

export type Job =
  /** The samples the jobs after it are about. Not answered. */
  | { kind: 'samples'; samples: Samples }
  /** One row of bits for each camera. */
  | { kind: 'rows'; cameras: Camera[]; rule: SeenRule }
  /** The samples of `mask` any of the cameras sees. */
  | { kind: 'any'; cameras: Camera[]; rule: SeenRule; mask: Bits }
  /** The words [fromWord, toWord) of the samples of `mask` for which a probe finds what is sought. */
  | {
      kind: 'probe';
      target: ProbeTarget;
      rule: SeenRule;
      tries: number;
      mask: Bits;
      sought: Sought;
      fromWord: number;
      toWord: number;
    };

/** A thread's side: takes the jobs in turn and gives the bits to send back, if any. */
export function jobRunner(tree: TreeData): (job: Job) => Uint32Array<ArrayBuffer> | null {
  const bvh = wrapBvh(tree.nodes, tree.tri, tree.triId);
  bvh.fast = fastRays(bvh) ?? undefined;
  let samples: Samples | null = null;
  return (job) => {
    if (job.kind === 'samples') {
      samples = job.samples;
      return null;
    }
    if (!samples) throw new Error('job before samples');
    if (job.kind === 'rows')
      return visMatrix(bvh, samples, job.cameras, job.rule).bits as Uint32Array<ArrayBuffer>;
    if (job.kind === 'any')
      return seenByAny(bvh, samples, job.cameras, job.rule, job.mask) as Uint32Array<ArrayBuffer>;
    const { target, rule, tries, mask, sought, fromWord, toWord } = job;
    const found = makeBits(samples.n);
    probeSamples(bvh, samples, target, rule, tries, mask, sought, fromWord, toWord, found);
    return found.slice(fromWord, toWord) as Uint32Array<ArrayBuffer>;
  };
}
