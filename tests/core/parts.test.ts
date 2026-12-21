/** The parts on their own: the tree, the samples, the choosing, the small numbers. */
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it } from 'vitest';
import {
  both,
  fullBits,
  getBit,
  makeBits,
  noneOf,
  popcount,
  setBit,
  unionOf,
} from '../../src/core/bits.ts';
import { buildBvh, firstHit, occluder } from '../../src/core/bvh.ts';
import { anglesOf, cameraBasis, directionOf, fitDistance } from '../../src/core/camera.ts';
import { mergeMeshes, triangleGeometry } from '../../src/core/mesh.ts';
import { makeRng } from '../../src/core/rng.ts';
import { sampleSurface } from '../../src/core/sampling.ts';
import { coverageBound, extraViews, lazyGreedy } from '../../src/core/select.ts';
import { cameraSpace, candidateCameras } from '../../src/core/space.ts';
import { wilsonInterval } from '../../src/core/stats.ts';
import type { VisMatrix } from '../../src/core/visibility.ts';
import { camera, setup, share } from '../helpers/measure.ts';
import { constraints } from '../helpers/plan.ts';
import { box, holeCylinder, icosphere, nestedBoxes } from '../helpers/shapes.ts';

describe('the tree of triangles', () => {
  const mesh = mergeMeshes([holeCylinder({ R: 1, H: 2, r: 0.4, h: 1.2 }, 48, 6), nestedBoxes(3)]);
  const bvh = buildBvh(mesh.positions, mesh.indices);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setIndex(new BufferAttribute(mesh.indices, 1));
  const reference = new MeshBVH(geometry);

  it('finds the hits three-mesh-bvh finds, on 20000 rays', () => {
    const rng = makeRng(5);
    const point = () => [rng() * 6 - 3, rng() * 6 - 3, rng() * 6 - 3];
    let hits = 0;
    for (let i = 0; i < 20_000; i++) {
      const o = point();
      const to = point().map((v) => v / 3);
      const d = new Vector3(to[0] - o[0], to[1] - o[1], to[2] - o[2]).normalize();
      const ours = firstHit(bvh, o, [d.x, d.y, d.z]);
      const theirs = reference.raycastFirst(new Ray(new Vector3(...o), d), DoubleSide);
      expect(ours === null).toBe(!theirs);
      if (!ours || !theirs) continue;
      hits++;
      expect(Math.abs(ours.t - theirs.distance)).toBeLessThan(1e-4);
      // Anything in the way short of the hit is found, nothing short of it is not.
      expect(occluder(bvh, o[0], o[1], o[2], d.x, d.y, d.z, ours.t + 1e-4)).toBeGreaterThanOrEqual(
        0,
      );
      expect(occluder(bvh, o[0], o[1], o[2], d.x, d.y, d.z, ours.t - 1e-4)).toBe(-1);
    }
    expect(hits).toBeGreaterThan(5000);
  });

  it('leaves out triangles that are not surface, and stands being empty', () => {
    const none = buildBvh(
      new Float32Array([0, 0, 0, 1, 1, 1, 2, 2, 2]),
      new Uint32Array([0, 1, 2]),
    );
    expect(firstHit(none, [0, 0, -1], [0, 0, 1])).toBeNull();
    expect(occluder(none, 0, 0, -1, 0, 0, 1, 10)).toBe(-1);
  });

  it('stands a hundred thousand triangles in one place', () => {
    const count = 100_000;
    const positions = new Float32Array(9 * count);
    for (let t = 0; t < count; t++) positions.set([0, 0, 0, 1, 0, 0, 0, 1, 0], 9 * t);
    const indices = Uint32Array.from({ length: 3 * count }, (_, i) => i);
    const stacked = buildBvh(positions, indices);
    expect(firstHit(stacked, [0.2, 0.2, 1], [0, 0, -1])?.t).toBeCloseTo(1);
    expect(firstHit(stacked, [2, 2, 1], [0, 0, -1])).toBeNull();
  });
});

describe('samples', () => {
  const mesh = mergeMeshes([box(1, [0, 0, 0], 1, 'small'), box(3, [5, 0, 0], 2, 'large')]);
  const geometry = triangleGeometry(mesh);

  it('lie on their triangles, in numbers that follow area', () => {
    const samples = sampleSurface(mesh, geometry, 10_000, { seed: 3 });
    expect(samples.n).toBe(10_000);
    expect(samples.areaPerSample * samples.n).toBeCloseTo(6 + 54);
    let small = 0;
    for (let i = 0; i < samples.n; i++) {
      if (mesh.partOfTri[samples.tri[i]] === 0) small++;
      // On a face of one of the two cubes.
      const p = [samples.pos[3 * i], samples.pos[3 * i + 1], samples.pos[3 * i + 2]];
      const local = mesh.partOfTri[samples.tri[i]] === 0 ? p : [p[0] - 5, p[1], p[2]];
      const half = mesh.partOfTri[samples.tri[i]] === 0 ? 0.5 : 1.5;
      expect(Math.max(...local.map(Math.abs))).toBeCloseTo(half, 5);
    }
    // Stratified: the count is off by no more than a sample or two.
    expect(Math.abs(small - 1000)).toBeLessThanOrEqual(2);
  });

  it('are the same for the same seed and others for another', () => {
    const a = sampleSurface(mesh, geometry, 500, { seed: 3 });
    expect(sampleSurface(mesh, geometry, 500, { seed: 3 }).pos).toEqual(a.pos);
    expect(sampleSurface(mesh, geometry, 500, { seed: 4 }).pos).not.toEqual(a.pos);
  });

  it('of both sides are the same points with normals turned', () => {
    const both = sampleSurface(mesh, geometry, 1000, { seed: 3, bothSides: true });
    expect(both.n).toBe(1000);
    expect(both.totalArea).toBeCloseTo(120);
    expect([...both.pos.subarray(0, 1500)]).toEqual([...both.pos.subarray(1500)]);
    expect([...both.nrm.subarray(0, 1500)]).toEqual([...both.nrm.subarray(1500)].map((v) => -v));
  });

  it('cannot be taken where there is no area', () => {
    const flat = triangleGeometry(mergeMeshes([]));
    expect(() => sampleSurface(mergeMeshes([]), flat, 10, { seed: 1 })).toThrow(RangeError);
    expect(() => sampleSurface(mesh, geometry, 0, { seed: 1 })).toThrow(RangeError);
  });
});

/** A matrix of `nCams` cameras that each see a random share of `nSamples`. */
function randomMatrix(nCams: number, nSamples: number, seed: number): VisMatrix {
  const rng = makeRng(seed);
  const words = Math.ceil(nSamples / 32);
  const bits = new Uint32Array(nCams * words);
  for (let c = 0; c < nCams; c++) {
    const density = 0.02 + 0.3 * rng();
    const row = bits.subarray(c * words, (c + 1) * words);
    for (let i = 0; i < nSamples; i++) if (rng() < density) setBit(row, i);
  }
  return { nCams, nSamples, words, bits };
}

/**
 * Greedy as it is written down: every camera recounted every time, on a count of views per
 * sample, each counted up to `k`.
 */
function plainGreedy(vis: VisMatrix, limit: number, locked: number[] = [], k = 1) {
  const views = new Uint32Array(vis.nSamples);
  const row = (c: number) => vis.bits.subarray(c * vis.words, (c + 1) * vis.words);
  const sees = (c: number, i: number) => (row(c)[i >> 5] >>> (i & 31)) & 1;
  const gainOf = (c: number) => {
    let gain = 0;
    for (let i = 0; i < vis.nSamples; i++) if (sees(c, i) && views[i] < k) gain++;
    return gain;
  };
  const order: number[] = [];
  const gains: number[] = [];
  const take = (c: number) => {
    gains.push(gainOf(c));
    for (let i = 0; i < vis.nSamples; i++) views[i] += sees(c, i);
    order.push(c);
  };
  locked.forEach(take);
  while (order.length < limit) {
    let best = -1;
    let bestGain = 0;
    for (let c = 0; c < vis.nCams; c++) {
      if (order.includes(c)) continue;
      const gain = gainOf(c);
      if (gain > bestGain) {
        best = c;
        bestGain = gain;
      }
    }
    if (best < 0) break;
    take(best);
  }
  return { order, gains };
}

describe('choosing', () => {
  it.each([1, 2, 3, 4, 5])('lazy greedy is plain greedy (matrix %s)', (seed) => {
    const vis = randomMatrix(60, 700, seed);
    expect(lazyGreedy(vis, { limit: 12 })).toEqual(plainGreedy(vis, 12));
    expect(lazyGreedy(vis, { limit: 60 })).toEqual(plainGreedy(vis, 60));
    expect(lazyGreedy(vis, { limit: 9, locked: [7, 3] })).toEqual(plainGreedy(vis, 9, [7, 3]));
  });

  it.each([2, 3])('counting each sample up to %s views, lazy greedy is plain greedy', (k) => {
    for (const seed of [1, 2, 3]) {
      const vis = randomMatrix(40, 500, seed);
      expect(lazyGreedy(vis, { limit: 15, views: k })).toEqual(plainGreedy(vis, 15, [], k));
      expect(lazyGreedy(vis, { limit: 40, views: k, locked: [5] })).toEqual(
        plainGreedy(vis, 40, [5], k),
      );
    }
  });

  it('a camera that only sees again what is seen enough adds nothing', () => {
    // Two cameras see all three samples, a third the first only.
    const vis: VisMatrix = {
      nCams: 3,
      nSamples: 3,
      words: 1,
      bits: new Uint32Array([0b111, 0b111, 0b001]),
    };
    expect(lazyGreedy(vis, { limit: 3 })).toEqual({ order: [0], gains: [3] });
    expect(lazyGreedy(vis, { limit: 3, views: 2 })).toEqual({ order: [0, 1], gains: [3, 3] });
    expect(lazyGreedy(vis, { limit: 3, views: 3 })).toEqual({
      order: [0, 1, 2],
      gains: [3, 3, 1],
    });
  });

  it('a longer run begins with the shorter one', () => {
    const vis = randomMatrix(80, 900, 9);
    const long = lazyGreedy(vis, { limit: 20 });
    expect(lazyGreedy(vis, { limit: 6 }).order).toEqual(long.order.slice(0, 6));
  });

  it('leaves excluded cameras alone and stops when nothing is added', () => {
    const vis = randomMatrix(10, 64, 2);
    const all = lazyGreedy(vis, { limit: 10 });
    expect(lazyGreedy(vis, { limit: 10, excluded: [all.order[0]] }).order).not.toContain(
      all.order[0],
    );
    const empty: VisMatrix = { nCams: 4, nSamples: 64, words: 2, bits: new Uint32Array(8) };
    expect(lazyGreedy(empty, { limit: 3 })).toEqual({ order: [], gains: [] });
    expect(lazyGreedy(empty, { limit: 3, locked: [2] })).toEqual({ order: [2], gains: [0] });
  });

  it('no set of as many cameras covers more than the bound', () => {
    const vis = randomMatrix(12, 300, 4);
    const coveredBy = (set: number[]) =>
      popcount(
        unionOf(300, ...set.map((c) => vis.bits.subarray(c * vis.words, (c + 1) * vis.words))),
      );
    const greedy = lazyGreedy(vis, { limit: 3 });
    const bound = coverageBound(vis, greedy.order, 3);
    let best = 0;
    for (let a = 0; a < 12; a++)
      for (let b = a + 1; b < 12; b++)
        for (let c = b + 1; c < 12; c++) best = Math.max(best, coveredBy([a, b, c]));
    expect(best).toBeLessThanOrEqual(bound);
    expect(coveredBy(greedy.order)).toBeLessThanOrEqual(best);
    // Greedy is never under 1 - 1/e of the best.
    expect(coveredBy(greedy.order)).toBeGreaterThanOrEqual((1 - 1 / Math.E) * best);
  });

  it('extra views are other cameras, those that see most again from elsewhere first', () => {
    const vis = randomMatrix(10, 200, 6);
    const used = lazyGreedy(vis, { limit: 10 }).order;
    const round = (c: number): [number, number, number] => [Math.cos(c), Math.sin(c), 0];
    const more = extraViews(vis, used.slice(0, 3), 5, round);
    expect(more).toHaveLength(5);
    expect(new Set([...used.slice(0, 3), ...more]).size).toBe(8);
    expect(extraViews(vis, used.slice(0, 3), 20, round)).toHaveLength(7);
    // By the definition, for the first of them: a second look at the most, times how far off.
    const row = (c: number) => vis.bits.subarray(c * vis.words, (c + 1) * vis.words);
    const twice = [0, 1, 2].flatMap((a) =>
      [0, 1, 2].filter((b) => b > a).map((b) => both(row(used[a]), row(used[b]))),
    );
    const worth = Array.from({ length: 10 }, (_, c) => {
      if (used.slice(0, 3).includes(c)) return 0;
      const again = popcount(both(row(c), noneOf(200, ...twice)));
      return again * Math.min(...used.slice(0, 3).map((u) => 1 - Math.cos(c - u)));
    });
    expect(more[0]).toBe(worth.indexOf(Math.max(...worth)));
  });
});

describe('small numbers', () => {
  it('bits', () => {
    const bits = makeBits(70);
    setBit(bits, 0);
    setBit(bits, 69);
    expect([getBit(bits, 0), getBit(bits, 1), getBit(bits, 69)]).toEqual([true, false, true]);
    expect(popcount(bits)).toBe(2);
    expect(popcount(fullBits(70))).toBe(70);
    expect(popcount(noneOf(70, bits))).toBe(68);
    expect(popcount(unionOf(70, bits, noneOf(70, bits)))).toBe(70);
  });

  it('the Wilson interval', () => {
    const [low, high] = wilsonInterval(50, 100);
    expect(low).toBeCloseTo(0.4038, 3);
    expect(high).toBeCloseTo(0.5962, 3);
    expect(wilsonInterval(0, 100)[0]).toBe(0);
    expect(wilsonInterval(0, 100)[1]).toBeCloseTo(0.037, 3);
    expect(wilsonInterval(100, 100)[1]).toBe(1);
    expect(wilsonInterval(0, 0)).toEqual([0, 1]);
  });

  it('azimuth and elevation, there and back, for either up axis', () => {
    for (const up of ['y', 'z'] as const) {
      for (const [azimuth, elevation] of [
        [0, 0],
        [90, 30],
        [-135, -60],
        [180, 10],
      ]) {
        const back = anglesOf(directionOf(azimuth, elevation, up), up);
        expect(back.azimuth).toBeCloseTo(azimuth);
        expect(back.elevation).toBeCloseTo(elevation);
      }
    }
    expect(directionOf(0, 0, 'y')).toEqual([0, 0, 1]);
    expect(anglesOf([0, 0, 0], 'y')).toEqual({ azimuth: 0, elevation: 0 });
  });

  it('a camera looking along its up vector still has a frame, whatever the length of up', () => {
    for (const up of [
      [0, 1, 0],
      [0, 0.5, 0],
      [0, 0, 1e-3],
      [3, 0, 0],
    ] as const) {
      for (const sign of [1, -1]) {
        const position = up.map((v) => v * sign * 10) as [number, number, number];
        const {
          forward,
          right,
          up: top,
        } = cameraBasis({
          position,
          target: [0, 0, 0],
          up: [...up],
          fovY: 40,
          aspect: 1,
        });
        expect([...forward, ...right, ...top].every(Number.isFinite)).toBe(true);
        expect(Math.hypot(...right)).toBeCloseTo(1);
        expect(right[0] * forward[0] + right[1] * forward[1] + right[2] * forward[2]).toBeCloseTo(
          0,
        );
      }
    }
    expect(directionOf(0, 90, 'z')[2]).toBeCloseTo(1);
  });
});

describe('where cameras may stand', () => {
  const s = setup(icosphere(4), 20_000);

  it('the distance that frames the model keeps all of it in the picture', () => {
    for (const aspect of [1, 16 / 9, 9 / 16]) {
      const lens = { fovY: 40, aspect, ortho: false };
      const distance = fitDistance(1, lens, 1);
      const whole = (1 - 1 / distance) / 2;
      expect(share(s, [camera([0, 0, distance], [0, 0, 0], 40, { aspect })])).toBeCloseTo(whole, 2);
      // A tenth nearer and the frame cuts the cap.
      const near = distance * 0.9;
      expect(share(s, [camera([0, 0, near], [0, 0, 0], 40, { aspect })])).toBeLessThan(
        (1 - 1 / near) / 2 - 0.001,
      );
    }
  });

  it('candidates keep to the limits', () => {
    const space = cameraSpace(
      s.scene.bounds,
      constraints({ azimuth: [-30, 120], elevation: [10, 45], distance: [4, 9] }),
    );
    expect(space.distances).toHaveLength(3);
    expect(space.distances[0]).toBeCloseTo(4);
    expect(space.distances[2]).toBeCloseTo(9);
    const cameras = candidateCameras(space, 300);
    expect(cameras).toHaveLength(300);
    for (const c of cameras) {
      const { azimuth, elevation } = anglesOf(c.position, 'y');
      expect(azimuth).toBeGreaterThanOrEqual(-30 - 1e-6);
      expect(azimuth).toBeLessThanOrEqual(120 + 1e-6);
      expect(elevation).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(elevation).toBeLessThanOrEqual(45 + 1e-6);
      expect(Math.hypot(...c.position)).toBeGreaterThanOrEqual(4 - 1e-6);
      expect(Math.hypot(...c.position)).toBeLessThanOrEqual(9 + 1e-6);
    }
  });
});
