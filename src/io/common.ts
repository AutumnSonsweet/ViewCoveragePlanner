/** What the readers of the single formats share. */

export type Format = 'glb' | 'gltf' | 'obj' | 'ply' | 'stl';

/** Metres for glTF; the other formats do not say. */
export function unitsOf(format: Format): 'm' | null {
  return format === 'glb' || format === 'gltf' ? 'm' : null;
}

/** Something about the file worth a line in the report. */
export type ImportNote =
  /** The extension says one format and the content is another; read as the content. */
  | { code: 'extension-mismatch'; extension: string; format: Format }
  /** Faces left out because they name a vertex that is not there. */
  | { code: 'bad-indices'; faces: number }
  /** Points and lines, which have no surface. */
  | { code: 'non-triangles'; primitives: number }
  /** Meshes that are skinned or morphed; read in their rest pose. */
  | { code: 'rest-pose'; meshes: number }
  /** GPU instancing, of which only the one mesh is read. */
  | { code: 'instancing' }
  /** A text file that stops before its end; what was whole of it is read. */
  | { code: 'incomplete' };

export type ModelErrorCode =
  | 'empty'
  /** Not one of the formats read; `detail` is the extension. */
  | 'unknown-format'
  /** The extension names a format and the content is not it, nor any other; `detail` is the extension. */
  | 'not-that-format'
  /** Cut short, or its counts do not fit its size. */
  | 'truncated'
  /** Broken in another way; `detail` says how. */
  | 'malformed'
  /** A feature that is not read; `detail` names it. */
  | 'unsupported'
  /** A file the model refers to that was not given; `detail` is its name. */
  | 'missing-file'
  | 'no-triangles'
  /** `detail` is how many. */
  | 'too-many-triangles';

/** A file that cannot be read as a model; `code` says why, for whoever words the message. */
export class ModelError extends Error {
  code: ModelErrorCode;
  detail: string;
  constructor(code: ModelErrorCode, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.detail = detail;
  }
}

/** Runs a reader; reading past the end of the bytes becomes a `truncated` error. */
export function guarded<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof RangeError) throw new ModelError('truncated');
    throw error;
  }
}

/** A typed array that grows as values are pushed. */
export class Growable<T extends Float64Array | Uint32Array> {
  private data: T;
  private readonly make: (size: number) => T;
  length = 0;
  constructor(make: (size: number) => T) {
    this.make = make;
    this.data = make(1 << 16);
  }
  push(a: number, b: number, c: number): void {
    if (this.length + 3 > this.data.length) {
      const larger = this.make(this.data.length * 2);
      larger.set(this.data);
      this.data = larger;
    }
    this.data[this.length++] = a;
    this.data[this.length++] = b;
    this.data[this.length++] = c;
  }
  done(): T {
    return this.data.slice(0, this.length) as T;
  }
}

/**
 * Calls `line` with each line of a text file. The text is decoded a stretch at a time, so a file
 * larger than the longest string there can be is still read.
 */
export function forEachLine(bytes: Uint8Array, line: (text: string) => void, from = 0): void {
  const decoder = new TextDecoder();
  const stretch = 1 << 24;
  let start = from;
  while (start < bytes.length) {
    let end = Math.min(bytes.length, start + stretch);
    // Back to the last line end, so that no line is cut; one longer than a stretch goes whole.
    if (end < bytes.length) {
      let cut = bytes.lastIndexOf(10, end - 1);
      if (cut < start) cut = bytes.indexOf(10, end);
      end = cut < 0 ? bytes.length : cut + 1;
    }
    for (const text of decoder.decode(bytes.subarray(start, end)).split('\n')) line(text);
    start = end;
  }
}

/** The start of the file as text, for telling formats apart. */
export function headText(bytes: Uint8Array, length = 4096): string {
  return new TextDecoder().decode(bytes.subarray(0, length));
}

/** Drops the triangles that name a vertex outside [0, vertices); says how many in `notes`. */
export function validTriangles(
  indices: Uint32Array,
  vertices: number,
  notes: ImportNote[],
): Uint32Array {
  let n = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    if (indices[i] < vertices && indices[i + 1] < vertices && indices[i + 2] < vertices) {
      indices[n++] = indices[i];
      indices[n++] = indices[i + 1];
      indices[n++] = indices[i + 2];
    }
  }
  const dropped = Math.floor(indices.length / 3) - n / 3;
  if (dropped > 0) {
    const note = notes.find((x) => x.code === 'bad-indices');
    if (note) note.faces += dropped;
    else notes.push({ code: 'bad-indices', faces: dropped });
  }
  return dropped > 0 || indices.length % 3 ? indices.slice(0, n) : indices;
}
