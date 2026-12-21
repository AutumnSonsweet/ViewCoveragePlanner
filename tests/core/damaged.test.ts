/** Meshes with something wrong: each is told what, and each still gets its numbers. */
import { describe, expect, it } from 'vitest';
import { inspectMesh } from '../../src/core/inspect.ts';
import { makeMesh, mergeMeshes } from '../../src/core/mesh.ts';
import { MISS_REASONS, type PlanResult } from '../../src/core/plan.ts';
import { makeRng } from '../../src/core/rng.ts';
import { PlanError, prepareScene } from '../../src/core/scene.ts';
import { expectShare } from '../helpers/measure.ts';
import { run } from '../helpers/plan.ts';
import {
  box,
  icosphere,
  nestedBoxes,
  withFlippedTriangles,
  withoutTriangles,
  withTriangles,
} from '../helpers/shapes.ts';

function expectWhole(result: PlanResult) {
  const missed = MISS_REASONS.reduce((sum, reason) => sum + result.missed[reason], 0);
  expect(result.counts.covered + missed).toBe(result.counts.all);
}

/** A mesh with its triangles wound the other way: normals pointing in. */
const insideOut = (mesh: ReturnType<typeof box>) => withFlippedTriangles(mesh, 1, () => 0);

describe('inspection', () => {
  const cube = box(1, [0, 0, 0], 2);

  it('a sound mesh', () => {
    expect(inspectMesh(cube)).toMatchObject({
      triangles: 48,
      components: 1,
      watertight: true,
      consistentNormals: true,
      inwardNormals: false,
      boundaryEdges: 0,
      nonManifoldEdges: 0,
      degenerateFaces: 0,
      duplicateFaces: 0,
      invalidFaces: 0,
    });
    expect(inspectMesh(cube).totalArea).toBeCloseTo(6);
    expect(inspectMesh(nestedBoxes(2)).components).toBe(2);
  });

  it('vertices repeated at one place count once', () => {
    const soup: number[] = [];
    for (const i of cube.indices) soup.push(...cube.positions.subarray(3 * i, 3 * i + 3));
    const report = inspectMesh(makeMesh(soup));
    expect(report.vertices).toBe(144);
    expect(report.weldedVertices).toBe(26);
    expect(report.watertight).toBe(true);
  });

  it('a vertex that a hundred triangles meet at', () => {
    // A disc as a fan round its middle, and the same closed below by a second fan.
    const rim = 100;
    const at = (k: number) => [
      Math.cos((2 * Math.PI * k) / rim),
      Math.sin((2 * Math.PI * k) / rim),
    ];
    const positions = [0, 0, 1, 0, 0, -1];
    for (let k = 0; k < rim; k++) positions.push(...at(k), 0);
    const top: number[] = [];
    const bottom: number[] = [];
    for (let k = 0; k < rim; k++) {
      top.push(0, 2 + k, 2 + ((k + 1) % rim));
      bottom.push(1, 2 + ((k + 1) % rim), 2 + k);
    }
    expect(inspectMesh(makeMesh(positions, top))).toMatchObject({
      boundaryEdges: rim,
      nonManifoldEdges: 0,
      inconsistentEdges: 0,
    });
    expect(inspectMesh(makeMesh(positions, [...top, ...bottom]))).toMatchObject({
      watertight: true,
      consistentNormals: true,
      inwardNormals: false,
    });
    // One triangle of the fan turned over: its two edges inward no longer agree.
    const turned = [...top, ...bottom];
    [turned[1], turned[2]] = [turned[2], turned[1]];
    expect(inspectMesh(makeMesh(positions, turned)).inconsistentEdges).toBe(3);
  });

  it('an opening', () => {
    const open = inspectMesh(withoutTriangles(cube, (_x, _y, z) => z > 0.49));
    expect(open.watertight).toBe(false);
    expect(open.boundaryEdges).toBe(8);
    expect(open.inwardNormals).toBeNull();
  });

  it('normals turned in, all and some', () => {
    expect(inspectMesh(insideOut(cube))).toMatchObject({
      watertight: true,
      consistentNormals: true,
      inwardNormals: true,
    });
    const mixed = inspectMesh(withFlippedTriangles(cube, 0.3, makeRng(1)));
    expect(mixed.consistentNormals).toBe(false);
    expect(mixed.inconsistentEdges).toBeGreaterThan(0);
    expect(mixed.inwardNormals).toBeNull();
  });

  it('an edge with three faces, a face twice, faces of no area, numbers that are not', () => {
    const base = cube.positions.length / 3;
    const fin = inspectMesh(withTriangles(cube, [0, 0, 2], [0, 1, base]));
    expect(fin.nonManifoldEdges).toBe(1);
    expect(fin.watertight).toBe(false);

    const twice = inspectMesh(withTriangles(cube, [], [...cube.indices.subarray(0, 3)]));
    expect(twice.duplicateFaces).toBe(1);

    const dirty = inspectMesh(
      withTriangles(
        cube,
        [5, 5, 5, 6, 6, 6, 7, 7, 7, Number.NaN, 0, 0],
        [0, 0, 1, base, base + 1, base + 2, 0, 1, base + 3],
      ),
    );
    expect(dirty.degenerateFaces).toBe(2);
    expect(dirty.invalidFaces).toBe(1);
    // What is not surface does not change what the surface is.
    expect(dirty.watertight).toBe(true);
    expect(dirty.totalArea).toBeCloseTo(6);
  });
});

describe('planning on a damaged mesh', () => {
  const goal = { kind: 'views' as const, views: 8, exact: false };

  it('non-manifold: a fin on a cube is surface like any other', async () => {
    const cube = box(1, [0, 0, 0], 4);
    const base = cube.positions.length / 3;
    // A square sheet standing on the top face, along its diagonal.
    const fin = withTriangles(
      cube,
      [-0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 1.5, 0.5, -0.5, 1.5, -0.5],
      [base, base + 1, base + 2, base, base + 2, base + 3],
    );
    const result = await run(fin, { goal, sides: 'both' });
    expectWhole(result);
    // Both sides of the cube's skin and of the fin; the cube's inner side is shut in.
    const total = 2 * (6 + Math.SQRT2);
    expectShare(result.counts.exterior / result.counts.all, (6 + 2 * Math.SQRT2) / total, 20_000);
    expectShare(result.missed.sealed / result.counts.all, 6 / total, 20_000);
    expect(result.counts.covered / result.counts.exterior).toBeGreaterThan(0.99);
  });

  it('open: a box without its lid shows its inside when both sides count', async () => {
    const open = withoutTriangles(box(1, [0, 0, 0], 8), (_x, y) => y > 0.49);
    const front = await run(open, { goal });
    expectWhole(front);
    expectShare(front.counts.exterior / front.counts.all, 1, front.counts.all);
    const both = await run(open, { goal, sides: 'both' });
    expectWhole(both);
    expect(both.missed.sealed).toBe(0);
    expectShare(both.counts.exterior / both.counts.all, 1, both.counts.all);
    expect(both.counts.covered / both.counts.all).toBeGreaterThan(0.95);
  });

  it('self-intersecting: what one cube buries of the other is shut in', async () => {
    const two = mergeMeshes([box(1, [0, 0, 0], 8), box(1, [0.5, 0.5, 0.5], 8)]);
    const result = await run(two, { goal, checkSamples: 40_000 });
    expectWhole(result);
    // A corner of each cube is inside the other: a quarter of three of its six faces.
    expectShare(result.counts.exterior / result.counts.all, 10.5 / 12, result.counts.all);
    expectShare(result.missed.sealed / result.counts.all, 1.5 / 12, result.counts.all);
    expect(result.counts.covered / result.counts.exterior).toBeGreaterThan(0.99);
  });

  it('normals turned in: nothing by the front rule, everything with either side', async () => {
    const sphere = insideOut(icosphere(3));
    const front = await run(sphere, { goal });
    expectWhole(front);
    expect(front.counts.covered).toBe(0);
    expect(front.views).toHaveLength(0);
    expect(front.missed.sealed).toBe(front.counts.all);
    const either = await run(sphere, { goal, sides: 'either' });
    expectWhole(either);
    expect(either.counts.covered / either.counts.all).toBeGreaterThan(0.99);
  });

  it('normals turned in on some faces: those are lost to the front rule alone', async () => {
    const mixed = withFlippedTriangles(icosphere(4), 0.3, makeRng(2));
    const front = await run(mixed, { goal });
    expectWhole(front);
    expect(front.counts.exterior / front.counts.all).toBeGreaterThan(0.6);
    expect(front.counts.exterior / front.counts.all).toBeLessThan(0.8);
    const either = await run(mixed, { goal, sides: 'either' });
    expect(either.counts.covered / either.counts.all).toBeGreaterThan(0.99);
  });

  it('faces of no area and numbers that are not: the cube under them is planned as it is', async () => {
    const cube = box(1, [0, 0, 0], 4);
    const base = cube.positions.length / 3;
    const dirty = withTriangles(
      cube,
      [5, 5, 5, 6, 6, 6, 7, 7, 7, Number.NaN, 0, 0, 0, Infinity, 0],
      [0, 0, 1, base, base + 1, base + 2, 0, 1, base + 3, 2, 3, base + 4],
    );
    const clean = await run(cube, { goal });
    const result = await run(dirty, { goal });
    expect(result.counts).toEqual(clean.counts);
    expect(result.views.map((v) => v.camera.position)).toEqual(
      clean.views.map((v) => v.camera.position),
    );
  });

  it('no area at all: refused, with the reason', () => {
    const line = makeMesh([0, 0, 0, 1, 1, 1, 2, 2, 2]);
    expect(() => prepareScene(line)).toThrow(PlanError);
    expect(() => prepareScene(line)).toThrow('no-area');
    expect(inspectMesh(line)).toMatchObject({ triangles: 1, degenerateFaces: 1, totalArea: 0 });
  });

  it('one triangle', async () => {
    const result = await run(makeMesh([0, 0, 0, 1, 0, 0, 0, 1, 0]), { goal });
    expectWhole(result);
    expect(result.views).toHaveLength(1);
    expect(result.counts.covered).toBe(result.counts.all);
  });
});
