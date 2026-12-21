/** The whole run on shapes whose answers are known. */
import { describe, expect, it } from 'vitest';
import { DEG, dot, fitDistance, normalize } from '../../src/core/camera.ts';
import { MISS_REASONS, type PlanResult } from '../../src/core/plan.ts';
import { camera, capUnion, expectShare } from '../helpers/measure.ts';
import { constraints, run } from '../helpers/plan.ts';
import {
  box,
  type Hole,
  holeAreas,
  holeCylinder,
  icosphere,
  nestedBoxes,
  plate,
} from '../helpers/shapes.ts';

/** Cameras between 10 degrees below and 60 above, and no surface seen at more than 75 degrees. */
const limited = {
  constraints: constraints({ upAxis: 'z', elevation: [-10, 60] }),
  maxIncidence: 75,
};
const CHECK = 60_000;

function expectAccountsForEverything(result: PlanResult) {
  const missed = MISS_REASONS.reduce((sum, reason) => sum + result.missed[reason], 0);
  expect(result.counts.covered + missed).toBe(result.counts.all);
  expect(result.counts.exterior).toBeLessThanOrEqual(result.counts.all);
  expect(result.counts.reachable).toBeLessThanOrEqual(result.counts.exterior);
  expect(result.counts.covered).toBeLessThanOrEqual(result.counts.reachable);
}

describe('three denominators and the reasons for what is missed', () => {
  it('closed box in a closed box: 30 in all, 24 seen from outside, 20 within the limits', async () => {
    const result = await run(nestedBoxes(16), { ...limited, checkSamples: CHECK });
    const { all, exterior, reachable, covered } = result.counts;
    expectAccountsForEverything(result);
    expectShare(exterior / all, 24 / 30, all);
    // The underside cannot be had: from 10 degrees below it is seen at 80.
    expectShare(reachable / all, 20 / 30, all);
    expectShare(result.missed.sealed / all, 6 / 30, all);
    expectShare(result.missed.constraints / all, 4 / 30, all);
    expectShare(covered / reachable, 1, reachable);
    expect(result.missed['no-sight'] + result.missed.unresolved).toBe(0);
  });

  /**
   * What the limits leave of a cylinder with a hole down its axis, from the shape alone. A point
   * of the hole can be had when some direction is within the incidence limit, leaves through
   * the mouth, and meets the sphere the cameras stand on inside the band of elevations.
   */
  function withinLimits({ R, H, r, h }: Hole): number {
    const areas = holeAreas({ R, H, r, h });
    const distance = fitDistance(Math.hypot(R, H / 2), { fovY: 40, aspect: 1, ortho: false }, 1.05);
    const cosMin = Math.cos(75 * DEG);
    const reachable = (p: number[], n: number[]) => {
      for (let a = 0; a < 240; a++) {
        const elevation = ((a + 0.5) / 240) * 90 * DEG;
        const dz = Math.sin(elevation);
        const flat = Math.cos(elevation);
        const toMouth = (H - p[2]) / dz;
        for (let b = 0; b < 720; b++) {
          const azimuth = (b / 720) * 2 * Math.PI;
          const d = [flat * Math.cos(azimuth), flat * Math.sin(azimuth), dz];
          if (d[0] * n[0] + d[1] * n[1] + d[2] * n[2] < cosMin) continue;
          if (Math.hypot(p[0] + d[0] * toMouth, p[1] + d[1] * toMouth) >= r) continue;
          const q = [p[0], p[1], p[2] - H / 2];
          const qd = q[0] * d[0] + q[1] * d[1] + q[2] * d[2];
          const t = -qd + Math.sqrt(qd * qd - (q[0] ** 2 + q[1] ** 2 + q[2] ** 2) + distance ** 2);
          const sin = (q[2] + t * d[2]) / distance;
          if (sin >= Math.sin(-10 * DEG) && sin <= Math.sin(60 * DEG)) return true;
        }
      }
      return false;
    };
    const STEPS = 400;
    let floor = 0;
    let wall = 0;
    for (let k = 0; k < STEPS; k++) {
      if (reachable([r * Math.sqrt((k + 0.5) / STEPS), 0, H - h], [0, 0, 1])) floor++;
      if (reachable([r, 0, H - h + (h * (k + 0.5)) / STEPS], [-1, 0, 0])) wall++;
    }
    // The side and the top can be had everywhere; the bottom, facing down, nowhere.
    const total = Object.values(areas).reduce((a, b) => a + b, 0);
    return (
      (areas.side + areas.topRing + (areas.holeWall * wall + areas.holeFloor * floor) / STEPS) /
      total
    );
  }

  it.each([
    ['cylinder with a blind hole', { R: 1, H: 2, r: 0.4, h: 1.2 }],
    ['cup', { R: 1, H: 2, r: 0.85, h: 1.85 }],
  ])('%s: all of it seen from outside, part of the hole within the limits', async (_, hole) => {
    // Where the hole stops being seen, a point is seen from a sliver of the places only, and
    // the search finds it late: many candidates, or the count falls short of the true share.
    const result = await run(holeCylinder(hole, 128, 16), {
      ...limited,
      checkSamples: CHECK,
      candidates: 3000,
    });
    const { all, exterior, reachable } = result.counts;
    expectAccountsForEverything(result);
    expectShare(exterior / all, 1, all);
    expectShare(reachable / all, withinLimits(hole), all);
    expect(result.missed.sealed).toBe(0);
  });

  it('what is seen from outside does not move with the limits', async () => {
    // A slot too deep to see to the bottom of: its walls are the hard part to find.
    const slotted = holeCylinder({ R: 1, H: 2, r: 0.15, h: 1.8 }, 96, 24);
    const free = await run(slotted, { checkSamples: 30_000 });
    for (const limits of [
      { maxIncidence: 50 },
      { constraints: constraints({ elevation: [-20, 20] }), maxIncidence: 70 },
      { constraints: constraints({ distance: [6, 9] }), minDensity: 100 },
    ]) {
      const held = await run(slotted, { ...limits, checkSamples: 30_000 });
      expect(Math.abs(held.counts.exterior - free.counts.exterior)).toBeLessThanOrEqual(30);
      expect(held.counts.reachable).toBeLessThan(free.counts.reachable);
      expectAccountsForEverything(held);
    }
  });
});

describe('goals', () => {
  it('a number of views: the plan is the start of the curve', async () => {
    const result = await run(icosphere(4), { goal: { kind: 'views', views: 3, exact: false } });
    expect(result.views).toHaveLength(3);
    expect(result.views.every((v) => v.source === 'planned')).toBe(true);
    // The curve runs on past the plan, for as long as a view adds anything and eight at most.
    expect(result.curve.length).toBeGreaterThan(3);
    expect(result.curve.length).toBeLessThanOrEqual(11);
    result.curve.forEach((point, i) => {
      expect(point.views).toBe(i + 1);
      expect(point.covered).toBeGreaterThanOrEqual(result.curve[Math.max(i - 1, 0)].covered);
    });
    expect(result.curve[2].covered).toBe(result.counts.covered);
    expect(result.views.reduce((sum, v) => sum + v.gain, 0)).toBe(result.counts.covered);
    // Three cameras at about three radii see most of a sphere; each alone sees a third.
    expect(result.counts.covered / result.counts.all).toBeGreaterThan(0.8);
    expectShare(result.views[0].gain / result.counts.all, (1 - 1 / 3.0703) / 2, result.counts.all);
    // What the choice saw on its own samples is close to the count, and under the bound.
    expect(
      Math.abs((result.estimate?.covered ?? 0) - result.counts.covered / result.counts.all),
    ).toBeLessThan(0.02);
    expect(result.estimate?.bound).toBeGreaterThanOrEqual(result.estimate?.covered ?? 1);
    expectAccountsForEverything(result);
  });

  it('a coverage to reach: a cube takes two views', async () => {
    const result = await run(box(1, [0, 0, 0], 4), {
      goal: { kind: 'coverage', coverage: 0.99, of: 'exterior', maxViews: 20 },
    });
    expect(result.reached).toBe(true);
    expect(result.views).toHaveLength(2);
    expect(result.counts.covered / result.counts.exterior).toBeGreaterThanOrEqual(0.99);
  });

  it('a coverage that cannot be reached: the best found, and said so', async () => {
    const result = await run(nestedBoxes(4), {
      goal: { kind: 'coverage', coverage: 0.95, of: 'all', maxViews: 20 },
    });
    expect(result.reached).toBe(false);
    expect(result.views.length).toBeGreaterThan(0);
    expectShare(result.counts.covered / result.counts.all, 24 / 30, result.counts.all);
    expectShare(result.missed.sealed / result.counts.all, 6 / 30, result.counts.all);
  });

  it('views run out when nothing more can be covered', async () => {
    const cube = box(1, [0, 0, 0], 4);
    const short = await run(cube, { goal: { kind: 'views', views: 6, exact: false } });
    expect(short.views).toHaveLength(2);
    expect(short.ranOutAt).toBe(2);
    const exact = await run(cube, { goal: { kind: 'views', views: 6, exact: true } });
    expect(exact.views.map((v) => v.source)).toEqual([
      'planned',
      'planned',
      'extra',
      'extra',
      'extra',
      'extra',
    ]);
    expect(new Set(exact.views.map((v) => v.camera.position.join())).size).toBe(6);
    // The extra views are counted like the others: what is reported is what all six see.
    expect(exact.views.reduce((sum, v) => sum + v.gain, 0)).toBe(exact.counts.covered);
    expect(exact.counts.covered).toBeGreaterThanOrEqual(short.counts.covered);
    expect(exact.curve.at(-1)).toEqual({
      views: 6,
      covered: exact.counts.covered,
      atLeast: exact.counts.covered,
    });
    // Twelve of them look from all round, not from beside the two that saw it all.
    const twelve = await run(cube, { goal: { kind: 'views', views: 12, exact: true } });
    expect(twelve.ranOutAt).toBe(2);
    const directions = twelve.views.map((v) => normalize(v.camera.position));
    for (const [i, a] of directions.entries())
      for (const b of directions.slice(0, i)) expect(dot(a, b)).toBeLessThan(0.85);
    expect(twelve.overlap[3] / twelve.counts.all).toBeGreaterThan(0.95);
    // Fewer candidates than views asked for: as many as there are, and no more.
    const few = await run(cube, { goal: { kind: 'views', views: 9, exact: true }, candidates: 5 });
    expect(few.views).toHaveLength(5);
    expect(few.candidates).toBe(5);
  });

  it('nothing to be had: no views, and the reasons still add up', async () => {
    const result = await run(icosphere(3), { minDensity: 1e6 });
    expect(result.views).toHaveLength(0);
    expect(result.counts.covered).toBe(0);
    expect(result.counts.reachable).toBe(0);
    expect(result.counts.exterior).toBe(result.counts.all);
    expect(result.missed.constraints).toBe(result.counts.all);
    expect(result.baselines).toEqual([]);
  });

  it('a matrix past what memory holds is refused before it is asked for', async () => {
    await expect(run(icosphere(2), { candidates: 100_000, samples: 10_000_000 })).rejects.toThrow(
      'too-large',
    );
  });

  it('given cameras are kept and added to', async () => {
    const given = [camera([0, 0, 5], [0, 0, 0])];
    const result = await run(icosphere(4), {
      goal: { kind: 'views', views: 3, exact: false },
      given,
    });
    expect(result.views.map((v) => v.source)).toEqual(['given', 'planned', 'planned']);
    expect(result.views[0].camera).toBe(given[0]);
    expect(result.views[0]).toMatchObject({ azimuth: 0, elevation: 0, distance: 5 });
    expect(result.curve[0].views).toBe(1);
    await expect(
      run(icosphere(2), {
        goal: { kind: 'views', views: 1, exact: false },
        given: [...given, ...given],
      }),
    ).rejects.toThrow('more-given-than-views');
  });

  it('scoring given cameras: the six sides of a sphere, to be seen within 60 degrees', async () => {
    const result = await run(icosphere(5), {
      goal: { kind: 'evaluate', compare: true },
      constraints: constraints({
        distance: [3, 3],
        frameAll: false,
        lens: { fovY: 45, aspect: 1, ortho: false },
      }),
      maxIncidence: 60,
      checkSamples: CHECK,
      given: [
        [3, 0, 0],
        [-3, 0, 0],
        [0, 3, 0],
        [0, -3, 0],
        [0, 0, 3],
        [0, 0, -3],
      ].map((p) => camera(p, [0, 0, 0], 45)),
    });
    expect(result.views.map((v) => v.source)).toEqual(Array(6).fill('given'));
    // About 81.4 %: the caps of the six cameras leave the eight corners out.
    const cap = 60 * DEG - Math.asin(Math.sin(60 * DEG) / 3);
    const exact = capUnion(
      result.views.map((v) => normalize(v.camera.position)),
      cap,
    );
    expectShare(result.counts.covered / result.counts.all, exact, result.counts.all);
    expectShare(result.counts.reachable / result.counts.all, 1, result.counts.all);
    expect(result.comparison?.views).toBe(6);
    expect(result.baselines.find((b) => b.id === 'six-sides')?.covered).toBe(result.counts.covered);
    expect(result.estimate).toBeNull();
    expectAccountsForEverything(result);
    await expect(run(icosphere(2), { goal: { kind: 'evaluate', compare: false } })).rejects.toThrow(
      'no-cameras',
    );
  });
});

describe('camera kinds and rules', () => {
  it('orthographic cameras: each sees half a sphere, and the box inside the box stays hidden', async () => {
    const ortho = constraints({ lens: { fovY: 40, aspect: 1, ortho: true } });
    const sphere = await run(icosphere(4), {
      goal: { kind: 'views', views: 1, exact: false },
      constraints: ortho,
    });
    expect(sphere.views[0].camera.orthoHalfHeight).toBeCloseTo(1.05);
    expectShare(sphere.counts.covered / sphere.counts.all, 0.5, sphere.counts.all);
    const nested = await run(nestedBoxes(8), { constraints: ortho });
    expectShare(nested.counts.exterior / nested.counts.all, 24 / 30, nested.counts.all);
    expectShare(nested.counts.covered / nested.counts.exterior, 1, nested.counts.exterior);
  });

  it('either side: a sheet is covered from one side; both sides: it takes two', async () => {
    const flat = plate(1, 1, 0, 4);
    const either = await run(flat, {
      sides: 'either',
      goal: { kind: 'coverage', coverage: 0.99, of: 'all', maxViews: 5 },
    });
    expect(either.views).toHaveLength(1);
    const both = await run(flat, {
      sides: 'both',
      goal: { kind: 'coverage', coverage: 0.99, of: 'all', maxViews: 5 },
    });
    expect(both.views).toHaveLength(2);
    const front = await run(flat, { goal: { kind: 'views', views: 3, exact: false } });
    expect(front.views).toHaveLength(1);
    expect(front.counts.covered).toBe(front.counts.all);
  });

  it('the same seed gives the same plan, another seed other samples', async () => {
    const mesh = icosphere(3);
    const a = await run(mesh, { seed: 7 });
    const b = await run(mesh, { seed: 7 });
    const c = await run(mesh, { seed: 8 });
    expect(b).toEqual(a);
    expect(c.curve).not.toEqual(a.curve);
  });

  it('refuses what cannot be planned', async () => {
    await expect(
      run(icosphere(2), { constraints: constraints({ elevation: [40, 10] }) }),
    ).rejects.toThrow('elevation');
    await expect(
      run(icosphere(2), { constraints: constraints({ distance: [0.5, 0.9], frameAll: false }) }),
    ).rejects.toThrow('distance-inside');
    await expect(
      run(icosphere(2), { constraints: constraints({ distance: [1.5, 2] }) }),
    ).rejects.toThrow('distance-frame');
    await expect(run(icosphere(2), { given: [camera([1, 1, 1], [1, 1, 1])] })).rejects.toThrow(
      'bad-camera',
    );
  });
});

describe('each place seen by at least k views', () => {
  it('choosing for two views sees more twice, a little less once', async () => {
    const goal = { kind: 'views', views: 8, exact: false } as const;
    const once = await run(nestedBoxes(4), { goal });
    const twice = await run(nestedBoxes(4), { goal, minViews: 2 });
    expect(once.minViews).toBe(1);
    expect(twice.minViews).toBe(2);
    expect(twice.overlap[1]).toBeGreaterThan(once.overlap[1]);
    expect(twice.overlap[0]).toBe(twice.counts.covered);
    expect(once.overlap).toHaveLength(10);
    // Each level is a part of the one before.
    for (let j = 1; j < twice.overlap.length; j++)
      expect(twice.overlap[j]).toBeLessThanOrEqual(twice.overlap[j - 1]);
    expect(twice.overlap[8]).toBe(0);
    const last = twice.curve.find((point) => point.views === twice.views.length);
    expect(last?.atLeast).toBe(twice.overlap[1]);
    for (const point of twice.curve) expect(point.atLeast).toBeLessThanOrEqual(point.covered);
  });

  it('a coverage to reach is reached when seen that many times', async () => {
    const result = await run(icosphere(3), {
      goal: { kind: 'coverage', coverage: 0.9, of: 'exterior', maxViews: 30 },
      minViews: 3,
    });
    expect(result.reached).toBe(true);
    expect(result.overlap[2]).toBeGreaterThanOrEqual(0.9 * result.counts.exterior);
    const fewer = result.curve.find((point) => point.views === result.views.length - 1);
    expect(fewer?.atLeast ?? 0).toBeLessThan(0.9 * result.counts.exterior);
  });

  it('more views per place than views: refused', async () => {
    const goal = { kind: 'views', views: 2, exact: false } as const;
    await expect(run(icosphere(2), { goal, minViews: 3 })).rejects.toThrow('min-views-above-views');
    await expect(run(icosphere(2), { minViews: 0 })).rejects.toThrow('min-views');
  });
});

describe('searching again for what no candidate sees', () => {
  it('finds the cameras a few candidates miss, and leaves nothing unsearched', async () => {
    // A blind hole: its floor is seen only from close to its axis, which 20 candidates miss.
    const hole = holeCylinder({ R: 1, H: 2, r: 0.4, h: 1.2 }, 64, 8);
    const goal = { kind: 'views', views: 8, exact: false } as const;
    const without = await run(hole, { goal, candidates: 20, research: false });
    const withIt = await run(hole, { goal, candidates: 20 });
    expect(without.researched).toBe(0);
    expect(without.missed['not-searched']).toBeGreaterThan(0.02 * without.counts.all);
    expect(withIt.researched).toBeGreaterThan(0);
    expect(withIt.researched).toBeLessThanOrEqual(5);
    expect(withIt.missed['not-searched']).toBe(0);
    expect(withIt.counts.covered).toBe(withIt.counts.all);
    // The cameras it adds are allowed ones: on the shell, looking at the aim point.
    const shell = withIt.space.distances[0];
    for (const view of withIt.views) {
      expect(view.distance).toBeCloseTo(shell, 9);
      expect(view.camera.target).toEqual([...withIt.space.center]);
    }
  });
});
