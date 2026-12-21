/** Reading model files: every format, and every way a file can be wrong. */

import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { describe, expect, it } from 'vitest';
import { type Mesh, triangleGeometry } from '../../src/core/mesh.ts';
import { ModelError, parseModel } from '../../src/io/model.ts';
import {
  gltfParts,
  toGlb,
  toGltfEmbedded,
  toGltfWithFile,
  toObj,
  toPly,
  toStlAscii,
  toStlBinary,
} from '../helpers/files.ts';
import { box, icosphere } from '../helpers/shapes.ts';

const encode = (text: string) => new TextEncoder().encode(text);
const sphere = icosphere(2);
const sphereArea = triangleGeometry(sphere).totalArea;
const area = (mesh: Mesh) => triangleGeometry(mesh).totalArea;

/** The error code a file is turned away with. */
function codeOf(bytes: Uint8Array, name: string, external?: Parameters<typeof parseModel>[2]) {
  try {
    parseModel(bytes, name, external);
  } catch (error) {
    if (error instanceof ModelError) return error.code;
    throw error;
  }
  return 'read';
}

/** The area of the triangles in a three.js geometry. */
function threeArea(geometry: {
  getAttribute(name: string): { array: ArrayLike<number>; count: number };
  getIndex(): { array: ArrayLike<number> } | null;
}): number {
  const p = geometry.getAttribute('position').array;
  const count = geometry.getAttribute('position').count;
  const index = geometry.getIndex()?.array ?? Array.from({ length: count }, (_, i) => i);
  let sum = 0;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    sum +=
      Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) /
      2;
  }
  return sum;
}

const buffer = (bytes: Uint8Array) =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

describe('formats', () => {
  const files: [string, Uint8Array, string][] = [
    ['shape.obj', toObj(sphere), 'obj'],
    ['shape.stl', toStlAscii(sphere), 'stl'],
    ['binary.stl', toStlBinary(sphere), 'stl'],
    ['shape.ply', toPly(sphere, 'ascii'), 'ply'],
    ['little.ply', toPly(sphere, 'binary_little_endian'), 'ply'],
    ['big.ply', toPly(sphere, 'binary_big_endian'), 'ply'],
    ['shape.glb', toGlb(sphere), 'glb'],
    ['shape.gltf', toGltfEmbedded(sphere), 'gltf'],
  ];

  it.each(files)('%s reads as the mesh written', (name, bytes, format) => {
    const model = parseModel(bytes, name);
    expect(model.format).toBe(format);
    expect(model.notes).toEqual([]);
    expect(model.mesh.indices.length).toBe(sphere.indices.length);
    expect(area(model.mesh)).toBeCloseTo(sphereArea, 5);
    expect(model.units).toBe(format === 'glb' || format === 'gltf' ? 'm' : null);
  });

  it('three.js reads the same files to the same area', async () => {
    const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
    const obj = new OBJLoader().parse(text(toObj(sphere))).children[0] as unknown as {
      geometry: Parameters<typeof threeArea>[0];
    };
    expect(threeArea(obj.geometry)).toBeCloseTo(sphereArea, 5);
    for (const stl of [toStlAscii(sphere), toStlBinary(sphere)])
      expect(threeArea(new STLLoader().parse(buffer(stl)))).toBeCloseTo(sphereArea, 5);
    for (const format of ['ascii', 'binary_little_endian', 'binary_big_endian'] as const)
      expect(threeArea(new PLYLoader().parse(buffer(toPly(sphere, format))))).toBeCloseTo(
        sphereArea,
        5,
      );
    const gltf = await new GLTFLoader().parseAsync(buffer(toGlb(sphere)), '');
    const child = gltf.scene.children[0] as unknown as {
      geometry: Parameters<typeof threeArea>[0];
    };
    expect(threeArea(child.geometry)).toBeCloseTo(sphereArea, 5);
  });

  it('OBJ: polygons, negative indices, texture and normal indices, other lines', () => {
    const text = [
      'mtllib shape.mtl',
      'v 0 0 0',
      'v 1 0 0',
      'v 1 1 0',
      'v 0 1 0',
      'vt 0 0',
      'vn 0 0 1',
      'usemtl red',
      'f 1/1/1 2/1/1 3/1/1 4/1/1',
      '  f -4//1 -3//1 -2//1',
      'l 1 2',
    ].join('\r\n');
    const model = parseModel(encode(text), 'quad.obj');
    expect(model.mesh.indices.length / 3).toBe(3);
    expect(area(model.mesh)).toBeCloseTo(1.5);
  });

  it('OBJ: faces naming vertices that are not there are left out and counted', () => {
    const model = parseModel(encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\nf 1 2 9\n'), 'a.obj');
    expect(model.mesh.indices.length / 3).toBe(1);
    expect(model.notes).toEqual([{ code: 'bad-indices', faces: 1 }]);
  });

  it('STL: a binary file whose header begins with "solid"', () => {
    const model = parseModel(toStlBinary(sphere, 'solid exported by a tool'), 'shape.stl');
    expect(model.mesh.indices.length).toBe(sphere.indices.length);
  });

  it('glTF: node transforms, a mirrored node wound back, a file beside it', () => {
    const cube = box(1);
    const moved = gltfParts(cube, undefined, {
      nodes: [{ mesh: 0, translation: [10, 0, 0], scale: [2, 2, -2] }],
    });
    const { gltf, bin } = toGltfWithFile(cube, 'data%20file.bin');
    const doc = JSON.parse(new TextDecoder().decode(gltf));
    doc.nodes = moved.doc.nodes;
    const model = parseModel(encode(JSON.stringify(doc)), 'cube.gltf', (uri) =>
      uri === 'data file.bin' ? bin : null,
    );
    expect(area(model.mesh)).toBeCloseTo(24);
    const [middle] = model.mesh.origin;
    const xs = [...model.mesh.positions].filter((_, i) => i % 3 === 0).map((x) => x + middle);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([9, 11]);
    // Still wound outwards: the volume enclosed is positive.
    const p = model.mesh.positions;
    let volume = 0;
    for (let t = 0; t < model.mesh.indices.length; t += 3) {
      const [a, b, c] = [...model.mesh.indices.subarray(t, t + 3)].map((i) => [
        p[3 * i] + middle - 10,
        p[3 * i + 1],
        p[3 * i + 2],
      ]);
      volume +=
        (a[0] * (b[1] * c[2] - b[2] * c[1]) +
          a[1] * (b[2] * c[0] - b[0] * c[2]) +
          a[2] * (b[0] * c[1] - b[1] * c[0])) /
        6;
    }
    expect(volume).toBeCloseTo(8);
  });

  it('glTF: points and lines are passed over, see-through materials counted', () => {
    const cube = box(1);
    const { doc, bin } = gltfParts(cube);
    const withLines = {
      ...doc,
      materials: [{ alphaMode: 'BLEND' }],
      meshes: [
        {
          primitives: [
            { attributes: { POSITION: 0 }, indices: 1, material: 0 },
            { attributes: { POSITION: 0 }, mode: 1 },
          ],
        },
      ],
      buffers: [
        {
          byteLength: bin.length,
          uri: `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`,
        },
      ],
    };
    const model = parseModel(encode(JSON.stringify(withLines)), 'cube.gltf');
    expect(model.mesh.indices.length / 3).toBe(12);
    expect(model.notes).toEqual([{ code: 'non-triangles', primitives: 1 }]);
    expect(model.mesh.transparent).toEqual(new Uint8Array(12).fill(1));
  });

  it('glTF: which materials are seen through, triangle by triangle', () => {
    const cube = box(1);
    const { doc, bin } = gltfParts(cube);
    const glass = { extensions: { KHR_materials_transmission: { transmissionFactor: 1 } } };
    const materials = [
      {},
      { alphaMode: 'OPAQUE' },
      { alphaMode: 'MASK' },
      { alphaMode: 'BLEND' },
      glass,
      { extensions: { KHR_materials_transmission: { transmissionFactor: 0 } } },
      { extensions: { KHR_materials_transmission: null } },
      null,
    ];
    const seen = (material: number | undefined) => {
      const one = {
        ...doc,
        materials,
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material }] }],
        buffers: [
          {
            byteLength: bin.length,
            uri: `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`,
          },
        ],
      };
      return parseModel(encode(JSON.stringify(one)), 'cube.gltf').mesh.transparent !== undefined;
    };
    expect([undefined, 0, 1, 2, 3, 4, 5, 6, 7, 99].map(seen)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('the extension and the content', () => {
  it.each([
    ['binary STL named .obj', toStlBinary(sphere), 'shape.obj', 'stl'],
    ['GLB named .stl', toGlb(sphere), 'shape.stl', 'glb'],
    ['PLY named .glb', toPly(sphere, 'binary_little_endian'), 'shape.glb', 'ply'],
    ['OBJ named .ply', toObj(sphere), 'shape.ply', 'obj'],
    ['glTF named .obj', toGltfEmbedded(sphere), 'shape.obj', 'gltf'],
  ])('%s is read as what it is, with a note', (_, bytes, name, format) => {
    const model = parseModel(bytes, name);
    expect(model.format).toBe(format);
    expect(model.notes).toEqual([
      { code: 'extension-mismatch', extension: name.split('.')[1], format },
    ]);
    expect(area(model.mesh)).toBeCloseTo(sphereArea, 5);
  });

  it('an upper-case extension, and none at all', () => {
    expect(parseModel(toObj(sphere), 'SHAPE.OBJ').notes).toEqual([]);
    expect(parseModel(toGlb(sphere), 'shape').format).toBe('glb');
  });
});

describe('files that cannot be read', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

  it.each([
    ['an empty file', new Uint8Array(0), 'shape.obj', 'empty'],
    ['a picture', png, 'picture.png', 'unknown-format'],
    ['a picture named .glb', png, 'shape.glb', 'not-that-format'],
    ['text with no extension', encode('hello\n'), 'README', 'unknown-format'],
    ['an FBX', encode('Kaydara FBX Binary  \0'), 'shape.fbx', 'unknown-format'],
    ['prose named .obj', encode('not a model at all\n'), 'shape.obj', 'no-triangles'],
    ['vertices and no faces', encode('v 0 0 0\nv 1 0 0\nv 0 1 0\n'), 'cloud.obj', 'no-triangles'],
    ['a binary STL cut short', toStlBinary(sphere).subarray(0, 1000), 'shape.stl', 'truncated'],
    [
      'a binary PLY cut short',
      toPly(sphere, 'binary_little_endian').subarray(0, 600),
      'a.ply',
      'truncated',
    ],
    ['an ASCII PLY cut short', toPly(sphere, 'ascii').subarray(0, 600), 'a.ply', 'truncated'],
    ['a GLB cut short', toGlb(sphere).subarray(0, 900), 'shape.glb', 'truncated'],
    ['a GLB of twelve bytes', toGlb(sphere).subarray(0, 12), 'shape.glb', 'truncated'],
    ['glTF 1.0', encode('{"asset":{"version":"1.0"},"meshes":{}}'), 'old.gltf', 'unsupported'],
    ['a PLY with no end to its header', encode('ply\nformat ascii 1.0\n'), 'a.ply', 'truncated'],
  ])('%s', (_, bytes, name, code) => {
    expect(codeOf(bytes, name)).toBe(code);
  });

  it('glTF: a node under many parents is read once, however many ways lead to it', () => {
    const { doc, bin } = gltfParts(box(1));
    const uri = `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`;
    // Forty levels, each naming the next twice: a million million paths to one mesh.
    const nodes: object[] = Array.from({ length: 40 }, (_, i) => ({ children: [i + 1, i + 1] }));
    nodes.push({ mesh: 0 });
    const dag = { ...doc, nodes, buffers: [{ byteLength: bin.length, uri }] };
    const model = parseModel(encode(JSON.stringify(dag)), 'dag.gltf');
    expect(model.mesh.indices.length / 3).toBe(12);
    const deep = {
      ...dag,
      nodes: Array.from({ length: 5000 }, (_, i) =>
        i < 4999 ? { children: [i + 1] } : { mesh: 0 },
      ),
    };
    expect(codeOf(encode(JSON.stringify(deep)), 'deep.gltf')).toBe('malformed');
  });

  it('glTF: counts with no data behind them, and fields of the wrong kind', () => {
    const { doc, bin } = gltfParts(box(1));
    const uri = `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`;
    const empty = structuredClone({ ...doc, buffers: [{ byteLength: bin.length, uri }] });
    empty.accessors[0] = { componentType: 5126, count: 3_000_000, type: 'VEC3' } as never;
    expect(codeOf(encode(JSON.stringify(empty)), 'a.gltf')).toBe('malformed');
    for (const broken of [
      { scenes: [{ nodes: 3 }] },
      { nodes: 7 },
      { meshes: [{ primitives: 1 }] },
    ]) {
      const bytes = encode(
        JSON.stringify({ ...doc, buffers: [{ byteLength: bin.length, uri }], ...broken }),
      );
      try {
        parseModel(bytes, 'a.gltf');
      } catch (error) {
        // Whatever the reader tripped on, none of its own words reach the message.
        expect(error).toBeInstanceOf(ModelError);
        expect((error as ModelError).message).not.toMatch(/iterable|function|undefined/);
      }
    }
  });

  it('STL in text that stops early, and PLY vertices with no place', () => {
    const cut = toStlAscii(sphere);
    const model = parseModel(cut.subarray(0, Math.floor(cut.length / 2)), 'cut.stl');
    expect(model.notes).toEqual([{ code: 'incomplete' }]);
    expect(model.mesh.positions.length % 9).toBe(0);
    expect(model.mesh.indices.length).toBeLessThan(sphere.indices.length);
    const ply = new TextDecoder()
      .decode(toPly(box(1), 'ascii'))
      .replace('property float x', 'property float u');
    expect(() => parseModel(encode(ply), 'a.ply')).toThrow('malformed: PLY vertex without x y z');
  });

  it('glTF with compressed meshes', () => {
    for (const name of ['KHR_draco_mesh_compression', 'EXT_meshopt_compression']) {
      const bytes = toGlb(sphere, { extensionsRequired: [name], extensionsUsed: [name] });
      expect(() => parseModel(bytes, 'shape.glb')).toThrow(`unsupported: ${name}`);
    }
  });

  it('glTF whose buffer file is missing', () => {
    const { gltf, bin } = toGltfWithFile(sphere, 'shape.bin');
    expect(codeOf(gltf, 'shape.gltf')).toBe('missing-file');
    expect(codeOf(gltf, 'shape.gltf', () => null)).toBe('missing-file');
    expect(codeOf(gltf, 'shape.gltf', () => bin.subarray(0, 100))).toBe('truncated');
    expect(codeOf(gltf, 'shape.gltf', () => bin)).toBe('read');
  });

  it('glTF with counts its buffer cannot hold, or indices out of range', () => {
    const { doc, bin } = gltfParts(sphere);
    const uri = `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`;
    const withBuffer = { ...doc, buffers: [{ byteLength: bin.length, uri }] };
    const huge = structuredClone(withBuffer);
    huge.accessors[0].count = 4e9;
    expect(codeOf(encode(JSON.stringify(huge)), 'a.gltf')).toBe('truncated');
    const few = structuredClone(withBuffer);
    few.accessors[0].count -= 1;
    const model = parseModel(encode(JSON.stringify(few)), 'a.gltf');
    expect(model.notes[0]).toMatchObject({ code: 'bad-indices' });
    const cyclic = { ...withBuffer, nodes: [{ mesh: 0, children: [0] }] };
    expect(parseModel(encode(JSON.stringify(cyclic)), 'a.gltf').mesh.indices.length).toBe(
      sphere.indices.length,
    );
  });

  it('JSON that is not glTF, and bytes that are nothing', () => {
    expect(codeOf(encode('{"hello": 1}'), 'a.gltf')).not.toBe('read');
    expect(codeOf(encode('{"asset":{"version":"2.0"}'), 'a.gltf')).not.toBe('read');
    const noise = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919 + 13) & 255);
    for (const name of ['a.obj', 'a.stl', 'a.ply', 'a.glb', 'a.gltf', 'a.bin'])
      expect(codeOf(noise, name)).not.toBe('read');
  });

  it('a PLY that states far more elements than it has', () => {
    const header =
      'ply\nformat binary_little_endian 1.0\nelement vertex 4000000000\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n';
    expect(codeOf(encode(header), 'a.ply')).toBe('truncated');
  });
});
