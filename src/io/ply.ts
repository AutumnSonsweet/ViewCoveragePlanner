/** PLY, ASCII and binary of either byte order: vertex positions and faces; polygons are cut into fans. */
import { type Mesh, meshOf } from '../core/mesh.ts';
import {
  forEachLine,
  Growable,
  guarded,
  type ImportNote,
  ModelError,
  validTriangles,
} from './common.ts';

interface Property {
  name: string;
  type: string;
  /** For a list: the type of its length. */
  countType?: string;
}

interface Element {
  name: string;
  count: number;
  properties: Property[];
}

const SIZES: Record<string, number> = {
  char: 1,
  uchar: 1,
  int8: 1,
  uint8: 1,
  short: 2,
  ushort: 2,
  int16: 2,
  uint16: 2,
  int: 4,
  uint: 4,
  int32: 4,
  uint32: 4,
  float: 4,
  float32: 4,
  double: 8,
  float64: 8,
};

const FACE_LISTS = ['vertex_indices', 'vertex_index'];

export function parsePly(bytes: Uint8Array, notes: ImportNote[]): Mesh {
  const { format, elements, bodyStart } = parseHeader(bytes);
  for (const element of elements) {
    for (const p of element.properties) {
      const unknown = [p.type, p.countType].find((type) => type !== undefined && !(type in SIZES));
      if (unknown !== undefined) throw new ModelError('malformed', `PLY property type ${unknown}`);
    }
  }
  const vertex = elements.find((e) => e.name === 'vertex');
  if (!vertex) throw new ModelError('malformed', 'PLY without vertex element');
  if (!['x', 'y', 'z'].every((name) => vertex.properties.some((p) => p.name === name)))
    throw new ModelError('malformed', 'PLY vertex without x y z');
  // Every vertex and every face takes at least a byte: counts beyond that are not in the file.
  if (elements.reduce((sum, e) => sum + e.count, 0) > bytes.length - bodyStart)
    throw new ModelError('truncated');
  if (!elements.some((e) => e.name === 'face') && elements.some((e) => e.name === 'tristrips')) {
    throw new ModelError('unsupported', 'PLY tristrips');
  }

  const positions = new Float64Array(vertex.count * 3);
  const indices = new Growable((n) => new Uint32Array(n));
  const axis = (name: string) => ['x', 'y', 'z'].indexOf(name);
  const face = (corners: number[]) => {
    for (let k = 1; k + 1 < corners.length; k++)
      indices.push(corners[0], corners[k], corners[k + 1]);
  };
  if (format === 'ascii') readAscii(bytes, bodyStart, elements, positions, axis, face);
  else
    guarded(() =>
      readBinary(
        bytes,
        bodyStart,
        elements,
        format === 'binary_little_endian',
        positions,
        axis,
        face,
      ),
    );
  return meshOf({ positions, indices: validTriangles(indices.done(), vertex.count, notes) });
}

function parseHeader(bytes: Uint8Array) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1 << 20));
  const end = /^end_header[ \t]*\r?\n/m.exec(head);
  if (!end) throw new ModelError('truncated');
  let format = '';
  const elements: Element[] = [];
  for (const line of head.slice(0, end.index).split(/\r?\n/)) {
    const words = line.trim().split(/\s+/);
    if (words[0] === 'format') format = words[1];
    else if (words[0] === 'element')
      elements.push({ name: words[1], count: Number(words[2]), properties: [] });
    else if (words[0] === 'property' && elements.length > 0) {
      const properties = (elements.at(-1) as Element).properties;
      if (words[1] === 'list')
        properties.push({ name: words[4], type: words[3], countType: words[2] });
      else properties.push({ name: words[2], type: words[1] });
    }
  }
  if (!['ascii', 'binary_little_endian', 'binary_big_endian'].includes(format)) {
    throw new ModelError('malformed', `PLY format ${format || '?'}`);
  }
  if (elements.some((e) => !Number.isSafeInteger(e.count) || e.count < 0)) {
    throw new ModelError('malformed', 'PLY element count');
  }
  return { format, elements, bodyStart: end.index + end[0].length };
}

type Axis = (name: string) => number;
type Face = (corners: number[]) => void;

function readAscii(
  bytes: Uint8Array,
  start: number,
  elements: Element[],
  positions: Float64Array,
  axis: Axis,
  face: Face,
) {
  let e = 0;
  let row = 0;
  forEachLine(
    bytes,
    (line) => {
      while (e < elements.length && row === elements[e].count) {
        e++;
        row = 0;
      }
      const text = line.trim();
      if (e === elements.length || text === '') return;
      const element = elements[e];
      if (element.name === 'vertex' || element.name === 'face') {
        const words = text.split(/\s+/);
        let w = 0;
        for (const p of element.properties) {
          if (p.countType === undefined) {
            const k = element.name === 'vertex' ? axis(p.name) : -1;
            if (k >= 0) positions[3 * row + k] = Number(words[w]);
            w++;
          } else {
            const length = Number(words[w++]);
            if (element.name === 'face' && FACE_LISTS.includes(p.name))
              face(words.slice(w, w + length).map(Number));
            w += length;
          }
        }
      }
      row++;
    },
    start,
  );
  while (e < elements.length && row === elements[e].count) {
    e++;
    row = 0;
  }
  if (e < elements.length) throw new ModelError('truncated');
}

function readBinary(
  bytes: Uint8Array,
  start: number,
  elements: Element[],
  little: boolean,
  positions: Float64Array,
  axis: Axis,
  face: Face,
) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read = (type: string, at: number): number => {
    switch (type) {
      case 'char':
      case 'int8':
        return view.getInt8(at);
      case 'uchar':
      case 'uint8':
        return view.getUint8(at);
      case 'short':
      case 'int16':
        return view.getInt16(at, little);
      case 'ushort':
      case 'uint16':
        return view.getUint16(at, little);
      case 'int':
      case 'int32':
        return view.getInt32(at, little);
      case 'uint':
      case 'uint32':
        return view.getUint32(at, little);
      case 'float':
      case 'float32':
        return view.getFloat32(at, little);
      default:
        return view.getFloat64(at, little);
    }
  };
  let at = start;
  for (const element of elements) {
    const wanted = element.name === 'vertex' || element.name === 'face';
    const fixed = element.properties.every((p) => p.countType === undefined);
    if (fixed && !wanted) {
      at += element.count * element.properties.reduce((sum, p) => sum + SIZES[p.type], 0);
      continue;
    }
    for (let row = 0; row < element.count; row++) {
      for (const p of element.properties) {
        if (p.countType === undefined) {
          const k = element.name === 'vertex' ? axis(p.name) : -1;
          if (k >= 0) positions[3 * row + k] = read(p.type, at);
          at += SIZES[p.type];
        } else {
          const length = read(p.countType, at);
          at += SIZES[p.countType];
          if (element.name === 'face' && FACE_LISTS.includes(p.name)) {
            const corners: number[] = [];
            for (let k = 0; k < length; k++) corners.push(read(p.type, at + k * SIZES[p.type]));
            face(corners);
          }
          at += length * SIZES[p.type];
        }
      }
    }
  }
  if (at > bytes.length) throw new ModelError('truncated');
}
