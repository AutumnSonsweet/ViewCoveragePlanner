/** Running the planner in tests: small defaults, rays on the calling thread. */
import type { Mesh } from '../../src/core/mesh.ts';
import { type PlanOptions, type PlanResult, plan } from '../../src/core/plan.ts';
import { localRays } from '../../src/core/providers.ts';
import { prepareScene, type TransparentMode } from '../../src/core/scene.ts';
import { type Constraints, FULL_AZIMUTH, FULL_ELEVATION } from '../../src/core/space.ts';

export function constraints(over: Partial<Constraints> = {}): Constraints {
  return {
    upAxis: 'y',
    lens: { fovY: 40, aspect: 1, ortho: false },
    azimuth: FULL_AZIMUTH,
    elevation: FULL_ELEVATION,
    distance: null,
    frameAll: true,
    free: false,
    ...over,
  };
}

export function options(over: Partial<PlanOptions> = {}): PlanOptions {
  return {
    goal: { kind: 'views', views: 8, exact: false },
    constraints: constraints(),
    sides: 'front',
    maxIncidence: 90,
    minDensity: 0,
    imageHeight: 1024,
    given: [],
    candidates: 300,
    samples: 5000,
    checkSamples: 20_000,
    seed: 1,
    probes: 256,
    sightLines: 1024,
    ...over,
  };
}

export function run(
  mesh: Mesh,
  over: Partial<PlanOptions> = {},
  transparent: TransparentMode = 'opaque',
): Promise<PlanResult> {
  const scene = prepareScene(mesh, { transparent });
  const rays = localRays(scene.bvh);
  return plan(scene, options(over), { select: rays, verify: rays });
}
