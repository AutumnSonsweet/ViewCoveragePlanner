/**
 * glTF 2.0, as .glb or as .gltf with its buffers: the triangles of the default scene, each node's
 * mesh moved to where the scene puts it. Materials, textures, skins and animation are not read.
 */
import {
  applyMatrix4,
  type Mesh,
  mergeMeshes,
  meshAt,
  originFor,
  type Placed,
} from '../core/mesh.ts';
import { MAX_TRIANGLES } from '../core/sampling.ts';
import { guarded, type ImportNote, ModelError, validTriangles } from './common.ts';
import type { Decoders, DracoMesh } from './decoders.ts';

/** Reads a file a .gltf names, or returns `null` when it is not there. */
export type ExternalFile = (uri: string) => Uint8Array | null;

/** The parts of a glTF document that are read. */
interface Doc {
  asset?: { version?: string };
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: Node[];
  meshes?: { name?: string; primitives?: Primitive[] }[];
  materials?: Material[];
  accessors?: Accessor[];
  bufferViews?: BufferView[];
  buffers?: { uri?: string; byteLength?: number }[];
  images?: { uri?: string }[];
}
interface Node {
  name?: string;
  mesh?: number;
  skin?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extensions?: Record<string, unknown>;
}
interface Primitive {
  attributes?: { POSITION?: number };
  indices?: number;
  mode?: number;
  material?: number;
  targets?: unknown[];
  extensions?: Record<string, unknown>;
}
interface Material {
  alphaMode?: string;
  extensions?: { KHR_materials_transmission?: { transmissionFactor?: number } };
}
interface Accessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
  sparse?: {
    count: number;
    indices: { bufferView: number; byteOffset?: number; componentType: number };
    values: { bufferView: number; byteOffset?: number };
  };
}
interface BufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  extensions?: Record<string, unknown>;
}
/** What the extensions say of the data they compress. */
interface MeshoptView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride: number;
  count: number;
  mode: string;
  filter?: string;
}
interface DracoPrimitive {
  bufferView: number;
  attributes?: { POSITION?: number };
}

/** The compression read, with the decoders of decoders.ts. */
export const DRACO = 'KHR_draco_mesh_compression';
export const MESHOPT = ['EXT_meshopt_compression', 'KHR_meshopt_compression'];
/** A buffer view unpacks to no more than this; a file that says otherwise is broken. */
const MAX_UNPACKED = 2 ** 30;
const GLB_JSON = 0x4e4f534a;
const GLB_BIN = 0x004e4942;
const TRIANGLES = 4;
const TRIANGLE_STRIP = 5;
const TRIANGLE_FAN = 6;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function looksLikeGltfJson(bytes: Uint8Array): boolean {
  let i = bytes[0] === 0xef ? 3 : 0;
  while (i < bytes.length && bytes[i] <= 32) i++;
  if (bytes[i] !== 123 /* { */) return false;
  // "asset" is the one property every glTF has; it may come anywhere.
  const key = [34, 97, 115, 115, 101, 116, 34];
  for (let at = bytes.indexOf(34, i); at >= 0; at = bytes.indexOf(34, at + 1)) {
    if (key.every((code, k) => bytes[at + k] === code)) return true;
  }
  return false;
}

/** The compression a file uses; none when it cannot be read, which reading it will tell. */
export function compressionIn(bytes: Uint8Array): string[] {
  try {
    const glb = String.fromCharCode(...bytes.subarray(0, 4)) === 'glTF';
    if (!glb && !looksLikeGltfJson(bytes)) return [];
    const used = (glb ? chunksOf(bytes).doc : parseJson(bytes)).extensionsUsed ?? [];
    return [DRACO, ...MESHOPT].filter((name) => used.includes(name));
  } catch {
    return [];
  }
}

/** The document of a .glb and the buffer beside it. */
function chunksOf(bytes: Uint8Array): { doc: Doc; bin: Uint8Array | null } {
  return guarded(() => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const version = view.getUint32(4, true);
    if (version !== 2) throw new ModelError('unsupported', `glTF ${version}`);
    // The header gives the length of the whole file.
    if (view.getUint32(8, true) > bytes.length) throw new ModelError('truncated');
    let json: Uint8Array | null = null;
    let bin: Uint8Array | null = null;
    for (let at = 12; at < bytes.length; ) {
      const length = view.getUint32(at, true);
      const type = view.getUint32(at + 4, true);
      if (at + 8 + length > bytes.length) throw new ModelError('truncated');
      const chunk = bytes.subarray(at + 8, at + 8 + length);
      if (type === GLB_JSON) json ??= chunk;
      else if (type === GLB_BIN) bin ??= chunk;
      at += 8 + length + ((4 - (length % 4)) % 4);
    }
    if (!json) throw new ModelError('malformed', 'GLB without JSON');
    return { doc: parseJson(json), bin };
  });
}

export function parseGlb(
  bytes: Uint8Array,
  notes: ImportNote[],
  external?: ExternalFile,
  decoders?: Decoders,
): Mesh {
  const { doc, bin } = chunksOf(bytes);
  return extract(doc, bin, notes, external, decoders);
}

export function parseGltfJson(
  bytes: Uint8Array,
  notes: ImportNote[],
  external?: ExternalFile,
  decoders?: Decoders,
): Mesh {
  return extract(parseJson(bytes), null, notes, external, decoders);
}

/** The pictures a glTF takes from files of their own, by the names it has for them. */
export function imageFiles(bytes: Uint8Array): string[] {
  const { images } = looksLikeGltfJson(bytes) ? parseJson(bytes) : chunksOf(bytes).doc;
  const named = (images ?? []).flatMap(({ uri }) =>
    typeof uri === 'string' && !uri.startsWith('data:') ? [uri] : [],
  );
  return [...new Set(named)].map((uri) => {
    try {
      return decodeURIComponent(uri);
    } catch {
      return uri;
    }
  });
}

function parseJson(bytes: Uint8Array): Doc {
  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ModelError('malformed', 'glTF JSON');
  }
  if (typeof doc !== 'object' || doc === null) throw new ModelError('malformed', 'glTF JSON');
  return doc as Doc;
}

function extract(
  doc: Doc,
  bin: Uint8Array | null,
  notes: ImportNote[],
  external?: ExternalFile,
  decoders: Decoders = {},
): Mesh {
  if (doc.asset?.version && !doc.asset.version.startsWith('2')) {
    throw new ModelError('unsupported', `glTF ${doc.asset.version}`);
  }
  const undecoded = [...(decoders.draco ? [] : [DRACO]), ...(decoders.meshopt ? [] : MESHOPT)].find(
    (name) => doc.extensionsRequired?.includes(name),
  );
  if (undecoded) throw new ModelError('unsupported', undecoded);

  const buffers = new Map<number, Uint8Array>();
  const buffer = (index: number): Uint8Array => {
    let data = buffers.get(index);
    if (!data) {
      const uri = doc.buffers?.[index]?.uri;
      if (uri === undefined) {
        // The buffer of a .glb; without one, a placeholder for data only a decoder would give.
        if (index !== 0 || !bin) throw new ModelError('unsupported', 'EXT_meshopt_compression');
        data = bin;
      } else if (uri.startsWith('data:')) data = decodeDataUri(uri);
      else {
        const name = decodeURIComponent(uri);
        const file = external?.(name);
        if (!file) throw new ModelError('missing-file', name);
        data = file;
      }
      buffers.set(index, data);
    }
    return data;
  };

  const unpacked = new Map<number, Uint8Array>();
  /** The bytes of a buffer view, unpacked if they are compressed. */
  const viewBytes = (index: number): { data: Uint8Array; stride?: number } => {
    const view = doc.bufferViews?.[index];
    if (!view) throw new ModelError('malformed', `bufferView ${index}`);
    const part = ({ buffer: from, byteOffset: at = 0, byteLength }: BufferView | MeshoptView) => {
      const data = buffer(from);
      if (at + byteLength > data.length) throw new ModelError('truncated');
      return data.subarray(at, at + byteLength);
    };
    const name = MESHOPT.find((each) => view.extensions?.[each]);
    if (!name || !decoders.meshopt) return { data: part(view), stride: view.byteStride };
    const packed = view.extensions?.[name] as MeshoptView;
    const { count, byteStride: stride, mode, filter } = packed;
    let data = unpacked.get(index);
    if (!data) {
      if (!(count >= 0 && stride > 0 && count * stride <= MAX_UNPACKED))
        throw new ModelError('malformed', name);
      data = new Uint8Array(count * stride);
      try {
        decoders.meshopt(data, count, stride, part(packed), mode, filter);
      } catch (error) {
        if (error instanceof ModelError) throw error;
        throw new ModelError('malformed', name);
      }
      unpacked.set(index, data);
    }
    return { data, stride };
  };

  /** The mesh of a primitive that Draco holds: its accessors then have no data of their own. */
  const dracoMesh = ({ extensions }: Primitive): [DracoMesh, DracoPrimitive] | null => {
    const packed = extensions?.[DRACO] as DracoPrimitive | undefined;
    if (!packed || !decoders.draco) return null;
    const { data } = viewBytes(packed.bufferView);
    try {
      return [decoders.draco(data), packed];
    } catch {
      throw new ModelError('malformed', DRACO);
    }
  };
  const dracoPositions = ([mesh, packed]: [DracoMesh, DracoPrimitive], accessor: number) => {
    const found = mesh.attribute(packed.attributes?.POSITION ?? -1);
    if (found?.size !== 3) throw new ModelError('malformed', DRACO);
    const { componentType, normalized } = doc.accessors?.[accessor] ?? {};
    const scale = (normalized && READERS[componentType ?? 0]?.normalize) || 1;
    return scale === 1 ? found.values : found.values.map((v) => Math.max(v * scale, -1));
  };

  /** The values of an accessor, as numbers. */
  const read = (index: number): Float64Array => {
    const accessor = doc.accessors?.[index];
    if (!accessor) throw new ModelError('malformed', `accessor ${index}`);
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }[
      accessor.type
    ];
    const reader = READERS[accessor.componentType];
    if (!width || !reader || !Number.isSafeInteger(accessor.count) || accessor.count < 0) {
      throw new ModelError('malformed', `accessor ${index}`);
    }
    /** The bytes of a buffer view from an offset on, and the step from one element to the next. */
    const bytesOf = (viewIndex: number, offset = 0, elementSize: number) => {
      const { data, stride } = viewBytes(viewIndex);
      const from = Math.min(offset, data.length);
      return {
        view: new DataView(data.buffer, data.byteOffset + from, data.length - from),
        stride: stride || elementSize,
      };
    };
    // Checked before anything is allocated: a count the buffer cannot hold is not in the file.
    const source =
      accessor.bufferView === undefined
        ? null
        : bytesOf(accessor.bufferView, accessor.byteOffset, width * reader.size);
    if (
      source &&
      accessor.count > 0 &&
      (accessor.count - 1) * source.stride + width * reader.size > source.view.byteLength
    ) {
      throw new ModelError('truncated');
    }
    // With no buffer view and nothing sparse to fill it, an accessor is all zeros: a count in
    // the file with no data behind it.
    if (!source && !accessor.sparse) throw new ModelError('malformed', `accessor ${index}`);
    if (!source && accessor.count > MAX_UNBACKED)
      throw new ModelError('malformed', `accessor ${index}`);
    const out = new Float64Array(accessor.count * width);
    const scale = accessor.normalized ? reader.normalize : 1;
    if (source) {
      for (let i = 0; i < accessor.count; i++) {
        for (let k = 0; k < width; k++) {
          const value = reader.read(source.view, i * source.stride + k * reader.size);
          out[i * width + k] = scale === 1 ? value : Math.max(value * scale, -1);
        }
      }
    }
    const sparse = accessor.sparse;
    if (sparse) {
      const indexReader = READERS[sparse.indices.componentType];
      if (!indexReader) throw new ModelError('malformed', `accessor ${index}`);
      const where = bytesOf(sparse.indices.bufferView, sparse.indices.byteOffset, indexReader.size);
      const what = bytesOf(sparse.values.bufferView, sparse.values.byteOffset, width * reader.size);
      for (let i = 0; i < sparse.count; i++) {
        const target = indexReader.read(where.view, i * indexReader.size);
        if (target >= accessor.count) throw new ModelError('malformed', `accessor ${index}`);
        for (let k = 0; k < width; k++) {
          const value = reader.read(what.view, i * width * reader.size + k * reader.size);
          out[target * width + k] = scale === 1 ? value : Math.max(value * scale, -1);
        }
      }
    }
    return out;
  };

  /** Each node with a mesh, and what that is made of: in full precision until all is known. */
  const parts: { name: string; primitives: (Placed & { transparent: boolean })[] }[] = [];
  let nonTriangles = 0;
  let restPose = 0;
  let instancing = false;
  let triangles = 0;
  const entered = new Set<number>();
  const visit = (index: number, parent: number[], depth: number) => {
    const node = doc.nodes?.[index];
    // The nodes are a tree: one that is reached a second time, by a loop or by a second
    // parent, is not entered again, or a few nodes could stand for any number of visits.
    if (!node || entered.has(index)) return;
    if (depth > MAX_DEPTH) throw new ModelError('malformed', 'node hierarchy too deep');
    entered.add(index);
    const world = multiply(
      parent,
      node.matrix ?? compose(node.translation, node.rotation, node.scale),
    );
    const mesh = node.mesh === undefined ? undefined : doc.meshes?.[node.mesh];
    if (mesh) {
      if (node.extensions?.EXT_mesh_gpu_instancing) instancing = true;
      const primitives: (typeof parts)[number]['primitives'] = [];
      let moved = node.skin !== undefined;
      for (const primitive of mesh.primitives ?? []) {
        const mode = primitive.mode ?? TRIANGLES;
        if (mode !== TRIANGLES && mode !== TRIANGLE_STRIP && mode !== TRIANGLE_FAN) {
          nonTriangles++;
          continue;
        }
        if (primitive.attributes?.POSITION === undefined) continue;
        const draco = dracoMesh(primitive);
        const positions = draco
          ? Float64Array.from(dracoPositions(draco, primitive.attributes.POSITION))
          : read(primitive.attributes.POSITION);
        const count = positions.length / 3;
        const listed =
          draco?.[0].indices ??
          (primitive.indices === undefined
            ? Uint32Array.from({ length: count }, (_, i) => i)
            : Uint32Array.from(read(primitive.indices)));
        // Draco gives strips as separate triangles.
        const triples = draco ? listed : asTriangles(listed, mode);
        const indices = validTriangles(triples, count, notes);
        applyMatrix4(positions, world);
        // A mirroring transform turns every triangle inside out: wind them back.
        if (determinant(world) < 0)
          for (let i = 0; i < indices.length; i += 3)
            [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
        const material =
          primitive.material === undefined ? undefined : doc.materials?.[primitive.material];
        primitives.push({ positions, indices, transparent: seeThrough(material) });
        // Told as soon as it is known, not after everything has been read into memory.
        triangles += indices.length / 3;
        if (triangles > MAX_TRIANGLES)
          throw new ModelError('too-many-triangles', `${MAX_TRIANGLES}+`);
        if (primitive.targets?.length) moved = true;
      }
      if (primitives.length > 0) {
        parts.push({ name: node.name ?? mesh.name ?? `mesh${node.mesh}`, primitives });
        if (moved) restPose++;
      }
    }
    for (const child of node.children ?? []) visit(child, world, depth + 1);
  };
  guarded(() => {
    for (const root of rootNodes(doc)) visit(root, IDENTITY, 0);
  });
  if (nonTriangles > 0) notes.push({ code: 'non-triangles', primitives: nonTriangles });
  if (restPose > 0) notes.push({ code: 'rest-pose', meshes: restPose });
  if (instancing) notes.push({ code: 'instancing' });
  if (parts.length === 0) throw new ModelError('no-triangles');
  const origin = originFor(parts.flatMap(({ primitives }) => primitives));
  const made = parts.map(({ name, primitives }): Mesh => {
    const part = mergeMeshes(
      primitives.map(({ transparent, ...placed }) => {
        const mesh = meshAt(origin, placed);
        if (transparent) mesh.transparent = new Uint8Array(mesh.partOfTri.length).fill(1);
        return mesh;
      }),
    );
    part.partOfTri.fill(0);
    return { ...part, partNames: [name] };
  });
  return mergeMeshes(made);
}

/**
 * Whether a material can be seen through: blended or cut out by its alpha, or transmitting light
 * (glass, by KHR_materials_transmission). How much of it is seen through is not asked.
 */
function seeThrough(material: Material | undefined): boolean {
  if (typeof material !== 'object' || material === null) return false;
  if (material.alphaMode === 'BLEND' || material.alphaMode === 'MASK') return true;
  const factor = material.extensions?.KHR_materials_transmission?.transmissionFactor;
  return typeof factor === 'number' && factor > 0;
}

/** An accessor with no buffer view holds only its sparse values; one that long is a mistake. */
const MAX_UNBACKED = 1 << 24;
/** Nodes below nodes: far past any real scene, well short of what the call stack holds. */
const MAX_DEPTH = 1000;

interface Reader {
  size: number;
  /** What a normalized value is multiplied by. */
  normalize: number;
  read: (view: DataView, at: number) => number;
}

const READERS: Partial<Record<number, Reader>> = {
  5120: { size: 1, normalize: 1 / 127, read: (v, at) => v.getInt8(at) },
  5121: { size: 1, normalize: 1 / 255, read: (v, at) => v.getUint8(at) },
  5122: { size: 2, normalize: 1 / 32767, read: (v, at) => v.getInt16(at, true) },
  5123: { size: 2, normalize: 1 / 65535, read: (v, at) => v.getUint16(at, true) },
  5125: { size: 4, normalize: 1, read: (v, at) => v.getUint32(at, true) },
  5126: { size: 4, normalize: 1, read: (v, at) => v.getFloat32(at, true) },
};

/** The nodes of the default scene; of a file without scenes, the nodes that are nobody's child. */
function rootNodes(doc: Doc): number[] {
  const scene = doc.scenes?.[doc.scene ?? 0];
  if (scene) return scene.nodes ?? [];
  const children = new Set((doc.nodes ?? []).flatMap((node) => node.children ?? []));
  return (doc.nodes ?? []).map((_, i) => i).filter((i) => !children.has(i));
}

/** A strip or a fan as separate triangles, each wound as the first. */
function asTriangles(indices: Uint32Array, mode: number): Uint32Array {
  if (mode === TRIANGLES) return indices;
  const out = new Uint32Array(Math.max(0, indices.length - 2) * 3);
  for (let i = 0; i + 2 < indices.length; i++) {
    const flip = mode === TRIANGLE_STRIP && i % 2 === 1;
    out[3 * i] = mode === TRIANGLE_FAN ? indices[0] : indices[i];
    out[3 * i + 1] = indices[flip ? i + 2 : i + 1];
    out[3 * i + 2] = indices[flip ? i + 1 : i + 2];
  }
  return out;
}

function decodeDataUri(uri: string): Uint8Array {
  const comma = uri.indexOf(',');
  if (comma < 0 || !uri.slice(0, comma).endsWith(';base64'))
    throw new ModelError('malformed', 'data URI');
  try {
    return Uint8Array.from(atob(uri.slice(comma + 1)), (c) => c.charCodeAt(0));
  } catch {
    throw new ModelError('malformed', 'data URI');
  }
}

/** The column-major matrix of a translation, a rotation quaternion and a scale. */
function compose(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]): number[] {
  const [x, y, z, w] = q;
  const xx = 2 * x * x;
  const yy = 2 * y * y;
  const zz = 2 * z * z;
  const xy = 2 * x * y;
  const xz = 2 * x * z;
  const yz = 2 * y * z;
  const wx = 2 * w * x;
  const wy = 2 * w * y;
  const wz = 2 * w * z;
  return [
    (1 - yy - zz) * s[0],
    (xy + wz) * s[0],
    (xz - wy) * s[0],
    0,
    (xy - wz) * s[1],
    (1 - xx - zz) * s[1],
    (yz + wx) * s[1],
    0,
    (xz + wy) * s[2],
    (yz - wx) * s[2],
    (1 - xx - yy) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ];
}

function multiply(a: number[], b: number[]): number[] {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

/** Of the upper-left 3x3. */
function determinant(m: number[]): number {
  return (
    m[0] * (m[5] * m[10] - m[9] * m[6]) -
    m[4] * (m[1] * m[10] - m[9] * m[2]) +
    m[8] * (m[1] * m[6] - m[5] * m[2])
  );
}
