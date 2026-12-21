/** Rays on worker threads give the bits that rays on the calling thread give. */
import { afterAll, describe, expect, it } from 'vitest';
import { fullBits, noneOf } from '../../src/core/bits.ts';
import { localRays } from '../../src/core/providers.ts';
import { sampleSurface } from '../../src/core/sampling.ts';
import { prepareScene } from '../../src/core/scene.ts';
import { cameraSpace, candidateCameras } from '../../src/core/space.ts';
import { rayOffset, type SeenRule } from '../../src/core/visibility.ts';
import { rayPool } from '../../src/node/ray-pool.ts';
import { constraints } from '../helpers/plan.ts';
import { holeCylinder, nestedBoxes } from '../helpers/shapes.ts';

describe('the pool of ray threads', () => {
  const scene = prepareScene(holeCylinder({ R: 1, H: 2, r: 0.4, h: 1.2 }, 64, 8), { shared: true });
  const samples = sampleSurface(scene.mesh, scene.geometry, 5000, { seed: 3 });
  const space = cameraSpace(scene.bounds, constraints({ upAxis: 'z', elevation: [-10, 60] }));
  const cameras = candidateCameras(space, 37);
  const rule: SeenRule = {
    sides: 'front',
    maxIncidence: 75,
    minDensity: 0,
    imageHeight: 1024,
    offset: rayOffset(scene.bounds.diagonal),
  };
  const local = localRays(scene.bvh);
  const pools = [1, 3].map((threads) => rayPool(scene.bvh, threads));
  afterAll(() => Promise.all(pools.map((pool) => pool.close())));

  it.each([0, 1])('pool %#: rows, any camera, and the probe', async (which) => {
    const pool = pools[which];
    const progress: number[] = [];
    const rows = await pool.matrix(samples, cameras, rule, (done) => progress.push(done));
    expect(rows).toEqual(await local.matrix(samples, cameras, rule));
    expect(progress.at(-1)).toBe(cameras.length);

    const few = cameras.slice(0, 5);
    const seen = await local.seenByAny(samples, few, rule, fullBits(samples.n));
    expect(await pool.seenByAny(samples, few, rule, fullBits(samples.n))).toEqual(seen);

    const target = { center: scene.bounds.center, radius: scene.bounds.radius * 1.001, space };
    const rest = noneOf(samples.n, seen);
    const outside = await pool.probe(samples, target, rule, 32, rest, 'outside');
    const reachable = await pool.probe(samples, target, rule, 32, rest, 'reachable');
    expect(outside).toEqual(await local.probe(samples, target, rule, 32, rest, 'outside'));
    expect(reachable).toEqual(await local.probe(samples, target, rule, 32, rest, 'reachable'));
    // Nothing outside the mask, and nothing within reach that is not seen from outside.
    expect(outside.every((word, w) => (word & ~rest[w]) === 0)).toBe(true);
    expect(reachable.every((word, w) => (word & ~outside[w]) === 0)).toBe(true);
  });

  it('takes other samples after the first, and no cameras at all', async () => {
    const pool = pools[1];
    const other = sampleSurface(scene.mesh, scene.geometry, 3000, { seed: 4 });
    expect(await pool.matrix(other, cameras, rule)).toEqual(
      await local.matrix(other, cameras, rule),
    );
    expect((await pool.matrix(other, [], rule)).nCams).toBe(0);
    expect(await pool.seenByAny(other, [], rule, fullBits(other.n))).toEqual(
      noneOf(other.n, fullBits(other.n)),
    );
  });

  it('needs the tree in shared memory', () => {
    expect(() => rayPool(prepareScene(nestedBoxes(1)).bvh)).toThrow(TypeError);
  });
});
