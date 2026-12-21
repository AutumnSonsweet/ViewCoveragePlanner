/** STL, binary and ASCII. Every triangle has its own three vertices; nothing is shared. */
import { type Mesh, meshOf } from '../core/mesh.ts';
import { forEachLine, Growable, guarded, headText, type ImportNote, ModelError } from './common.ts';

const HEADER = 84;
const PER_TRIANGLE = 50;

function isAscii(bytes: Uint8Array): boolean {
  const head = headText(bytes);
  return /^\s*solid\b/.test(head) && /\b(facet|endsolid)\b/.test(head);
}

function binaryCount(bytes: Uint8Array): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true);
}

/**
 * STL has no signature. A binary file is known by its size matching its triangle count, an ASCII
 * one by its first words. When the file name says STL (`named`), a file long enough for a binary
 * header is taken for one, so that a cut one is reported as cut.
 */
export function looksLikeStl(bytes: Uint8Array, named = false): boolean {
  if (isAscii(bytes)) return true;
  if (bytes.length < HEADER) return false;
  return named || bytes.length === HEADER + PER_TRIANGLE * binaryCount(bytes);
}

export function parseStl(bytes: Uint8Array, notes: ImportNote[]): Mesh {
  // Some binary files begin with "solid" too: the size decides, where it fits.
  const binary =
    bytes.length >= HEADER && bytes.length === HEADER + PER_TRIANGLE * binaryCount(bytes);
  if (!binary && isAscii(bytes)) return parseAscii(bytes, notes);
  return guarded(() => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(80, true);
    // Binary STL has no mark to know it by: bytes that are something else look the same as a
    // file cut short.
    if (HEADER + PER_TRIANGLE * count > bytes.length) throw new ModelError('truncated', 'STL');
    const positions = new Float32Array(count * 9);
    for (let t = 0; t < count; t++) {
      // Twelve bytes of normal, then the three vertices.
      const at = HEADER + PER_TRIANGLE * t + 12;
      for (let k = 0; k < 9; k++) positions[9 * t + k] = view.getFloat32(at + 4 * k, true);
    }
    return meshOf({ positions });
  });
}

function parseAscii(bytes: Uint8Array, notes: ImportNote[]): Mesh {
  const positions = new Growable((n) => new Float64Array(n));
  let ended = false;
  forEachLine(bytes, (line) => {
    const words = line.trim().split(/\s+/);
    if (words[0] === 'vertex') positions.push(Number(words[1]), Number(words[2]), Number(words[3]));
    else if (words[0] === 'endsolid') ended = true;
  });
  const P = positions.done();
  // A file cut short ends inside a facet or without its last line.
  const whole = P.length - (P.length % 9);
  if (!ended || whole !== P.length) notes.push({ code: 'incomplete' });
  return meshOf({ positions: P.subarray(0, whole) });
}
