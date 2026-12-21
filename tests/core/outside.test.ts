/**
 * What counts as outside the model: where cameras stand unless cavities are allowed, and which
 * surface coverage is told of.
 */
import { describe, expect, it } from 'vitest';
import { buildBvh, occluder, surfaceWithin } from '../../src/core/bvh.ts';
import { tangents } from '../../src/core/camera.ts';
import { type Mesh, makeMesh, mergeMeshes } from '../../src/core/mesh.ts';
import { MISS_REASONS, type PlanResult } from '../../src/core/plan.ts';
import { makeRng } from '../../src/core/rng.ts';
import { expectShare, setup } from '../helpers/measure.ts';
import { constraints, run } from '../helpers/plan.ts';
import { box, holeCylinder, room } from '../helpers/shapes.ts';

const free = constraints({ free: true });
const inside = constraints({ free: true, cavities: true });
const views = (count: number) => ({ kind: 'views', views: count, exact: false }) as const;

/** A car on a cloth: the gap between them is open all round, 2 wide and 0.16 high. */
const GAP = 0.16;
const onCloth = () =>
  mergeMeshes([box([2, 0.5, 2], [0, 0.25 + GAP, 0], 6), box([3, 0.1, 3], [0, -0.05, 0], 6)]);
const inGap = ([x, y, z]: number[]) => Math.abs(x) < 1 && Math.abs(z) < 1 && y > 0 && y < GAP;

/** A block with a slot down into it, as deep as `depth`. */
const slotted = (width: number, depth: number) =>
  mergeMeshes([
    box([1, 1, 2], [-0.5 - width / 2, 0, 0], 8),
    box([1, 1, 2], [0.5 + width / 2, 0, 0], 8),
    box([width, 1 - depth, 2], [0, -depth / 2, 0], 8),
  ]);

/** The cylinder with its axis, and the hole in it, along x. */
function onItsSide(mesh: Mesh): Mesh {
  const P = mesh.positions.slice();
  for (let i = 0; i < P.length; i += 3) [P[i], P[i + 1], P[i + 2]] = [P[i + 2], P[i], P[i + 1]];
  return makeMesh(P, mesh.indices);
}

/** The share of the surface with a clear line out of the model, up to `angle` off the normal. */
function inSight(mesh: Mesh, angle = 90): number {
  const { scene, samples } = setup(mesh, 4000);
  const random = makeRng(5);
  const least = Math.cos((angle * Math.PI) / 180);
  let seen = 0;
  for (let i = 0; i < samples.n; i++) {
    const n = [...samples.nrm.subarray(3 * i, 3 * i + 3)];
    const o = n.map((v, k) => samples.pos[3 * i + k] + 1e-6 * v);
    const [t, b] = tangents(n);
    for (let k = 0; k < 4000; k++) {
      const cos = least + (1 - least) * random();
      const sin = Math.sqrt(1 - cos * cos);
      const turn = 2 * Math.PI * random();
      const [u, v] = [sin * Math.cos(turn), sin * Math.sin(turn)];
      const d = n.map((value, axis) => cos * value + u * t[axis] + v * b[axis]);
      const [x, y, z] = o;
      if (occluder(scene.bvh, x, y, z, d[0], d[1], d[2], 100, samples.tri[i]) >= 0) continue;
      seen++;
      break;
    }
  }
  return seen / samples.n;
}

function expectAccountsForEverything({ counts, inner, missed }: PlanResult) {
  const unseen = MISS_REASONS.reduce((sum, reason) => sum + missed[reason], 0);
  expect(counts.covered + inner.covered + unseen).toBe(counts.all);
  expect(counts.covered).toBeLessThanOrEqual(counts.reachable);
  expect(counts.reachable).toBeLessThanOrEqual(counts.exterior);
  const ofExterior = missed.constraints + missed.budget + missed['not-searched'];
  expect(counts.covered + ofExterior).toBe(counts.exterior);
}

describe('without limits on their position, cameras', () => {
  it('stay out of the gap under a car', async () => {
    for (const count of [12, 24]) {
      const result = await run(onCloth(), {
        constraints: free,
        goal: views(count),
        maxIncidence: 70,
      });
      expect(result.views.map(({ camera }) => camera.position).filter(inGap)).toEqual([]);
      expect(result.views.some((view) => view.inCavity)).toBe(false);
      expectAccountsForEverything(result);
    }
  });

  it('go into it when cavities are allowed, and are marked', async () => {
    const goal = views(24);
    const result = await run(onCloth(), { constraints: inside, goal, maxIncidence: 70 });
    const marked = result.views.filter((view) => view.inCavity);
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.every(({ camera }) => inGap(camera.position))).toBe(true);
    expectAccountsForEverything(result);
  });

  it.each([
    ['a cup', holeCylinder({ R: 1, H: 2, r: 0.85, h: 1.8 }, 48, 12), 80],
    ['a hole in its side', onItsSide(holeCylinder({ R: 1, H: 2, r: 0.3, h: 0.6 }, 48, 12)), 75],
    ['a groove', slotted(0.3, 0.4), 75],
  ])('look into %s from outside', async (_, mesh, maxIncidence) => {
    const result = await run(mesh, { constraints: free, goal: views(40), maxIncidence });
    const { all, reachable, covered } = result.counts;
    // Nothing that could be photographed is given up.
    expect(reachable / all).toBeGreaterThan(inSight(mesh, maxIncidence) - 0.01);
    expect(covered / reachable).toBeGreaterThan(0.97);
    expect(result.views.some((view) => view.inCavity)).toBe(false);
  });
});

it('cameras held to spheres round the model stand outside it, however near', async () => {
  for (const near of [
    constraints({ distance: [2.2, 2.2], frameAll: false }),
    constraints({ elevation: [0, 60] }),
  ]) {
    const result = await run(onCloth(), { constraints: near, goal: views(24), maxIncidence: 70 });
    expect(result.views.length).toBeGreaterThanOrEqual(8);
    expect(result.views.some((view) => view.inCavity || inGap(view.camera.position))).toBe(false);
  }
});

describe('the exterior', () => {
  it('is what a straight line from outside meets, whatever the cameras are held to', async () => {
    const around = await run(room(), { constraints: constraints({ elevation: [-30, 30] }) });
    const anywhere = await run(room(), { constraints: free });
    const within = await run(room(), { constraints: inside, goal: views(16) });
    const { all } = around.counts;
    expectShare(around.counts.exterior / all, inSight(room()), 4000);
    for (const { counts } of [anywhere, within])
      expect(Math.abs(counts.exterior - around.counts.exterior)).toBeLessThan(0.002 * all);
  });

  it('has no part in it that only a camera in a cavity sees: that is told apart', async () => {
    const outside = await run(room(), { constraints: free, goal: views(16) });
    const within = await run(room(), { constraints: inside, goal: views(16) });
    expectAccountsForEverything(outside);
    expectAccountsForEverything(within);
    const { all } = within.counts;
    // The corners beside the door are in no line from outside.
    expect(within.counts.exterior / all).toBeLessThan(0.97);
    expect(within.inner.covered / all).toBeGreaterThan(0.03);
    expect(outside.inner.covered).toBe(0);
    expect(within.missed['no-sight']).toBeLessThan(outside.missed['no-sight']);
  });
});

it('the surface is as near to a point as its nearest triangle', () => {
  const random = makeRng(9);
  const P = Float32Array.from({ length: 900 }, () => 4 * random());
  for (let i = 0; i < P.length; i += 9)
    for (let k = 3; k < 9; k++) P[i + k] = P[i + (k % 3)] + random() - 0.5;
  const mesh = makeMesh(
    P,
    P.filter((_, i) => i % 3 === 0).map((_, i) => i),
  );
  const bvh = buildBvh(mesh.positions, mesh.indices);
  for (let q = 0; q < 200; q++) {
    const p = [4 * random(), 4 * random(), 4 * random()];
    let least = Infinity;
    const STEPS = 40;
    for (let t = 0; t < P.length; t += 9)
      for (let i = 0; i <= STEPS; i++)
        for (let j = 0; i + j <= STEPS; j++) {
          const [a, b] = [i / STEPS, j / STEPS];
          const at = [0, 1, 2].map(
            (k) => P[t + k] * (1 - a - b) + P[t + 3 + k] * a + P[t + 6 + k] * b,
          );
          least = Math.min(least, Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]));
        }
    expect(surfaceWithin(bvh, p, least * 1.0001)).toBe(true);
    expect(surfaceWithin(bvh, p, Math.max(0, least - 2 / STEPS))).toBe(false);
  }
});
