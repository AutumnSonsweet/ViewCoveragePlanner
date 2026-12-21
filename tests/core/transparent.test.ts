/** Materials that can be seen through: counted as opaque surface, or left out altogether. */
import { describe, expect, it } from 'vitest';
import { inspectMesh } from '../../src/core/inspect.ts';
import { type Mesh, mergeMeshes, withoutTransparent } from '../../src/core/mesh.ts';
import { PlanError, prepareScene } from '../../src/core/scene.ts';
import { expectShare } from '../helpers/measure.ts';
import { run } from '../helpers/plan.ts';
import { box } from '../helpers/shapes.ts';

function glass(mesh: Mesh): Mesh {
  return { ...mesh, transparent: new Uint8Array(mesh.indices.length / 3).fill(1) };
}

/** A box of edge 1 in a glass case of edge 2: the case has 4 times the area of the box. */
const showcase = () => mergeMeshes([glass(box(2, [0, 0, 0], 4, 'case')), box(1, [0, 0, 0], 4)]);

describe('transparent materials', () => {
  it('are told triangle by triangle, through merging and leaving out', () => {
    const mesh = showcase();
    const nt = mesh.indices.length / 3;
    expect(mesh.transparent?.subarray(0, nt / 2).every((v) => v === 1)).toBe(true);
    expect(mesh.transparent?.subarray(nt / 2).every((v) => v === 0)).toBe(true);
    expect(mergeMeshes([box(1), box(1)]).transparent).toBeUndefined();
    const solid = withoutTransparent(mesh);
    expect(solid.indices).toEqual(mesh.indices.subarray(nt * 3 * 0.5));
    expect(solid.transparent).toBeUndefined();
    expect(solid.partNames).toEqual(['case', 'box']);
    expect([...new Set(solid.partOfTri)]).toEqual([1]);
    const report = inspectMesh(mesh);
    expect(report.transparentFaces).toBe(nt / 2);
    expect(report.transparentArea).toBeCloseTo(24);
  });

  it('opaque: the case hides the box, and is itself surface to photograph', async () => {
    const result = await run(showcase());
    const { all, covered, exterior } = result.counts;
    expectShare(covered / all, 24 / 30, all);
    expectShare(exterior / all, 24 / 30, all);
    expectShare(result.missed.sealed / all, 6 / 30, all);
  });

  it('ignored: the box is seen through the case, which is not counted', async () => {
    const result = await run(showcase(), {}, 'ignore');
    expect(result.counts.covered).toBe(result.counts.all);
    // The samples are of the box alone, its area 6.
    expect(result.counts.all).toBe(20_000);
    expect(result.areaPerSample * result.counts.all).toBeCloseTo(6);
  });

  it('ignored, and nothing else: no surface left, said as such', () => {
    expect(() => prepareScene(glass(box(1)), { transparent: 'ignore' })).toThrow(PlanError);
    expect(() => prepareScene(glass(box(1)), { transparent: 'ignore' })).toThrow('all-transparent');
    expect(prepareScene(glass(box(1))).geometry.totalArea).toBeCloseTo(6);
  });
});
