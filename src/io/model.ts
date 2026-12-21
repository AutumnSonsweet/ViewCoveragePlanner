/**
 * Reading a model file into a mesh. Bytes in, plain arrays out, the same in Node and a browser.
 * The format is told from the content; the file name settles only what the content leaves open.
 */
import type { Mesh } from '../core/mesh.ts';
import { MAX_TRIANGLES } from '../core/sampling.ts';
import { type Format, type ImportNote, ModelError, unitsOf } from './common.ts';
import type { Decoders } from './decoders.ts';
import { type ExternalFile, looksLikeGltfJson, parseGlb, parseGltfJson } from './gltf.ts';
import { looksLikeObj, parseObj } from './obj.ts';
import { parsePly } from './ply.ts';
import { looksLikeStl, parseStl } from './stl.ts';

export const FORMATS: Format[] = ['glb', 'gltf', 'obj', 'ply', 'stl'];

export interface Model {
  mesh: Mesh;
  format: Format;
  /** See `unitsOf`. */
  units: 'm' | null;
  notes: ImportNote[];
}

/**
 * @param fileName for its extension
 * @param external reads a file a .gltf refers to; without it such files count as missing
 * @param decoders for compressed glTF, from `decodersFor`; without them it is not supported
 * @throws ModelError for anything that cannot be read as a model
 */
export function parseModel(
  bytes: Uint8Array,
  fileName: string,
  external?: ExternalFile,
  decoders?: Decoders,
): Model {
  if (bytes.length === 0) throw new ModelError('empty');
  const extension = /\.([^./\\]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? '';
  const format = sniff(bytes, extension);
  if (!format) {
    const known = (FORMATS as string[]).includes(extension);
    throw new ModelError(known ? 'not-that-format' : 'unknown-format', extension);
  }
  const notes: ImportNote[] = [];
  if (extension !== format && (FORMATS as string[]).includes(extension)) {
    notes.push({ code: 'extension-mismatch', extension, format });
  }
  let mesh: Mesh;
  try {
    if (format === 'glb') mesh = parseGlb(bytes, notes, external, decoders);
    else if (format === 'gltf') mesh = parseGltfJson(bytes, notes, external, decoders);
    else if (format === 'obj') mesh = parseObj(bytes, notes);
    else if (format === 'ply') mesh = parsePly(bytes, notes);
    else mesh = parseStl(bytes, notes);
  } catch (error) {
    // The file is not to be trusted: whatever a reader trips over is the file's fault. What
    // it tripped over is the reader's own business and says nothing to whoever has the file.
    if (error instanceof ModelError) throw error;
    throw new ModelError('malformed');
  }
  const triangles = mesh.indices.length / 3;
  if (triangles === 0) throw new ModelError('no-triangles');
  if (triangles > MAX_TRIANGLES) throw new ModelError('too-many-triangles', String(triangles));
  return { mesh, format, units: unitsOf(format), notes };
}

/** The format the content shows itself to be; the extension decides where formats have no signature. */
function sniff(bytes: Uint8Array, extension: string): Format | null {
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (magic === 'glTF') return 'glb';
  if (magic === 'ply\n' || magic === 'ply\r') return 'ply';
  if (looksLikeGltfJson(bytes)) return 'gltf';
  if (looksLikeStl(bytes)) return 'stl';
  if (looksLikeObj(bytes, false)) return 'obj';
  if (extension === 'stl' && looksLikeStl(bytes, true)) return 'stl';
  if (extension === 'obj' && looksLikeObj(bytes, true)) return 'obj';
  return null;
}

export type { ExternalFile, Format, ImportNote };
export { ModelError };
