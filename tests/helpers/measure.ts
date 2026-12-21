/** What the tests of coverage share: a scene with its samples, and the tolerance they hold to. */
import { expect } from 'vitest';
import { type Bits, getBit, makeBits, orInto, popcount } from '../../src/core/bits.ts';
import type { Camera } from '../../src/core/camera.ts';
import type { Mesh } from '../../src/core/mesh.ts';
import { type Samples, sampleSurface } from '../../src/core/sampling.ts';
import { prepareScene, type Scene } from '../../src/core/scene.ts';
import { rayOffset, type SeenRule, visibleRow } from '../../src/core/visibility.ts';

export interface Setup {
  scene: Scene;
  samples: Samples;
  rule: SeenRule;
}

export function setup(mesh: Mesh, n = 200_000, bothSides = false): Setup {
  const scene = prepareScene(mesh);
  return {
    scene,
    samples: sampleSurface(mesh, scene.geometry, n, { seed: 11, bothSides }),
    rule: {
      sides: 'front',
      maxIncidence: 90,
      minDensity: 0,
      imageHeight: 1024,
      offset: rayOffset(scene.bounds.diagonal),
    },
  };
}

/** A camera at `position` looking at `target`, with clip planes out of the way. */
export function camera(
  position: number[],
  target: number[],
  fovY = 40,
  more: Partial<Camera> = {},
): Camera {
  return {
    position: position as Camera['position'],
    target: target as Camera['target'],
    up: [0, 1, 0],
    fovY,
    aspect: 1,
    ...more,
  };
}

/** The samples the cameras see between them. */
export function seen(s: Setup, cameras: Camera[], rule: Partial<SeenRule> = {}): Bits {
  const all = makeBits(s.samples.n);
  const row = makeBits(s.samples.n);
  for (const c of cameras) {
    visibleRow(s.scene.bvh, s.samples, c, { ...s.rule, ...rule }, row);
    orInto(all, row);
  }
  return all;
}

export function share(s: Setup, cameras: Camera[], rule: Partial<SeenRule> = {}): number {
  return popcount(seen(s, cameras, rule)) / s.samples.n;
}

/** The seen share of the samples on one named part, and how many samples that part has. */
export function partShare(s: Setup, bits: Bits, part: string): { share: number; n: number } {
  const id = s.scene.mesh.partNames.indexOf(part);
  let n = 0;
  let hit = 0;
  for (let i = 0; i < s.samples.n; i++) {
    if (s.scene.mesh.partOfTri[s.samples.tri[i]] !== id) continue;
    n++;
    if (getBit(bits, i)) hit++;
  }
  return { share: hit / n, n };
}

/**
 * Three standard errors of a share `exact` counted on `n` independent samples. Where the share
 * is 0 or 1 that would be nothing, so the variance of one sample in `n` is the least allowed:
 * three samples either way.
 */
export function tolerance(exact: number, n: number): number {
  return 3 * Math.sqrt(Math.max(exact * (1 - exact), 1 / n) / n);
}

export function expectShare(estimate: number, exact: number, n: number): void {
  expect(Math.abs(estimate - exact), `estimate ${estimate}, exact ${exact}`).toBeLessThanOrEqual(
    tolerance(exact, n),
  );
}

/** The share of a sphere within `angle` of any of the directions, by quadrature on 2M points. */
export function capUnion(directions: number[][], angle: number): number {
  const cos = Math.cos(angle);
  const M = 2_000_000;
  let inside = 0;
  for (let i = 0; i < M; i++) {
    const z = 1 - (2 * (i + 0.5)) / M;
    const r = Math.sqrt(1 - z * z);
    const phi = i * 2.399963229728653;
    const p = [r * Math.cos(phi), r * Math.sin(phi), z];
    if (directions.some((d) => d[0] * p[0] + d[1] * p[1] + d[2] * p[2] >= cos)) inside++;
  }
  return inside / M;
}
