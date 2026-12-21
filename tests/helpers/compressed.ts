/** Meshes as compressed .glb files, by the encoders of the packages whose decoders are used. */
import { createRequire } from 'node:module';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import type { Mesh } from '../../src/core/mesh.ts';

const FLOAT = 5126;
const UINT = 5125;

/** One mesh, its positions as they are and its triangles in another order. */
export async function toMeshoptGlb(
  mesh: Mesh,
  name = 'EXT_meshopt_compression',
): Promise<Uint8Array> {
  await MeshoptEncoder.ready;
  const { positions, indices } = mesh;
  const count = positions.length / 3;
  const sources = [
    MeshoptEncoder.encodeVertexBuffer(bytesOf(positions), count, 12),
    MeshoptEncoder.encodeIndexBuffer(bytesOf(indices), indices.length, 4),
  ];
  const { bin, offsets } = join(sources);
  const view = (i: number, elements: number, stride: number, mode: string) => ({
    buffer: 1,
    byteLength: elements * stride,
    ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}),
    extensions: {
      [name]: {
        buffer: 0,
        byteOffset: offsets[i],
        byteLength: sources[i].length,
        byteStride: stride,
        count: elements,
        mode,
      },
    },
  });
  return glb(
    {
      extensionsUsed: [name],
      extensionsRequired: [name],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      accessors: [
        { bufferView: 0, componentType: FLOAT, count, type: 'VEC3' },
        { bufferView: 1, componentType: UINT, count: indices.length, type: 'SCALAR' },
      ],
      bufferViews: [view(0, count, 12, 'ATTRIBUTES'), view(1, indices.length, 4, 'TRIANGLES')],
      // The second stands for the data unpacked, and is not in the file.
      buffers: [{ byteLength: bin.length }, { byteLength: 12 * count + 4 * indices.length }],
    },
    bin,
  );
}

/** One mesh, its positions rounded to `bits` bits. */
export async function toDracoGlb(mesh: Mesh, bits = 20): Promise<Uint8Array> {
  const start = createRequire(import.meta.url)('draco3d/draco_encoder_nodejs.js');
  const draco = await start({});
  const { positions, indices } = mesh;
  const count = positions.length / 3;
  const builder = new draco.MeshBuilder();
  const made = new draco.Mesh();
  builder.AddFacesToMesh(made, indices.length / 3, indices);
  const id = builder.AddFloatAttributeToMesh(made, draco.POSITION, count, 3, positions);
  const encoder = new draco.Encoder();
  encoder.SetAttributeQuantization(draco.POSITION, bits);
  const out = new draco.DracoInt8Array();
  const length = encoder.EncodeMeshToDracoBuffer(made, out);
  const data = Uint8Array.from({ length }, (_, i) => out.GetValue(i) & 255);
  const { bin } = join([data]);
  const name = 'KHR_draco_mesh_compression';
  return glb(
    {
      extensionsUsed: [name],
      extensionsRequired: [name],
      meshes: [
        {
          primitives: [
            {
              attributes: { POSITION: 0 },
              indices: 1,
              extensions: { [name]: { bufferView: 0, attributes: { POSITION: id } } },
            },
          ],
        },
      ],
      accessors: [
        { componentType: FLOAT, count, type: 'VEC3' },
        { componentType: UINT, count: indices.length, type: 'SCALAR' },
      ],
      bufferViews: [{ buffer: 0, byteLength: length }],
      buffers: [{ byteLength: bin.length }],
    },
    bin,
  );
}

function bytesOf({ buffer, byteOffset, byteLength }: ArrayBufferView): Uint8Array {
  return new Uint8Array(buffer, byteOffset, byteLength);
}

/** One after the other, each from a multiple of four. */
function join(parts: Uint8Array[]): { bin: Uint8Array; offsets: number[] } {
  let size = 0;
  const offsets = parts.map((part) => {
    const at = size;
    size += Math.ceil(part.length / 4) * 4;
    return at;
  });
  const bin = new Uint8Array(size);
  parts.forEach((part, i) => {
    bin.set(part, offsets[i]);
  });
  return { bin, offsets };
}

function glb(document: object, bin: Uint8Array): Uint8Array {
  const scene = { scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }] };
  const json = JSON.stringify({ asset: { version: '2.0' }, ...scene, ...document });
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4));
  const out = new Uint8Array(28 + text.length + bin.length);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((word, i) => {
    view.setUint32(4 * i, word, true);
  });
  out.set(text, 20);
  view.setUint32(20 + text.length, bin.length, true);
  view.setUint32(24 + text.length, 0x004e4942, true);
  out.set(bin, 28 + text.length);
  return out;
}
