/**
 * The decoders of compressed glTF: meshoptimizer and Draco, each loaded only for a file that uses
 * it. Reading a model does not wait for anything, so they are fetched before it starts.
 */
import { compressionIn, DRACO, MESHOPT } from './gltf.ts';

export interface Decoders {
  /** Unpacks `count` elements of `size` bytes each into `target`. */
  meshopt?: (
    target: Uint8Array,
    count: number,
    size: number,
    source: Uint8Array,
    mode: string,
    filter?: string,
  ) => void;
  draco?: (bytes: Uint8Array) => DracoMesh;
}

export interface DracoMesh {
  indices: Uint32Array;
  /** The values of an attribute for every vertex, by the attribute's id; `null`: there is none. */
  attribute: (id: number) => { values: Float32Array; size: number } | null;
}

/** @param dracoWasm the bytes of draco3d's draco_decoder.wasm: Node and a browser find it differently */
export async function decodersFor(
  bytes: Uint8Array,
  dracoWasm: () => Promise<Uint8Array>,
): Promise<Decoders> {
  const used = compressionIn(bytes);
  const out: Decoders = {};
  if (used.some((name) => MESHOPT.includes(name))) {
    const { MeshoptDecoder } = await import('meshoptimizer/decoder');
    await MeshoptDecoder.ready;
    out.meshopt = MeshoptDecoder.decodeGltfBuffer;
  }
  if (used.includes(DRACO)) {
    const [{ default: start }, wasmBinary] = await Promise.all([
      import('draco3d/draco_decoder_nodejs.js'),
      dracoWasm(),
    ]);
    const draco = await start({ wasmBinary });
    out.draco = (data) => decodeDraco(draco, data);
  }
  return out;
}

type Draco = Awaited<ReturnType<typeof import('draco3d/draco_decoder_nodejs.js').default>>;

/** @throws when the data is no mesh */
function decodeDraco(draco: Draco, data: Uint8Array): DracoMesh {
  const decoder = new draco.Decoder();
  const buffer = new draco.DecoderBuffer();
  const mesh = new draco.Mesh();
  /** Four bytes to each of `count` numbers, filled in by the decoder and copied out. */
  const copy = <T>(count: number, fill: (bytes: number, at: number) => boolean, take: Take<T>) => {
    const at = draco._malloc(4 * count);
    try {
      if (at === 0 || !fill(4 * count, at)) throw new Error('Draco');
      return take(draco.HEAPF32.buffer as ArrayBuffer, at, count);
    } finally {
      draco._free(at);
    }
  };
  try {
    buffer.Init(data, data.length);
    if (decoder.GetEncodedGeometryType(buffer) !== draco.TRIANGULAR_MESH) throw new Error('Draco');
    if (!decoder.DecodeBufferToMesh(buffer, mesh).ok()) throw new Error('Draco');
    const points = mesh.num_points();
    const indices = copy(
      3 * mesh.num_faces(),
      (bytes, at) => decoder.GetTrianglesUInt32Array(mesh, bytes, at),
      (heap, at, count) => new Uint32Array(heap, at, count).slice(),
    );
    // All of them now: the mesh is gone once this returns.
    const attributes = new Map<number, { values: Float32Array; size: number }>();
    for (let i = 0; i < mesh.num_attributes(); i++) {
      const attribute = decoder.GetAttribute(mesh, i);
      const size = attribute.num_components();
      const values = copy(
        points * size,
        (bytes, at) =>
          decoder.GetAttributeDataArrayForAllPoints(mesh, attribute, draco.DT_FLOAT32, bytes, at),
        (heap, at, count) => new Float32Array(heap, at, count).slice(),
      );
      attributes.set(attribute.unique_id(), { values, size });
    }
    return { indices, attribute: (id) => attributes.get(id) ?? null };
  } finally {
    for (const object of [mesh, buffer, decoder]) draco.destroy(object);
  }
}

type Take<T> = (heap: ArrayBuffer, at: number, count: number) => T;
