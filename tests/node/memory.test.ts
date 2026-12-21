/** Rays that remember give what the rays give, and do not ask twice. */
import { describe, expect, it } from 'vitest';
import { fullBits, makeBits } from '../../src/core/bits.ts';
import { localRays, type RayVisibility } from '../../src/core/providers.ts';
import { sampleSurface } from '../../src/core/sampling.ts';
import { prepareScene } from '../../src/core/scene.ts';
import { cameraSpace, candidateCameras } from '../../src/core/space.ts';
import { rayOffset, type SeenRule } from '../../src/core/visibility.ts';
import { remembering } from '../../src/rays/memory.ts';
import { constraints } from '../helpers/plan.ts';
import { nestedBoxes } from '../helpers/shapes.ts';

describe('rays that remember', () => {
  const scene = prepareScene(nestedBoxes(2));
  const samples = sampleSurface(scene.mesh, scene.geometry, 1000, { seed: 3 });
  const space = cameraSpace(scene.bounds, constraints());
  const cameras = candidateCameras(space, 20);
  const rule: SeenRule = {
    sides: 'front',
    maxIncidence: 80,
    minDensity: 0,
    imageHeight: 1024,
    offset: rayOffset(scene.bounds.diagonal),
  };
  const target = { center: scene.bounds.center, radius: scene.bounds.radius * 1.001, space };
  const all = fullBits(samples.n);
  const half = all.map((word, w) => (w % 2 ? word : 0));
  const local = localRays(scene.bvh);

  /** The local rays, and how many samples each question to them was about. */
  function counted() {
    const asked: number[] = [];
    const count = (mask: Uint32Array) => asked.push(mask.filter((word) => word !== 0).length);
    const rays: RayVisibility = {
      ...local,
      matrix: (...args) => {
        count(all);
        return local.matrix(...args);
      },
      seenByAny: (...args) => {
        count(args[3]);
        return local.seenByAny(...args);
      },
      probe: (...args) => {
        count(args[4]);
        return local.probe(...args);
      },
    };
    return { asked, rays: remembering({ ...rays, until: () => rays }) };
  }

  it('asks only about samples it was not asked about', async () => {
    const { asked, rays } = counted();
    const any = (mask: Uint32Array) => rays.seenByAny(samples, cameras, rule, mask);
    const some = await any(half);
    expect(await any(all)).toEqual(await local.seenByAny(samples, cameras, rule, all));
    expect(await any(half)).toEqual(some);
    expect(await any(makeBits(samples.n))).toEqual(makeBits(samples.n));
    expect(asked).toEqual([half.length / 2, half.length / 2]);
  });

  it('tells questions apart', async () => {
    const { asked, rays } = counted();
    const first = await rays.matrix(samples, cameras, rule);
    expect(await rays.matrix(samples, cameras, rule)).toBe(first);
    const steep = { ...rule, maxIncidence: 40 };
    expect(await rays.matrix(samples, cameras, steep)).toEqual(
      await local.matrix(samples, cameras, steep),
    );
    const other = sampleSurface(scene.mesh, scene.geometry, 1000, { seed: 4 });
    expect(await rays.matrix(other, cameras, rule)).toEqual(
      await local.matrix(other, cameras, rule),
    );
    for (const sought of ['outside', 'reachable', 'outside'] as const)
      expect(await rays.probe(samples, target, rule, 16, all, sought)).toEqual(
        await local.probe(samples, target, rule, 16, all, sought),
      );
    expect(asked).toHaveLength(5);
  });
});
