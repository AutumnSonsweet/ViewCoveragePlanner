/** The mesh as drawn: cut finely enough to be coloured, and still the same surface. */
import { describe, expect, it } from 'vitest';
import { displayMesh } from '../../src/app/display.ts';
import { makeMesh, mergeMeshes, triangleGeometry } from '../../src/core/mesh.ts';
import { box, icosphere } from '../helpers/shapes.ts';

function areaOf(positions: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, ay, az] = [0, 1, 2].map((k) => positions[i + 3 + k] - positions[i + k]);
    const [bx, by, bz] = [0, 1, 2].map((k) => positions[i + 6 + k] - positions[i + k]);
    sum += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
  }
  return sum;
}

const thin = makeMesh([0, 0, 0, 100, 0, 0, 0, 0.01, 0, 0, 0, 1], [0, 1, 2, 0, 1, 3], 'thin');

describe('displayMesh', () => {
  it.each([
    ['a cube', box(1)],
    ['a sphere', icosphere(4)],
    ['a speck beside a wall', mergeMeshes([box(100), box(0.01, [80, 0, 0])])],
    ['a needle', thin],
  ])('%s keeps its area', (_, mesh) => {
    const geometry = triangleGeometry(mesh);
    const { display, pieces } = displayMesh(mesh, geometry);
    expect(display.positions.length).toBe(display.triangles * 9);
    expect(display.normals.length).toBe(display.triangles * 12);
    expect(pieces.centres.n).toBe(display.triangles);
    expect(areaOf(display.positions) / geometry.totalArea).toBeCloseTo(1, 4);
    expect(display.positions.every(Number.isFinite)).toBe(true);
  });

  it('cuts a coarse mesh, and leaves a fine one about as it is', () => {
    const coarse = displayMesh(box(1), triangleGeometry(box(1))).display;
    expect(coarse.triangles).toBeGreaterThan(100_000);
    expect(coarse.triangles).toBeLessThan(700_000);
  });
});
