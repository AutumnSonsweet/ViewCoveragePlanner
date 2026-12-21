/**
 * A second, targeted search for cameras: for places no candidate sees, lines of sight are tried
 * from the surface outwards, and the first allowed camera found on one becomes a candidate.
 * What it finds is what the report would otherwise call "not searched".
 */
import { type Bits, getBit, makeBits, setBit } from './bits.ts';
import type { Bvh } from './bvh.ts';
import type { Camera } from './camera.ts';
import { probeSamples } from './probe.ts';
import type { Samples } from './sampling.ts';
import type { CameraSpace } from './space.ts';
import type { Ball } from './standing.ts';
import type { SeenRule } from './visibility.ts';
import { reachAt, type VoxelGrid } from './voxel.ts';

/** Samples of a run tried before the run is given up. */
const TRIES = 4;

export interface Found {
  cameras: Camera[];
  /** For each camera, whether it is aimed at the surface (the free preset) or around the model. */
  aimed: boolean[];
}

/**
 * Up to `count` cameras for the samples in `wanted`. Those whose space in front is shut in are
 * passed over; the rest, in an order that keeps neighbours together, are cut into `count` runs,
 * and a few samples of each are probed until one is found within reach.
 */
export function searchAgain(
  bvh: Bvh,
  grid: VoxelGrid,
  space: CameraSpace,
  rule: SeenRule,
  samples: Samples,
  wanted: Bits,
  ball: Ball,
  tries: number,
  count: number,
): Found {
  const seeds: number[] = [];
  for (let i = 0; i < samples.n; i++) {
    if (!getBit(wanted, i)) continue;
    const p = samples.pos.subarray(3 * i, 3 * i + 3);
    const n = samples.nrm.subarray(3 * i, 3 * i + 3);
    let open = reachAt(grid, bvh, p, n, rule.offset, samples.tri[i]) === 'outside';
    if (!open && rule.sides === 'either') {
      const back = [-n[0], -n[1], -n[2]];
      open = reachAt(grid, bvh, p, back, rule.offset, samples.tri[i]) === 'outside';
    }
    if (open) seeds.push(i);
  }
  const found: Found = { cameras: [], aimed: [] };
  const seen = new Set<string>();
  const target = { ...ball, space };
  // One sample at a time; the bits are cleared after each.
  const mask = makeBits(samples.n);
  const probed = makeBits(samples.n);
  const runs = Math.min(count, seeds.length);
  for (let run = 0; run < runs; run++) {
    const from = Math.floor((run * seeds.length) / runs);
    const to = Math.floor(((run + 1) * seeds.length) / runs);
    let witness: { camera: Camera; aimed: boolean } | null = null;
    let last = -1;
    for (let k = 0; k < TRIES && !witness; k++) {
      const at = from + Math.floor(((k + 0.5) * (to - from)) / TRIES);
      if (at === last) continue;
      last = at;
      const i = seeds[at];
      const word = i >>> 5;
      setBit(mask, i);
      probeSamples(
        bvh,
        samples,
        target,
        rule,
        tries,
        mask,
        'reachable',
        word,
        word + 1,
        probed,
        (_, camera, aimed) => {
          witness ??= { camera, aimed };
        },
      );
      mask[word] = probed[word] = 0;
    }
    if (!witness) continue;
    const { camera, aimed } = witness as { camera: Camera; aimed: boolean };
    const key = [...camera.position, ...camera.target].join();
    if (seen.has(key)) continue;
    seen.add(key);
    found.cameras.push(camera);
    found.aimed.push(aimed);
  }
  return found;
}
