/**
 * The model as it is drawn: every triangle on its own, so that each can have its own colour, and
 * large ones cut up, so that the colours follow what the cameras see and not how the model was
 * built. Beside it, a sample in the middle of each drawn triangle: what the rays say of it
 * colours the triangle and those around it (see shade.ts).
 */
import { DEG } from '../core/camera.ts';
import { weldVertices } from '../core/inspect.ts';
import type { Mesh, TriangleGeometry, Vec3 } from '../core/mesh.ts';
import type { Samples } from '../core/sampling.ts';
import type { Pieces } from './shade.ts';

export interface DisplayMesh {
  triangles: number;
  /** xyz for each corner, from `origin`, which is in the model's own coordinates. */
  positions: Float32Array<ArrayBuffer>;
  origin: Vec3;
  /** The normal for each corner, as signed bytes; the fourth is how open it lies, in full. */
  normals: Int8Array<ArrayBuffer>;
}

/** Which corners drawn are one: at one place, with one normal. At a crease they are two. */
export interface Corners {
  ids: Uint32Array;
  count: number;
}

/** About how many triangles the surface is cut into, if the model does not have more itself. */
const PIECES = 250_000;
/** The area of a piece, as a share of the square of the longest edge allowed. */
const PIECE_AREA = 0.2;
/** Faces that meet at more than this are drawn with a crease between them. */
const CREASE = Math.cos(40 * DEG);

/** @returns what is drawn, and what is asked about it: the middle of each of its triangles */
export function displayMesh(
  mesh: Mesh,
  geometry: TriangleGeometry,
): { display: DisplayMesh; pieces: Pieces } {
  const { positions: P, indices: I } = mesh;
  const { areas, normals: N, totalArea } = geometry;
  const nt = areas.length;
  const corner = (t: number, k: number) => {
    const v = I[3 * t + k] * 3;
    return [P[v], P[v + 1], P[v + 2]];
  };

  // The longest edge a piece may have. Thin triangles make more pieces than their area says, so
  // the count is made before anything is cut.
  let edge2 = totalArea / (PIECE_AREA * PIECES);
  let pieces = 0;
  for (;;) {
    pieces = 0;
    for (let t = 0; t < nt; t++)
      if (areas[t] > 0) pieces += countPieces(corner(t, 0), corner(t, 1), corner(t, 2), edge2);
    if (pieces <= Math.max(2 * PIECES, 1.3 * nt)) break;
    edge2 *= 2;
  }

  const positions = new Float32Array(pieces * 9);
  const normals = new Int8Array(pieces * 12);
  const facing = new Int8Array(pieces * 3);
  const centres: Samples = {
    n: pieces,
    pos: new Float64Array(pieces * 3),
    nrm: new Float32Array(pieces * 3),
    tri: new Uint32Array(pieces),
    areaPerSample: totalArea / pieces,
    totalArea,
  };
  const smooth = vertexNormals(mesh, geometry);
  let out = 0;
  for (let t = 0; t < nt; t++) {
    if (!(areas[t] > 0)) continue;
    const face = [N[3 * t], N[3 * t + 1], N[3 * t + 2]];
    const shade = (k: number) => {
      const v = 3 * smooth.weld[I[3 * t + k]];
      const s = [smooth.normals[v], smooth.normals[v + 1], smooth.normals[v + 2]];
      return s[0] * face[0] + s[1] * face[1] + s[2] * face[2] > CREASE ? s : face;
    };
    const emit = (
      a: number[],
      b: number[],
      c: number[],
      na: number[],
      nb: number[],
      nc: number[],
    ) => {
      const corners = [a, b, c];
      const shades = [na, nb, nc];
      for (let k = 0; k < 3; k++) {
        for (let axis = 0; axis < 3; axis++) {
          positions[9 * out + 3 * k + axis] = corners[k][axis];
          normals[12 * out + 4 * k + axis] = Math.round(shades[k][axis] * 127);
        }
        normals[12 * out + 4 * k + 3] = 127;
      }
      const mean = [0, 1, 2].map((axis) => na[axis] + nb[axis] + nc[axis]);
      const length = Math.hypot(mean[0], mean[1], mean[2]) || 1;
      for (let axis = 0; axis < 3; axis++) {
        facing[3 * out + axis] = Math.round((mean[axis] / length) * 127);
        centres.pos[3 * out + axis] = (a[axis] + b[axis] + c[axis]) / 3;
        centres.nrm[3 * out + axis] = face[axis];
      }
      centres.tri[out++] = t;
    };
    cut(corner(t, 0), corner(t, 1), corner(t, 2), shade(0), shade(1), shade(2), edge2, emit);
  }
  const { weld, count } = weldVertices(positions, new Uint32Array(normals.buffer));
  return {
    display: { triangles: pieces, positions, origin: mesh.origin, normals },
    pieces: { centres, facing, corners: { ids: weld, count } },
  };
}

function length2(a: number[], b: number[]): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function middle(a: number[], b: number[]): number[] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

function middleNormal(a: number[], b: number[]): number[] {
  if (a === b) return a;
  const m = middle(a, b);
  const length = Math.hypot(m[0], m[1], m[2]) || 1;
  return [m[0] / length, m[1] / length, m[2] / length];
}

type Emit = (
  a: number[],
  b: number[],
  c: number[],
  na: number[],
  nb: number[],
  nc: number[],
) => void;

/**
 * Halves the longest edge until none is too long. Whether an edge is cut depends on the edge
 * alone, so triangles that share one cut it at the same points and no gap opens between them.
 */
function cut(
  a: number[],
  b: number[],
  c: number[],
  na: number[],
  nb: number[],
  nc: number[],
  edge2: number,
  emit: Emit,
): void {
  const ab = length2(a, b);
  const bc = length2(b, c);
  const ca = length2(c, a);
  if (ab <= edge2 && bc <= edge2 && ca <= edge2) emit(a, b, c, na, nb, nc);
  else if (ab >= bc && ab >= ca) {
    const m = middle(a, b);
    const nm = middleNormal(na, nb);
    cut(a, m, c, na, nm, nc, edge2, emit);
    cut(m, b, c, nm, nb, nc, edge2, emit);
  } else if (bc >= ca) cut(b, c, a, nb, nc, na, edge2, emit);
  else cut(c, a, b, nc, na, nb, edge2, emit);
}

function countPieces(a: number[], b: number[], c: number[], edge2: number): number {
  const ab = length2(a, b);
  const bc = length2(b, c);
  const ca = length2(c, a);
  if (ab <= edge2 && bc <= edge2 && ca <= edge2) return 1;
  if (ab >= bc && ab >= ca) return halves(a, b, c, edge2);
  return bc >= ca ? halves(b, c, a, edge2) : halves(c, a, b, edge2);
}

function halves(a: number[], b: number[], c: number[], edge2: number): number {
  const m = middle(a, b);
  return countPieces(a, m, c, edge2) + countPieces(m, b, c, edge2);
}

/** A normal for each vertex, the mean of its faces' by area; vertices at one place count as one. */
function vertexNormals(mesh: Mesh, geometry: TriangleGeometry) {
  const { weld, count } = weldVertices(mesh.positions);
  const normals = new Float32Array(count * 3);
  const { indices: I } = mesh;
  const { areas, normals: N } = geometry;
  for (let t = 0; t < areas.length; t++) {
    if (!(areas[t] > 0)) continue;
    for (let k = 0; k < 3; k++) {
      const v = 3 * weld[I[3 * t + k]];
      for (let axis = 0; axis < 3; axis++) normals[v + axis] += N[3 * t + axis] * areas[t];
    }
  }
  for (let v = 0; v < normals.length; v += 3) {
    const length = Math.hypot(normals[v], normals[v + 1], normals[v + 2]) || 1;
    for (let axis = 0; axis < 3; axis++) normals[v + axis] /= length;
  }
  return { weld, normals };
}
