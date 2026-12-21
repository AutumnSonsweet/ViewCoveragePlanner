/** Compressed glTF: the same surface as what was compressed, and plain words for broken data. */
import { describe, expect, it } from 'vitest';
import { triangleGeometry } from '../../src/core/mesh.ts';
import { decodersFor } from '../../src/io/decoders.ts';
import { parseModel } from '../../src/io/model.ts';
import { dracoWasm } from '../../src/node/draco-wasm.ts';
import { toDracoGlb, toMeshoptGlb } from '../helpers/compressed.ts';
import { toGlb } from '../helpers/files.ts';
import { holeCylinder } from '../helpers/shapes.ts';

const mesh = holeCylinder({ R: 1, H: 2, r: 0.3, h: 1.2 }, 48, 6);
const read = async (bytes: Uint8Array) =>
  parseModel(bytes, 'part.glb', undefined, await decodersFor(bytes, dracoWasm)).mesh;

/** The triangles by their corners, each from its least corner on, in order. */
function surface({ positions, indices }: typeof mesh, digits: number): string[] {
  const out: string[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) =>
      [0, 1, 2].map((a) => (positions[3 * indices[t + k] + a] + 0).toFixed(digits)).join(),
    );
    const first = corners.indexOf([...corners].sort()[0]);
    out.push([0, 1, 2].map((k) => corners[(first + k) % 3]).join(' '));
  }
  return out.sort();
}

describe('compressed glTF', () => {
  it.each(['EXT_meshopt_compression', 'KHR_meshopt_compression'])('%s', async (name) => {
    expect(surface(await read(await toMeshoptGlb(mesh, name)), 6)).toEqual(surface(mesh, 6));
  });

  it('KHR_draco_mesh_compression', async () => {
    const unpacked = await read(await toDracoGlb(mesh));
    const [a, b] = [unpacked, mesh].map((m) => triangleGeometry(m));
    expect(Math.abs(a.totalArea / b.totalArea - 1)).toBeLessThan(1e-5);
    // The encoder leaves out triangles without area.
    const real = ({ areas }: typeof a) => areas.filter((area) => area > 1e-12).length;
    expect(real(a)).toBe(real(b));
  });

  it('loads nothing for a file without compression', async () => {
    const unused = () => Promise.reject(new Error('loaded'));
    expect(await decodersFor(toGlb(mesh), unused)).toEqual({});
    expect(await decodersFor(new Uint8Array([1, 2, 3]), unused)).toEqual({});
  });

  it('says so when the data is broken, or the decoder is not there', async () => {
    for (const bytes of [await toMeshoptGlb(mesh), await toDracoGlb(mesh)]) {
      expect(() => parseModel(bytes, 'part.glb')).toThrow(
        expect.objectContaining({ code: 'unsupported' }),
      );
      const broken = bytes.slice();
      broken.fill(255, broken.length - 400, broken.length - 100);
      const start = new DataView(broken.buffer).getUint32(12, true) + 28;
      broken.fill(255, start, start + 40);
      await expect(read(broken)).rejects.toMatchObject({ code: 'malformed' });
    }
  });
});
