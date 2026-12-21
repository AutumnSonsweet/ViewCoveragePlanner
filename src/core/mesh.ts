/** A triangle mesh as plain arrays, and its basic measurements. */
import * as trig from './trig.ts';

export type Vec3 = [number, number, number];

export interface Mesh {
  /** xyz per vertex, from `origin`. */
  positions: Float32Array;
  /**
   * Where the positions are taken from, in the model's own coordinates. All that is worked out
   * of a mesh is from here as well, and goes back to the model's coordinates on its way out.
   */
  origin: Vec3;
  /** Three vertex indices per triangle. */
  indices: Uint32Array;
  /** The part (object) each triangle belongs to, as an index into `partNames`. */
  partOfTri: Uint32Array;
  partNames: string[];
  /** 1 for each triangle of a material that can be seen through; left out when there is none. */
  transparent?: Uint8Array;
}

export function makeMesh(
  positions: ArrayLike<number>,
  indices?: ArrayLike<number>,
  name = '',
): Mesh {
  const p = positions instanceof Float32Array ? positions : Float32Array.from(positions);
  let idx: Uint32Array;
  if (!indices) {
    // No index list: every three vertices are a triangle; a trailing one or two are left over.
    idx = new Uint32Array(Math.floor(p.length / 9) * 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
  } else {
    idx = indices instanceof Uint32Array ? indices : Uint32Array.from(indices);
  }
  return {
    positions: p,
    origin: [0, 0, 0],
    indices: idx,
    partOfTri: new Uint32Array(idx.length / 3),
    partNames: [name],
  };
}

/** Vertices as a file has them, in the model's own coordinates, and its triangles. */
export interface Placed {
  positions: Float64Array | Float32Array;
  indices?: Uint32Array;
}

/**
 * Where to take the positions of a model from, so that single precision holds them finely: a
 * survey may put a small model millions of units from zero. It is zero for a model that is not
 * far from there for its size, and a round number for the others, which adds back exactly.
 */
export function originFor(parts: Placed[]): Vec3 {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { positions: P, indices: I } of parts) {
    const corners = I?.length ?? P.length / 3;
    for (let i = 0; i < corners; i++) {
      const v = 3 * (I ? I[i] : i);
      if (!Number.isFinite(P[v] + P[v + 1] + P[v + 2])) continue;
      for (let k = 0; k < 3; k++) {
        if (P[v + k] < min[k]) min[k] = P[v + k];
        if (P[v + k] > max[k]) max[k] = P[v + k];
      }
    }
  }
  const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  if (!(size > 0 && size < 1e30)) return [0, 0, 0];
  // Between 8 and 16 times the size.
  let step = 1;
  while (step < 8 * size) step *= 2;
  while (step >= 16 * size) step /= 2;
  return [0, 1, 2].map((k) => Math.round((min[k] + max[k]) / 2 / step) * step + 0) as Vec3;
}

/** A mesh of vertices as a file has them. Those in single precision are moved in place. */
export function meshAt(origin: Vec3, { positions, indices }: Placed): Mesh {
  const out = positions instanceof Float32Array ? positions : new Float32Array(positions.length);
  for (let i = 0; i < out.length; i++) out[i] = positions[i] - origin[i % 3];
  return { ...makeMesh(out, indices), origin };
}

export function meshOf(placed: Placed): Mesh {
  return meshAt(originFor([placed]), placed);
}

/** The mesh with the other side of every triangle for its front. */
export function turned(mesh: Mesh): Mesh {
  const indices = mesh.indices.slice();
  for (let i = 0; i < indices.length; i += 3) {
    indices[i + 1] = mesh.indices[i + 2];
    indices[i + 2] = mesh.indices[i + 1];
  }
  return { ...mesh, indices };
}

/** One mesh out of several of one origin; the parts of each are kept. */
export function mergeMeshes(list: Mesh[]): Mesh {
  let nv = 0;
  let nt = 0;
  for (const m of list) {
    nv += m.positions.length / 3;
    nt += m.indices.length / 3;
  }
  const positions = new Float32Array(nv * 3);
  const indices = new Uint32Array(nt * 3);
  const partOfTri = new Uint32Array(nt);
  const partNames: string[] = [];
  const transparent = list.some((m) => m.transparent) ? new Uint8Array(nt) : undefined;
  let vo = 0;
  let to = 0;
  for (const m of list) {
    positions.set(m.positions, vo * 3);
    for (let i = 0; i < m.indices.length; i++) indices[to * 3 + i] = m.indices[i] + vo;
    const mt = m.indices.length / 3;
    for (let t = 0; t < mt; t++) partOfTri[to + t] = partNames.length + m.partOfTri[t];
    if (transparent && m.transparent) transparent.set(m.transparent, to);
    partNames.push(...m.partNames);
    vo += m.positions.length / 3;
    to += mt;
  }
  const origin: Vec3 = list[0]?.origin ?? [0, 0, 0];
  return {
    positions,
    origin,
    indices,
    partOfTri,
    partNames,
    ...(transparent ? { transparent } : {}),
  };
}

/** The mesh without its transparent triangles; the vertices are kept as they are. */
export function withoutTransparent(mesh: Mesh): Mesh {
  const { transparent } = mesh;
  if (!transparent) return mesh;
  const nt = mesh.indices.length / 3;
  let kept = 0;
  for (let t = 0; t < nt; t++) if (!transparent[t]) kept++;
  const indices = new Uint32Array(kept * 3);
  const partOfTri = new Uint32Array(kept);
  for (let t = 0, k = 0; t < nt; t++) {
    if (transparent[t]) continue;
    indices.set(mesh.indices.subarray(3 * t, 3 * t + 3), 3 * k);
    partOfTri[k++] = mesh.partOfTri[t];
  }
  const { positions, origin, partNames } = mesh;
  return { positions, origin, indices, partOfTri, partNames };
}

/** Applies a column-major 4x4 matrix (the glTF layout) to positions, in place. */
export function applyMatrix4(positions: Float64Array, m: ArrayLike<number>): void {
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    positions[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    positions[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    positions[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
}

export interface TriangleGeometry {
  /** Area per triangle; 0 for the ones that cannot be used. */
  areas: Float64Array;
  /** Unit normal per triangle, by winding order; zero for the ones that cannot be used. */
  normals: Float32Array;
  totalArea: number;
  /** Triangles of no area. */
  degenerate: number;
  /** Triangles with a vertex that is not a finite number, or an index that names no vertex. */
  invalid: number;
}

export function triangleGeometry(mesh: Mesh): TriangleGeometry {
  const { positions: P, indices: I } = mesh;
  const nv = P.length / 3;
  const nt = I.length / 3;
  const areas = new Float64Array(nt);
  const normals = new Float32Array(nt * 3);
  let totalArea = 0;
  let degenerate = 0;
  let invalid = 0;
  for (let t = 0; t < nt; t++) {
    if (I[3 * t] >= nv || I[3 * t + 1] >= nv || I[3 * t + 2] >= nv) {
      invalid++;
      continue;
    }
    const a = I[3 * t] * 3;
    const b = I[3 * t + 1] * 3;
    const c = I[3 * t + 2] * 3;
    const e1x = P[b] - P[a];
    const e1y = P[b + 1] - P[a + 1];
    const e1z = P[b + 2] - P[a + 2];
    const e2x = P[c] - P[a];
    const e2y = P[c + 1] - P[a + 1];
    const e2z = P[c + 2] - P[a + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!Number.isFinite(len)) invalid++;
    else if (len === 0) degenerate++;
    else {
      areas[t] = 0.5 * len;
      totalArea += areas[t];
      normals[3 * t] = nx / len;
      normals[3 * t + 1] = ny / len;
      normals[3 * t + 2] = nz / len;
    }
  }
  return { areas, normals, totalArea, degenerate, invalid };
}

export interface Bounds {
  min: Vec3;
  max: Vec3;
  /** The point the bounding sphere is drawn around. */
  center: Vec3;
  /** Radius of the smallest sphere around `center` that holds every triangle with an area. */
  radius: number;
  /** Diagonal of the bounding box. */
  diagonal: number;
}

/**
 * Bounds of the triangles that have an area. Vertices no such triangle uses are left out: a stray
 * one would push every camera away. `center` defaults to the middle of the bounding box.
 */
export function boundsOf(mesh: Mesh, geometry: TriangleGeometry, center?: Vec3): Bounds {
  const { positions: P, indices: I } = mesh;
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const eachUsedVertex = (visit: (v: number) => void) => {
    for (let t = 0; t < geometry.areas.length; t++) {
      if (geometry.areas[t] > 0) for (let k = 0; k < 3; k++) visit(I[3 * t + k] * 3);
    }
  };
  eachUsedVertex((v) => {
    for (let k = 0; k < 3; k++) {
      if (P[v + k] < min[k]) min[k] = P[v + k];
      if (P[v + k] > max[k]) max[k] = P[v + k];
    }
  });
  const mid: Vec3 = center ?? [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  let r2 = 0;
  eachUsedVertex((v) => {
    const [x, y, z] = [P[v] - mid[0], P[v + 1] - mid[1], P[v + 2] - mid[2]];
    const d = x * x + y * y + z * z;
    if (d > r2) r2 = d;
  });
  return {
    min,
    max,
    center: mid,
    radius: Math.sqrt(r2),
    diagonal: trig.norm(max[0] - min[0], max[1] - min[1], max[2] - min[2]),
  };
}
