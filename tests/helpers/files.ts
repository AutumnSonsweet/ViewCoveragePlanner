/** Meshes written out in each of the formats read, for tests of the readers. */
import type { Mesh } from '../../src/core/mesh.ts';

const encode = (text: string) => new TextEncoder().encode(text);

function corners(mesh: Mesh, t: number): number[][] {
  return [0, 1, 2].map((k) => {
    const v = mesh.indices[3 * t + k] * 3;
    return [mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]];
  });
}

const triangles = (mesh: Mesh) => mesh.indices.length / 3;
const vertices = (mesh: Mesh) => mesh.positions.length / 3;

/** @param by where the mesh is moved to, in double precision */
export function toObj(mesh: Mesh, by: ArrayLike<number> = [0, 0, 0]): Uint8Array {
  const lines = ['# test', 'o shape'];
  for (let v = 0; v < vertices(mesh); v++)
    lines.push(`v ${[0, 1, 2].map((k) => mesh.positions[3 * v + k] + by[k]).join(' ')}`);
  for (let t = 0; t < triangles(mesh); t++)
    lines.push(`f ${[...mesh.indices.subarray(3 * t, 3 * t + 3)].map((i) => i + 1).join(' ')}`);
  return encode(`${lines.join('\n')}\n`);
}

export function toStlAscii(mesh: Mesh): Uint8Array {
  const lines = ['solid shape'];
  for (let t = 0; t < triangles(mesh); t++) {
    lines.push(' facet normal 0 0 0', '  outer loop');
    for (const p of corners(mesh, t)) lines.push(`   vertex ${p.join(' ')}`);
    lines.push('  endloop', ' endfacet');
  }
  lines.push('endsolid shape');
  return encode(`${lines.join('\n')}\n`);
}

export function toStlBinary(mesh: Mesh, header = 'binary'): Uint8Array {
  const bytes = new Uint8Array(84 + 50 * triangles(mesh));
  bytes.set(encode(header).subarray(0, 80));
  const view = new DataView(bytes.buffer);
  view.setUint32(80, triangles(mesh), true);
  for (let t = 0; t < triangles(mesh); t++) {
    corners(mesh, t)
      .flat()
      .forEach((value, k) => {
        view.setFloat32(84 + 50 * t + 12 + 4 * k, value, true);
      });
  }
  return bytes;
}

export function toPly(
  mesh: Mesh,
  format: 'ascii' | 'binary_little_endian' | 'binary_big_endian',
): Uint8Array {
  const header = encode(
    `${[
      'ply',
      `format ${format} 1.0`,
      'comment test',
      `element vertex ${vertices(mesh)}`,
      'property float x',
      'property float y',
      'property float z',
      'property uchar red',
      `element face ${triangles(mesh)}`,
      'property list uchar int vertex_indices',
      'end_header',
    ].join('\n')}\n`,
  );
  if (format === 'ascii') {
    const lines: string[] = [];
    for (let v = 0; v < vertices(mesh); v++)
      lines.push(`${[...mesh.positions.subarray(3 * v, 3 * v + 3)].join(' ')} 255`);
    for (let t = 0; t < triangles(mesh); t++)
      lines.push(`3 ${[...mesh.indices.subarray(3 * t, 3 * t + 3)].join(' ')}`);
    return join(header, encode(`${lines.join('\n')}\n`));
  }
  const little = format === 'binary_little_endian';
  const body = new Uint8Array(13 * vertices(mesh) + 13 * triangles(mesh));
  const view = new DataView(body.buffer);
  let at = 0;
  for (let v = 0; v < vertices(mesh); v++) {
    for (let k = 0; k < 3; k++, at += 4) view.setFloat32(at, mesh.positions[3 * v + k], little);
    view.setUint8(at++, 255);
  }
  for (let t = 0; t < triangles(mesh); t++) {
    view.setUint8(at++, 3);
    for (let k = 0; k < 3; k++, at += 4) view.setInt32(at, mesh.indices[3 * t + k], little);
  }
  return join(header, body);
}

/** The glTF document of a mesh and its one buffer. `extra` is merged into the document. */
export function gltfParts(mesh: Mesh, uri?: string, extra: Record<string, unknown> = {}) {
  const positions = new Uint8Array(mesh.positions.buffer.slice(0));
  const indices = new Uint8Array(mesh.indices.buffer.slice(0));
  const bin = join(positions, indices);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  mesh.positions.forEach((value, i) => {
    min[i % 3] = Math.min(min[i % 3], value);
    max[i % 3] = Math.max(max[i % 3], value);
  });
  const doc = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'shape' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertices(mesh), type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5125, count: mesh.indices.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.length },
      { buffer: 0, byteOffset: positions.length, byteLength: indices.length },
    ],
    buffers: [{ byteLength: bin.length, ...(uri === undefined ? {} : { uri }) }],
    ...extra,
  };
  return { doc, bin };
}

export function toGlb(mesh: Mesh, extra: Record<string, unknown> = {}): Uint8Array {
  const { doc, bin } = gltfParts(mesh, undefined, extra);
  const json = padded(encode(JSON.stringify(doc)), 0x20);
  const data = padded(bin, 0);
  const bytes = new Uint8Array(12 + 8 + json.length + 8 + data.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, json.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(json, 20);
  view.setUint32(20 + json.length, data.length, true);
  view.setUint32(24 + json.length, 0x004e4942, true);
  bytes.set(data, 28 + json.length);
  return bytes;
}

/**
 * A .glb of a mesh cut into primitives of `triangles[i]` triangles each, in order, the i-th with
 * material i of `materials`.
 */
export function toGlbWithMaterials(
  mesh: Mesh,
  triangles: number[],
  materials: Record<string, unknown>[],
): Uint8Array {
  const { doc } = gltfParts(mesh);
  const [positions, indices] = doc.accessors;
  let first = 0;
  const parts = triangles.map((count) => {
    const accessor = { ...indices, byteOffset: first * 12, count: count * 3 };
    first += count;
    return accessor;
  });
  return toGlb(mesh, {
    materials,
    accessors: [positions, ...parts],
    meshes: [
      {
        primitives: parts.map((_, i) => ({
          attributes: { POSITION: 0 },
          indices: i + 1,
          material: i,
        })),
      },
    ],
  });
}

/** A .gltf with its buffer inside it as a data URI. */
export function toGltfEmbedded(mesh: Mesh): Uint8Array {
  const { bin } = gltfParts(mesh);
  const uri = `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`;
  return encode(JSON.stringify(gltfParts(mesh, uri).doc));
}

/** A .gltf that names its buffer as a file beside it. */
export function toGltfWithFile(mesh: Mesh, uri: string): { gltf: Uint8Array; bin: Uint8Array } {
  const { doc, bin } = gltfParts(mesh, uri);
  return { gltf: encode(JSON.stringify(doc)), bin };
}

function padded(bytes: Uint8Array, fill: number): Uint8Array {
  const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(fill);
  out.set(bytes);
  return out;
}

function join(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}
