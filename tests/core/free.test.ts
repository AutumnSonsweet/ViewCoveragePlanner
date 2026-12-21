/** The free preset: cameras anywhere outside the model, or in it, aimed at points of its surface. */
import { describe, expect, it } from 'vitest';
import { aimedCameras } from '../../src/core/aimed.ts';
import { fullBits } from '../../src/core/bits.ts';
import { firstHit } from '../../src/core/bvh.ts';
import { normalize, sub } from '../../src/core/camera.ts';
import { makeMesh, mergeMeshes } from '../../src/core/mesh.ts';
import { MISS_REASONS, type PlanResult } from '../../src/core/plan.ts';
import { ballOf } from '../../src/core/reach.ts';
import { sampleSurface } from '../../src/core/sampling.ts';
import { prepareScene } from '../../src/core/scene.ts';
import { ConstraintError, cameraSpace } from '../../src/core/space.ts';
import { rayOffset } from '../../src/core/visibility.ts';
import { buildVoxelGrid, spaceAt } from '../../src/core/voxel.ts';
import { expectShare } from '../helpers/measure.ts';
import { constraints, run } from '../helpers/plan.ts';
import { box, icosphere, nestedBoxes, room } from '../helpers/shapes.ts';

const free = constraints({ free: true });
/** The rooms here are what cameras are let into. */
const inside = constraints({ free: true, cavities: true });

function expectAccountsForEverything(result: PlanResult) {
  const missed = MISS_REASONS.reduce((sum, reason) => sum + result.missed[reason], 0);
  expect(result.counts.covered + result.inner.covered + missed).toBe(result.counts.all);
  expect(result.counts.reachable).toBeLessThanOrEqual(result.counts.exterior);
  expect(result.counts.covered).toBeLessThanOrEqual(result.counts.reachable);
}

describe('cameras aimed at the surface', () => {
  it('see a room through its door that cameras around it cannot', async () => {
    const goal = { kind: 'views', views: 16, exact: false } as const;
    const around = await run(room(), { goal, checkSamples: 30_000 });
    const anywhere = await run(room(), { goal, checkSamples: 30_000, constraints: inside });
    expectAccountsForEverything(around);
    expectAccountsForEverything(anywhere);
    const { all } = anywhere.counts;
    // Cameras around it see the far walls through the door only; inside, everything.
    expect(around.counts.reachable / all).toBeLessThan(0.9);
    expect(around.inner.covered).toBe(0);
    const seen = anywhere.counts.covered + anywhere.inner.covered;
    expect(seen / all).toBeGreaterThan(0.97);
    expect(seen).toBeGreaterThan(around.counts.covered + 0.1 * all);
    expect(anywhere.aimed?.cameras).toBeGreaterThan(0);
    expect(anywhere.views.some((v) => v.aimed)).toBe(true);
    expect(around.aimed).toBeNull();
  });

  it('stand in open space with a clear line to the point they look at', () => {
    const mesh = room();
    const scene = prepareScene(mesh);
    const grid = buildVoxelGrid(scene.bvh, scene.bounds);
    const space = cameraSpace(scene.bounds, inside);
    const samples = sampleSurface(mesh, scene.geometry, 4000, { seed: 3 });
    const rule = {
      sides: 'front' as const,
      maxIncidence: 90,
      minDensity: 0,
      imageHeight: 1024,
      offset: rayOffset(scene.bounds.diagonal),
    };
    const { cameras } = aimedCameras(
      scene.bvh,
      grid,
      space,
      samples,
      fullBits(samples.n),
      rule,
      ballOf(scene),
      200,
    );
    expect(cameras.length).toBeGreaterThan(150);
    for (const camera of cameras) {
      expect(spaceAt(grid, camera.position)).toBe('open');
      const toTarget = sub(camera.target, camera.position);
      const length = Math.hypot(...toTarget);
      expect(length).toBeGreaterThanOrEqual(space.aimed?.least ?? Infinity);
      // Nothing between the camera and the point it is aimed at.
      expect(
        firstHit(scene.bvh, camera.position, normalize(toTarget), 0, length * 0.999),
      ).toBeNull();
    }
  });

  it('never stand in space shut in by the surface', () => {
    const mesh = nestedBoxes(4);
    const scene = prepareScene(mesh);
    const samples = sampleSurface(mesh, scene.geometry, 6000, { seed: 5 });
    const rule = {
      sides: 'either' as const,
      maxIncidence: 90,
      minDensity: 0,
      imageHeight: 1024,
      offset: rayOffset(scene.bounds.diagonal),
    };
    const { cameras } = aimedCameras(
      scene.bvh,
      buildVoxelGrid(scene.bvh, scene.bounds),
      cameraSpace(scene.bounds, free),
      samples,
      fullBits(samples.n),
      rule,
      ballOf(scene),
      500,
    );
    expect(cameras.length).toBeGreaterThan(0);
    // The outer box has edge 2: every camera is outside it.
    for (const camera of cameras)
      expect(Math.max(...camera.position.map(Math.abs))).toBeGreaterThan(1);
  });

  it('leave a gap too narrow for a camera to the reasons for what is missed', async () => {
    // A cube against a smaller one, a slit between them narrower than a cell of the space grid.
    // Along the plane of the slit it can be seen into, at 89.9 degrees: such views do not count.
    const slit = mergeMeshes([box(2, [0, 0, 0], 4), box(1.2, [1.604, 0.2, 0.1], 4)]);
    const result = await run(slit, { constraints: free, checkSamples: 30_000, maxIncidence: 80 });
    expectAccountsForEverything(result);
    for (const view of result.views) {
      const [x, y, z] = view.camera.position;
      expect(x > 1 && x < 1.004 && Math.abs(y - 0.2) < 0.6 && Math.abs(z - 0.1) < 0.6).toBe(false);
    }
    // The two faces of the slit, 1.44 each out of 24 + 8.64, are not seen.
    const { all } = result.counts;
    expectShare(result.counts.covered / all, 1 - 2.88 / 32.64, all);
  });

  it('give the same answer far from the origin', async () => {
    const goal = { kind: 'views', views: 10, exact: false } as const;
    const near = await run(room(), { goal, constraints: inside, checkSamples: 20_000 });
    const far = await run(room(1e6), { goal, constraints: inside, checkSamples: 20_000 });
    const { all } = near.counts;
    expectShare(far.counts.covered / all, near.counts.covered / all, all);
    expectShare(far.inner.covered / all, near.inner.covered / all, all);
    expectShare(far.counts.exterior / all, near.counts.exterior / all, all);
  });

  it('get close where the pixels must be fine', async () => {
    // From around the sphere no point is drawn with 5000 pixels per unit; from up close it is.
    const sphere = icosphere(3);
    const goal = { kind: 'views', views: 12, exact: false } as const;
    const around = await run(sphere, { goal, minDensity: 5000 });
    const anywhere = await run(sphere, { goal, minDensity: 5000, constraints: free });
    expect(around.counts.covered).toBe(0);
    expect(anywhere.counts.covered).toBeGreaterThan(0);
    expect(anywhere.views.every((v) => v.aimed)).toBe(true);
    for (const view of anywhere.views) {
      const range = Math.hypot(...sub(view.camera.target, view.camera.position));
      expect(range).toBeLessThan(1406 / 5000);
    }
    expectAccountsForEverything(anywhere);
    // Orthographic: the view is made small enough instead.
    const ortho = await run(sphere, {
      goal,
      minDensity: 2000,
      constraints: constraints({ free: true, lens: { fovY: 40, aspect: 1, ortho: true } }),
    });
    expect(ortho.counts.covered).toBeGreaterThan(0);
    expect(ortho.views.every((v) => (v.camera.orthoHalfHeight ?? 1) <= 512 / 2000)).toBe(true);
  });

  it('are the same from one run to the next, and work for scoring given cameras', async () => {
    const a = await run(room(), { constraints: inside, seed: 4 });
    const b = await run(room(), { constraints: inside, seed: 4 });
    expect(b).toEqual(a);
    // Scored without planning: the cameras aimed at the surface are made for the count alone.
    const scored = await run(room(), {
      constraints: inside,
      seed: 4,
      goal: { kind: 'evaluate', compare: false },
      given: a.views.slice(0, 3).map((v) => v.camera),
    });
    expect(scored.aimed?.cameras).toBeGreaterThan(0);
    expect(scored.counts.covered).toBe(a.views.slice(0, 3).reduce((sum, v) => sum + v.gain, 0));
    expect(scored.counts.reachable).toBe(a.counts.reachable);
    expectAccountsForEverything(scored);
  });

  it('a single triangle and a sphere need none', async () => {
    const triangle = makeMesh([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2]);
    const result = await run(triangle, { constraints: free });
    expect(result.counts.covered).toBe(result.counts.all);
    expect(result.aimed?.cameras).toBe(0);
    const sphere = await run(icosphere(3), { constraints: free });
    expect(sphere.views.some((v) => v.aimed)).toBe(false);
  });

  it('are not to be mixed with limits of azimuth, elevation or distance', () => {
    const bounds = prepareScene(icosphere(1)).bounds;
    expect(() => cameraSpace(bounds, constraints({ free: true, elevation: [0, 60] }))).toThrow(
      ConstraintError,
    );
    expect(() => cameraSpace(bounds, constraints({ free: true, distance: [3, 4] }))).toThrow(
      'free-limits',
    );
  });
});
