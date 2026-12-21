/** Wavefront OBJ: vertices and faces; polygons are cut into fans. Everything else is passed over. */
import { type Mesh, meshOf } from '../core/mesh.ts';
import { forEachLine, Growable, headText, type ImportNote, validTriangles } from './common.ts';

/** A name that is not a vertex: no index is this large, so the face is dropped as a bad one. */
const NO_VERTEX = 0xffffffff;

/**
 * OBJ has no signature. Unless the file name says OBJ (`named`), a vertex line near the top is
 * asked for; with the name, anything that is text will be tried.
 */
export function looksLikeObj(bytes: Uint8Array, named: boolean): boolean {
  if (bytes.subarray(0, 1024).includes(0)) return false;
  return named || /^v[ \t]+[-+.\d]/m.test(headText(bytes, 1 << 16));
}

export function parseObj(bytes: Uint8Array, notes: ImportNote[]): Mesh {
  const positions = new Growable((n) => new Float64Array(n));
  const indices = new Growable((n) => new Uint32Array(n));
  forEachLine(bytes, (text) => {
    const line = text.charCodeAt(0) <= 32 ? text.trimStart() : text;
    const kind = line.charCodeAt(0);
    const space = line.charCodeAt(1);
    if (space !== 32 && space !== 9) return;
    if (kind === 118 /* v */) {
      const [x, y, z] = line.slice(2).trim().split(/\s+/);
      positions.push(Number(x), Number(y), Number(z));
    } else if (kind === 102 /* f */) {
      const count = positions.length / 3;
      // A corner is `v`, `v/vt`, `v//vn` or `v/vt/vn`; v counts from 1, or back from the end if negative.
      const corners = line
        .slice(2)
        .trim()
        .split(/\s+/)
        .map((corner) => {
          const v = Number.parseInt(corner, 10);
          const index = v < 0 ? count + v : v - 1;
          return index >= 0 && index < count ? index : NO_VERTEX;
        });
      for (let k = 1; k + 1 < corners.length; k++)
        indices.push(corners[0], corners[k], corners[k + 1]);
    }
  });
  const P = positions.done();
  return meshOf({ positions: P, indices: validTriangles(indices.done(), P.length / 3, notes) });
}
