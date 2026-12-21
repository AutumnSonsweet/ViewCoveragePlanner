/** The colours say of every place what the rule of the plan says, and lose no place. */
import { describe, expect, it } from 'vitest';
import { displayMesh } from '../../src/app/display.ts';
import { countCameras, coverOf, lightOf, openness } from '../../src/app/shade.ts';
import { getBit } from '../../src/core/bits.ts';
import { type Mesh, triangleGeometry } from '../../src/core/mesh.ts';
import { plan } from '../../src/core/plan.ts';
import { localRays } from '../../src/core/providers.ts';
import { prepareScene } from '../../src/core/scene.ts';
import { seenAtLeast, visMatrix } from '../../src/core/visibility.ts';
import { options } from '../helpers/plan.ts';
import { holeCylinder, icosphere } from '../helpers/shapes.ts';

const quiet = () => {};

/** What the shader makes of the middle of a triangle, by what its corner `k` says of it. */
function inTheMiddle(cover: Uint8Array, t: number, k: number): number {
  const mean = (cover[12 * t + 1] + cover[12 * t + 5] + cover[12 * t + 9]) / 3 / 255;
  return mean + (cover[12 * t + 4 * k + 2] - 128) / 127;
}

describe('the count at each piece', () => {
  it.each(['front', 'either'] as const)('is that of the plan, %s side', async (sides) => {
    const mesh = holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.2 }, 48, 8);
    const scene = prepareScene(mesh);
    const rays = localRays(scene.bvh);
    const small = { candidates: 60, samples: 1500, checkSamples: 1500, maxIncidence: 70 };
    const { views, detail } = await plan(scene, options(small), { select: rays, verify: rays });
    const cameras = views.map(({ camera }) => camera);
    const rule = { ...detail.rule, sides };
    const { pieces } = displayMesh(mesh, triangleGeometry(mesh));
    const { seen } = await countCameras(pieces, cameras, rule, rays, quiet);

    const strict = visMatrix(scene.bvh, pieces.centres, cameras, rule);
    const layers = cameras.map((_, k) => seenAtLeast(strict, k + 1));
    const expected = seen.map((_, i) => layers.filter((layer) => getBit(layer, i)).length);
    expect(Buffer.compare(seen, expected)).toBe(0);
    expect(new Set(seen).size).toBeGreaterThan(3);
  });
});

describe('what the corners carry', () => {
  const { pieces } = displayMesh(icosphere(5), triangleGeometry(icosphere(5)));
  const { corners, centres } = pieces;
  const { n } = centres;

  it('keeps one missed piece among seen ones, and one seen among missed', () => {
    for (const [one, rest] of [
      [0, 4],
      [4, 0],
    ]) {
      const seen = new Uint8Array(n).fill(rest);
      seen[100] = one;
      const cover = coverOf(corners, { seen, tone: new Uint8Array(n) });
      const wrong = seen.filter((count, t) =>
        [0, 1, 2].some((k) => inTheMiddle(cover, t, k) > 0.5 !== (count === 0)),
      );
      expect(wrong.length).toBe(0);
    }
  });

  it('leaves what is the same all over the same', () => {
    const seen = new Uint8Array(n).fill(2);
    const cover = coverOf(corners, { seen, tone: new Uint8Array(n).fill(85) });
    const same = [85, 0, 128];
    expect(cover.every((value, i) => i % 4 === 3 || value === same[i % 4])).toBe(true);
  });
});

describe('how open places lie', () => {
  it('is full on a ball, less in a hole, and known at every corner', async () => {
    const of = async (mesh: Mesh) => {
      const scene = prepareScene(mesh);
      const { pieces } = displayMesh(mesh, triangleGeometry(mesh));
      const open = await openness(pieces, scene.bounds, 1e-4, localRays(scene.bvh));
      const light = lightOf(pieces.corners, open);
      return { pieces, light };
    };
    const ball = await of(icosphere(4));
    expect(Math.min(...ball.light.subarray(0, 60_000))).toBeGreaterThan(125);
    const holed = await of(holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.6 }, 48, 8));
    const { pos } = holed.pieces.centres;
    let deep = 0;
    let deepest = 127;
    for (let t = 0; t < holed.pieces.centres.n; t++) {
      const inHole = Math.hypot(pos[3 * t], pos[3 * t + 1]) < 0.31 && pos[3 * t + 2] < 0.8;
      if (!inHole || pos[3 * t + 2] < 0.1) continue;
      deep++;
      deepest = Math.min(deepest, holed.light[3 * t]);
    }
    expect(deep).toBeGreaterThan(50);
    expect(deepest).toBeLessThan(40);
    expect(Math.max(...holed.light.subarray(0, 60_000))).toBeLessThanOrEqual(127);
  }, 60_000);
});
