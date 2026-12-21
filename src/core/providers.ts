/** The two kinds of thing that can tell the planner what each camera sees. */
import { type Bits, makeBits } from './bits.ts';
import type { Bvh } from './bvh.ts';
import type { Camera } from './camera.ts';
import { type ProbeTarget, probeSamples, type Sought } from './probe.ts';
import type { Samples } from './sampling.ts';
import { type SeenRule, seenByAny, type VisMatrix, visMatrix } from './visibility.ts';

export type Progress = (done: number, total: number) => void;

/**
 * Whatever works out which samples each camera sees. The planner chooses cameras on what one of
 * these says, so a fast approximate one (depth maps on a GPU) may stand here.
 */
export interface VisibilityProvider {
  matrix(
    samples: Samples,
    cameras: Camera[],
    rule: SeenRule,
    progress?: Progress,
  ): Promise<VisMatrix>;
}

/**
 * Visibility by exact rays. Every number the planner reports comes from one of these, on samples
 * the cameras were not chosen with: an approximate provider reports more than is there.
 */
export interface RayVisibility extends VisibilityProvider {
  readonly exact: true;
  /** The samples of `mask` that at least one of the cameras sees. */
  seenByAny(samples: Samples, cameras: Camera[], rule: SeenRule, mask: Bits): Promise<Bits>;
  /** The samples of `mask` for which a probe finds what is sought; see probe.ts. */
  probe(
    samples: Samples,
    target: ProbeTarget,
    rule: SeenRule,
    tries: number,
    mask: Bits,
    sought: Sought,
  ): Promise<Bits>;
  close(): Promise<void>;
}

/** Ray visibility on the calling thread. */
export function localRays(bvh: Bvh): RayVisibility {
  return {
    exact: true,
    async matrix(samples, cameras, rule, progress) {
      const vis = visMatrix(bvh, samples, cameras, rule);
      progress?.(cameras.length, cameras.length);
      return vis;
    },
    async seenByAny(samples, cameras, rule, mask) {
      return seenByAny(bvh, samples, cameras, rule, mask);
    },
    async probe(samples, target, rule, tries, mask, sought) {
      const found = makeBits(samples.n);
      probeSamples(bvh, samples, target, rule, tries, mask, sought, 0, mask.length, found);
      return found;
    },
    async close() {},
  };
}
