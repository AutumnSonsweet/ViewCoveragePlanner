/** Models a survey puts millions of units from zero, where single precision is too coarse. */
import { describe, expect, it } from 'vitest';
import { INITIAL, type Params, toRequest } from '../../src/app/params.ts';
import { Session } from '../../src/app/session.ts';
import { add, type Camera, cameraBasis, sub } from '../../src/core/camera.ts';
import type { Mesh, Vec3 } from '../../src/core/mesh.ts';
import { exporterOf } from '../../src/export/index.ts';
import { parseModel } from '../../src/io/model.ts';
import { rayPool } from '../../src/node/ray-pool.ts';
import { toGlb, toObj } from '../helpers/files.ts';
import { holeCylinder } from '../helpers/shapes.ts';

/** Easting, northing and height, in metres; the model is two metres across. */
const PLACE: Vec3 = [512_345.678, 4_187_654.321, 87.5];
const part = holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.2 }, 48, 6);
const encode = (text: string) => new TextEncoder().encode(text);

const numbers = (mesh: Mesh, v: number) =>
  [0, 1, 2].map((k) => mesh.positions[3 * v + k] + PLACE[k]);
const count = part.positions.length / 3;
const faces = Array.from({ length: part.indices.length / 3 }, (_, t) => [
  ...part.indices.subarray(3 * t, 3 * t + 3),
]);

function asPly(): Uint8Array {
  const vertices = Array.from({ length: count }, (_, v) => numbers(part, v).join(' '));
  return encode(
    [
      'ply',
      'format ascii 1.0',
      `element vertex ${count}`,
      ...['x', 'y', 'z'].map((axis) => `property double ${axis}`),
      `element face ${faces.length}`,
      'property list uchar int vertex_indices',
      'end_header',
      ...vertices,
      ...faces.map((face) => `3 ${face.join(' ')}`),
      '',
    ].join('\n'),
  );
}

function asStl(): Uint8Array {
  const facets = faces.map((face) =>
    [
      'facet normal 0 0 0',
      'outer loop',
      ...face.map((v) => `vertex ${numbers(part, v).join(' ')}`),
      'endloop',
      'endfacet',
    ].join('\n'),
  );
  return encode(`solid part\n${facets.join('\n')}\nendsolid part\n`);
}

describe('far from zero', () => {
  const files: [string, Uint8Array][] = [
    ['part.obj', toObj(part, PLACE)],
    ['part.ply', asPly()],
    ['part.stl', asStl()],
    ['part.glb', toGlb(part, { nodes: [{ mesh: 0, translation: PLACE }] })],
  ];
  it.each(files)('%s keeps its vertices to a millionth of its size', (name, bytes) => {
    const { mesh } = parseModel(bytes, name);
    let worst = 0;
    for (let i = 0; i < mesh.indices.length; i++) {
      const there = [0, 1, 2].map((k) => mesh.origin[k] + mesh.positions[3 * mesh.indices[i] + k]);
      const here = numbers(part, part.indices[i]);
      worst = Math.max(worst, ...sub(there, here).map(Math.abs));
    }
    expect(worst).toBeLessThan(2e-6);
  });

  it('a model near zero, or not far for its size, is left as it is', () => {
    for (const place of [0, 3]) {
      const { mesh } = parseModel(toObj(part, [place, 0, place]), 'part.obj');
      expect(mesh.origin).toEqual([0, 0, 0]);
      expect(mesh.positions[0]).toBe(Math.fround(part.positions[0] + place));
    }
  });

  it('vertices no triangle uses do not count', () => {
    const stray = encode('v 0 0 0\n');
    const rest = toObj(part, PLACE);
    const bytes = new Uint8Array([...rest, ...stray]);
    expect(parseModel(bytes, 'part.obj').mesh.origin[1]).toBeGreaterThan(4e6);
  });

  it('is planned as near zero, with the cameras in its own coordinates', async () => {
    const small: Partial<Params> = { candidates: 200, samples: 4000, checkSamples: 8000, views: 6 };
    const asked = { ...INITIAL, ...small };
    const signal = new AbortController().signal;
    const planned = async (place: Vec3, given?: Camera[]) => {
      const bytes = toObj(part, place);
      const session = new Session(bytes, 'part.obj', () => null, rayPool, true);
      const request = toRequest(asked, session.info.radius);
      const evaluate = { command: 'evaluate', goal: { kind: 'evaluate', compare: false } } as const;
      const job = given ? { request: { ...request, ...evaluate }, given } : { request };
      const outcome = await session.plan({ ...job, drawn: 'opaque' }, signal);
      session.close();
      return outcome;
    };
    const near = await planned([0, 0, 0]);
    const far = await planned(PLACE);
    expect(far.views).toHaveLength(near.views.length);
    const off = far.views.map(({ position, target }, i) => {
      const there = near.views[i];
      return [
        ...sub(position, add(there.position, PLACE)),
        ...sub(target, add(there.target, PLACE)),
      ].map(Math.abs);
    });
    // Metres: a hundredth of a millimetre, where single precision has steps of half a metre.
    expect(Math.max(...off.flat())).toBeLessThan(1e-5);
    const shares = [near, far].map(({ document }) => document.result.coverage.exterior.coverage);
    expect(Math.abs(shares[0] - shares[1])).toBeLessThan(0.002);
    sub(far.document.model.center, add(near.document.model.center, PLACE)).forEach((d) => {
      expect(Math.abs(d)).toBeLessThan(2e-6);
    });
    expect(far.document.settings.aim).toEqual(far.document.model.center);
    const region = Object.values(far.causes)[0].region.center;
    expect(Math.hypot(...sub(region, far.document.model.center))).toBeLessThan(2);

    // Its own cameras given back score the same.
    const scored = await planned(PLACE, far.views);
    expect(scored.document.result.coverage.exterior).toEqual(far.document.result.coverage.exterior);

    // And a format that has the camera's pose the other way round leads back to its place.
    const [images] = (exporterOf('colmap') as NonNullable<ReturnType<typeof exporterOf>>)
      .write({
        views: far.views.map((camera, i) => ({ name: `${i}.png`, camera })),
        width: 1024,
        height: 1024,
        format: 'obj',
        up: 'y',
        sphere: { center: PLACE, radius: 1.5 },
      })
      .filter(({ path }) => path.endsWith('images.txt'));
    const lines = images.text.split('\n').filter((line) => /^\d+ .*\.png$/.test(line));
    far.views.forEach((camera, i) => {
      const t = lines[i].split(' ').slice(5, 8).map(Number);
      const { right, up, forward } = cameraBasis(camera);
      const place = [0, 1, 2].map((k) => -(right[k] * t[0] - up[k] * t[1] + forward[k] * t[2]));
      for (const d of sub(place, camera.position)) expect(Math.abs(d)).toBeLessThan(1e-6);
    });
  });
});
