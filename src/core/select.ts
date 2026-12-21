/** Choosing cameras from a visibility matrix so that together they see the most samples. */
import { makeBits, popcount, popcount32, setBit } from './bits.ts';
import { dot, scale } from './camera.ts';
import type { Vec3 } from './mesh.ts';
import { norm } from './trig.ts';
import type { VisMatrix } from './visibility.ts';

export interface GreedyOptions {
  /** Stop at this many cameras, the locked ones counted. */
  limit: number;
  /** Cameras that are in whatever happens; they come first, in this order. */
  locked?: number[];
  /** Cameras that may not be chosen. */
  excluded?: Iterable<number>;
  /**
   * How many cameras each sample is wanted in (1 when left out): a camera's gain is the samples
   * it sees that fewer than this many of those taken see.
   */
  views?: number;
}

export interface GreedyResult {
  /** The cameras in the order taken: locked ones, then the largest gain each time. */
  order: number[];
  /** The samples each added to those before it. */
  gains: number[];
}

/**
 * Greedy selection: the camera that adds the most each time, until `limit` or until none adds
 * anything. Evaluated lazily (Minoux): a gain can only shrink as others are taken, so one
 * computed earlier is an upper bound, and a camera is recounted only when it comes to the top.
 * The result is that of plain greedy; ties go to the lower index.
 *
 * With `views` = k, what is counted is each sample's views up to k (a sum of min(count, k),
 * which is submodular too, so the same laziness holds).
 *
 * A fixed number of views and a coverage to reach are the same run, cut at different lengths.
 */
export function lazyGreedy(vis: VisMatrix, options: GreedyOptions): GreedyResult {
  const { words: W, nCams, bits: B } = vis;
  // Samples seen at least once, twice, ... k times by those taken; the last is `covered`.
  const levels = Array.from({ length: Math.max(1, options.views ?? 1) }, () =>
    makeBits(vis.nSamples),
  );
  const covered = levels[levels.length - 1];
  const order: number[] = [];
  const gains: number[] = [];
  const unavailable = new Uint8Array(nCams);
  for (const c of options.excluded ?? []) unavailable[c] = 1;

  const gainOf = (c: number) => {
    let gain = 0;
    for (let w = 0, o = c * W; w < W; w++, o++) {
      const fresh = B[o] & ~covered[w];
      if (fresh) gain += popcount32(fresh);
    }
    return gain;
  };
  const take = (c: number, gain: number) => {
    for (let w = 0, o = c * W; w < W; w++, o++) {
      for (let j = levels.length - 1; j > 0; j--) levels[j][w] |= levels[j - 1][w] & B[o];
      levels[0][w] |= B[o];
    }
    unavailable[c] = 1;
    order.push(c);
    gains.push(gain);
  };
  for (const c of options.locked ?? []) take(c, gainOf(c));

  // A max-heap of cameras by the gain last counted for each, and when that was.
  const gain = new Float64Array(nCams);
  const countedAt = new Int32Array(nCams);
  const heap: number[] = [];
  for (let c = 0; c < nCams; c++) {
    if (unavailable[c]) continue;
    gain[c] = gainOf(c);
    countedAt[c] = order.length;
    heap.push(c);
  }
  const above = (a: number, b: number) => gain[a] > gain[b] || (gain[a] === gain[b] && a < b);
  const sink = (i: number) => {
    for (;;) {
      let top = i;
      const l = 2 * i + 1;
      if (l < heap.length && above(heap[l], heap[top])) top = l;
      if (l + 1 < heap.length && above(heap[l + 1], heap[top])) top = l + 1;
      if (top === i) return;
      [heap[i], heap[top]] = [heap[top], heap[i]];
      i = top;
    }
  };
  for (let i = (heap.length >> 1) - 1; i >= 0; i--) sink(i);

  while (order.length < options.limit && heap.length > 0) {
    const c = heap[0];
    if (countedAt[c] !== order.length) {
      gain[c] = gainOf(c);
      countedAt[c] = order.length;
    } else {
      if (gain[c] === 0) break;
      take(c, gain[c]);
      heap[0] = heap[heap.length - 1];
      heap.pop();
    }
    sink(0);
  }

  return { order, gains };
}

/**
 * No `free` cameras put in place of the last `free` of `chosen` could see more samples than this:
 * what all of `chosen` cover plus the `free` largest gains still on offer among the others. It
 * holds because a camera's gain only shrinks as more are chosen.
 */
export function coverageBound(vis: VisMatrix, chosen: number[], free: number): number {
  const { words: W, bits: B } = vis;
  const covered = makeBits(vis.nSamples);
  const used = new Uint8Array(vis.nCams);
  for (const c of chosen) {
    used[c] = 1;
    for (let w = 0, o = c * W; w < W; w++, o++) covered[w] |= B[o];
  }
  const gains: number[] = [];
  for (let c = 0; c < vis.nCams; c++) {
    if (used[c]) continue;
    let gain = 0;
    for (let w = 0, o = c * W; w < W; w++, o++) gain += popcount32(B[o] & ~covered[w]);
    gains.push(gain);
  }
  gains.sort((a, b) => b - a);
  let bound = popcount(covered);
  for (let i = 0; i < Math.min(free, gains.length); i++) bound += gains[i];
  return Math.min(bound, vis.nSamples);
}

/**
 * Views that add no new surface, for when exactly so many `more` are wanted and coverage has run
 * out: second looks at what has been seen once, then third ones, from where no view has been
 * taken yet. The next view is the one with the most samples to look at again, times how far its
 * direction is from that of the nearest view already there.
 * @param toward from the middle of the model to a camera
 */
export function extraViews(
  vis: VisMatrix,
  used: number[],
  more: number,
  toward: (camera: number) => Vec3,
): number[] {
  const { words: W, nCams, nSamples, bits: B } = vis;
  const directions = Array.from({ length: nCams }, (_, c) => unit(toward(c)));
  // How far from all views there: 1 less the cosine to the nearest. And how often each sample is
  // seen, with those that are seen often enough for now.
  const apart = new Float64Array(nCams).fill(2);
  const times = new Uint16Array(nSamples);
  const enough = makeBits(nSamples);
  let wanted = 1;
  const taken = new Uint8Array(nCams);
  const take = (c: number) => {
    taken[c] = 1;
    for (let w = 0; w < W; w++)
      for (let bits = B[c * W + w]; bits; bits &= bits - 1) {
        const i = 32 * w + 31 - Math.clz32(bits & -bits);
        if (++times[i] >= wanted) setBit(enough, i);
      }
    for (let other = 0; other < nCams; other++)
      apart[other] = Math.min(apart[other], 1 - dot(directions[c], directions[other]));
  };
  // What a camera is worth only falls as others are taken, so what it was worth when last counted
  // is the most it can be, and it is counted anew only when that puts it first.
  const worth = new Float64Array(nCams);
  const count = (c: number) => {
    let fresh = 0;
    for (let w = 0, o = c * W; w < W; w++, o++) fresh += popcount32(B[o] & ~enough[w]);
    worth[c] = fresh * apart[c];
  };
  const look = (again: number) => {
    wanted = again;
    enough.fill(0);
    for (let i = 0; i < nSamples; i++) if (times[i] >= wanted) setBit(enough, i);
    for (let c = 0; c < nCams; c++) count(c);
  };
  const first = () => {
    let best = -1;
    for (let c = 0; c < nCams; c++) if (!taken[c] && (best < 0 || worth[c] > worth[best])) best = c;
    return best;
  };
  for (const c of used) take(c);
  look(2);

  const out: number[] = [];
  while (out.length < more && used.length + out.length < nCams) {
    let best = first();
    for (let counted = -1; best !== counted; best = first()) {
      counted = best;
      count(best);
    }
    if (worth[best] > 0) {
      take(best);
      out.push(best);
    } else if (wanted <= used.length + out.length) look(wanted + 1);
    else break;
  }
  return out;
}

function unit(v: Vec3): Vec3 {
  const length = norm(...v);
  return length > 0 ? scale(v, 1 / length) : v;
}
