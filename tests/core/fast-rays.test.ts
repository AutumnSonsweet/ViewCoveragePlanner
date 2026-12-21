/** The WebAssembly ray queries answer as the TypeScript does, and are what their source compiles to. */
import { describe, expect, it } from 'vitest';
import { compileRays } from '../../scripts/wasm.ts';
import { makeBits } from '../../src/core/bits.ts';
import { type Bvh, buildBvh, occluder } from '../../src/core/bvh.ts';
import type { Camera } from '../../src/core/camera.ts';
import { fastRays } from '../../src/core/fast-rays.ts';
import { type Mesh, makeMesh, mergeMeshes } from '../../src/core/mesh.ts';
import { RAYS_WASM } from '../../src/core/rays-wasm.ts';
import { makeRng } from '../../src/core/rng.ts';
import { sampleSurface } from '../../src/core/sampling.ts';
import { prepareScene } from '../../src/core/scene.ts';
import { rayOffset, type SeenRule, visibleRow } from '../../src/core/visibility.ts';
import { box, holeCylinder, icosphere, nestedBoxes } from '../helpers/shapes.ts';

/** Triangles of every size and shape, many of them slivers or flat along an axis. */
function soup(triangles: number, scale = 1, at = 0): Mesh {
  const rng = makeRng(7);
  const positions = Array.from({ length: triangles }, (_, t) => {
    const size = 10 ** (-3 * rng());
    const center = [rng(), rng(), rng()];
    const flat = t % 5;
    return Array.from({ length: 9 }, (_, i) => {
      const axis = i % 3;
      return at + scale * (center[axis] + (axis === flat ? 0 : size * (rng() - 0.5)));
    });
  }).flat();
  return makeMesh(
    new Float32Array(positions),
    Uint32Array.from({ length: 3 * triangles }, (_, i) => i),
  );
}

const MODELS: Record<string, Mesh> = {
  sphere: icosphere(3),
  'boxes in contact': mergeMeshes([box(1), box(1, [1, 0, 0]), box(0.5, [0, 0.75, 0], 3)]),
  'nested boxes': nestedBoxes(2),
  'blind hole': holeCylinder({ R: 1, H: 2, r: 0.4, h: 1.2 }, 48, 6),
  soup: soup(3000),
  'soup in millimetres, far from the origin': soup(2000, 1000, 50_000),
  'tiny soup': soup(500, 1e-6),
  'one triangle': makeMesh(
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    new Uint32Array([0, 1, 2]),
  ),
};

function quick(bvh: Bvh): Bvh {
  const fast = fastRays(bvh);
  expect(fast).not.toBeNull();
  return { ...bvh, fast: fast ?? undefined };
}

describe.each(Object.entries(MODELS))('%s', (_, mesh) => {
  const scene = prepareScene(mesh);
  const { bounds, bvh } = scene;
  const fast = quick(bvh);

  it('says of any line whether it is blocked', () => {
    const rng = makeRng(3);
    const point = () =>
      bounds.center.map((c) => c + bounds.radius * 2.4 * (rng() - 0.5)) as [number, number, number];
    let blocked = 0;
    for (let i = 0; i < 20_000; i++) {
      // From a corner of the mesh now and then, and along an axis: where rounding decides.
      const v = 3 * Math.floor((rng() * mesh.positions.length) / 3);
      const from = i % 3 === 0 ? ([...mesh.positions.subarray(v, v + 3)] as never) : point();
      const [ox, oy, oz] = from as [number, number, number];
      const to = point();
      const d = [to[0] - ox, to[1] - oy, to[2] - oz];
      if (i % 4 === 0) d[i % 3] = 0;
      if (i % 8 === 0) d[(i + 1) % 3] = -0;
      const skip = i % 2 === 0 ? -1 : Math.floor((rng() * mesh.indices.length) / 3);
      const first = i % 5 === 0 ? Math.floor(rng() * bvh.triId.length) : -1;
      const args = [ox, oy, oz, d[0], d[1], d[2], 0.1 + 2 * rng(), skip, first] as const;
      const expected = occluder(bvh, ...args) >= 0;
      if (expected) blocked++;
      if (occluder(fast, ...args) >= 0 !== expected) expect.fail(`line ${i}: ${args.join(' ')}`);
    }
    expect(blocked).toBeGreaterThan(mesh.indices.length === 3 ? 0 : 1000);
  });

  it('gives each camera the same samples', () => {
    const samples = sampleSurface(mesh, scene.geometry, 3001, { seed: 5 });
    const rng = makeRng(11);
    const mask = makeBits(samples.n).map(() => (rng() * 2 ** 32) >>> 0);
    mask[mask.length - 1] &= (1 << (samples.n & 31)) - 1;
    const { center, radius } = bounds;
    const camera = (x: number, y: number, z: number, over: Partial<Camera> = {}): Camera => ({
      position: [center[0] + x * radius, center[1] + y * radius, center[2] + z * radius],
      target: [...center],
      up: [0, 1, 0],
      fovY: 40,
      aspect: 1.5,
      ...over,
    });
    const cameras = [
      camera(3, 0, 0),
      camera(0, -3, 0),
      camera(1.9, 1.7, -2.2),
      camera(0.2, 0.1, 0.3, { fovY: 120 }),
      camera(1.2, -0.8, 1, { near: 0.9 * radius, far: 1.8 * radius }),
      camera(0, 0, 3, { orthoHalfHeight: 0.8 * radius }),
      camera(-2, 1, 1, { orthoHalfHeight: 2 * radius }),
    ];
    const rule: SeenRule = {
      sides: 'front',
      maxIncidence: 90,
      minDensity: 0,
      imageHeight: 1000,
      offset: rayOffset(bounds.diagonal),
    };
    const rules: SeenRule[] = [
      rule,
      { ...rule, sides: 'either' },
      { ...rule, maxIncidence: 60, minDensity: 300 / radius },
    ];
    for (const each of rules)
      for (const view of cameras)
        for (const part of [undefined, mask]) {
          const [expected, given] = [makeBits(samples.n), makeBits(samples.n)];
          visibleRow(bvh, samples, view, each, expected, part);
          visibleRow(fast, samples, view, each, given, part);
          expect(given).toEqual(expected);
        }
  });
});

describe('fast rays', () => {
  it('are left out where float32 does not reach, or nothing can be hit', () => {
    const far = soup(10, 1e12);
    expect(fastRays(buildBvh(far.positions, far.indices))).toBeNull();
    expect(fastRays(buildBvh(new Float32Array(9), new Uint32Array([0, 1, 2])))).toBeNull();
  });

  it('are compiled from assembly/rays.ts as it is', async () => {
    expect(await compileRays()).toContain(RAYS_WASM);
  });
});
