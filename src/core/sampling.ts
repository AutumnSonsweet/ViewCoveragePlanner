/**
 * Points on the surface that stand for equal pieces of its area. Coverage is then a count of
 * points, and a set of points is a set of bits.
 */
import type { Mesh, TriangleGeometry } from './mesh.ts';
import { GOLDEN, makeRng } from './rng.ts';

export interface Samples {
  n: number;
  /** xyz per sample. Float64: a float32 copy would sit off its triangle by about the ray offset. */
  pos: Float64Array;
  /** Unit normal of the side of the triangle the sample stands for. */
  nrm: Float32Array;
  /** The triangle each sample lies on. */
  tri: Uint32Array;
  /** The area one sample stands for. */
  areaPerSample: number;
  /** The area all samples stand for: that of the surface, or twice it with `bothSides`. */
  totalArea: number;
}

/** The most triangles the sort key of `mortonOrder` has room for. */
export const MAX_TRIANGLES = 2 ** 26;

export interface SamplingOptions {
  seed: number;
  /** Count the two sides of every triangle apart: half the samples on each, at the same points. */
  bothSides?: boolean;
}

/**
 * Stratified by area: the triangles are laid end to end in an order that keeps neighbours
 * together, the line is cut into `n` equal lengths, and one sample is taken in each at the same
 * random offset. Every triangle larger than one length gets its samples, and each point of the
 * surface is as likely as any other, so the estimate has no bias and less noise than independent
 * points would give.
 */
export function sampleSurface(
  mesh: Mesh,
  geometry: TriangleGeometry,
  n: number,
  options: SamplingOptions,
): Samples {
  if (!(geometry.totalArea > 0)) throw new RangeError('the mesh has no area to sample');
  if (!(n >= 1)) throw new RangeError('at least one sample is needed');
  const points = options.bothSides ? Math.max(1, n >> 1) : n;
  const samples = stratified(mesh, geometry, points, options.seed);
  return options.bothSides ? withBackSides(samples) : samples;
}

function stratified(mesh: Mesh, geometry: TriangleGeometry, n: number, seed: number): Samples {
  const { positions: P, indices: I } = mesh;
  const { areas, normals, totalArea } = geometry;
  const out: Samples = {
    n,
    pos: new Float64Array(3 * n),
    nrm: new Float32Array(3 * n),
    tri: new Uint32Array(n),
    areaPerSample: totalArea / n,
    totalArea,
  };
  const order = mortonOrder(mesh, areas);
  const rng = makeRng(seed);
  const step = totalArea / n;
  const u0 = rng();
  const v0 = rng();
  let slot = 0;
  let start = 0;
  let end = areas[order[0]];
  for (let k = 0; k < n; k++) {
    const x = (k + u0) * step;
    while (x >= end && slot < order.length - 1) {
      start = end;
      end += areas[order[++slot]];
    }
    const t = order[slot];
    // How far along its triangle the sample falls, and a second coordinate from a sequence that
    // never bunches: together a lattice inside every triangle large enough to hold several.
    const s = Math.min(1, (x - start) / areas[t]);
    const v = (v0 + (k + 1) * GOLDEN) % 1;
    const root = Math.sqrt(s);
    const b1 = root * (1 - v);
    const b2 = root * v;
    const b0 = 1 - b1 - b2;
    const a = I[3 * t] * 3;
    const b = I[3 * t + 1] * 3;
    const c = I[3 * t + 2] * 3;
    for (let axis = 0; axis < 3; axis++) {
      out.pos[3 * k + axis] = b0 * P[a + axis] + b1 * P[b + axis] + b2 * P[c + axis];
      out.nrm[3 * k + axis] = normals[3 * t + axis];
    }
    out.tri[k] = t;
  }
  return out;
}

/** The triangles that have an area, sorted along a Morton curve through their centroids. */
function mortonOrder(mesh: Mesh, areas: Float64Array): Uint32Array {
  const { positions: P, indices: I } = mesh;
  const nt = areas.length;
  if (nt > MAX_TRIANGLES) throw new RangeError(`more than ${MAX_TRIANGLES} triangles`);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const centroid = (t: number, axis: number) =>
    (P[I[3 * t] * 3 + axis] + P[I[3 * t + 1] * 3 + axis] + P[I[3 * t + 2] * 3 + axis]) / 3;
  let count = 0;
  for (let t = 0; t < nt; t++) {
    if (!(areas[t] > 0)) continue;
    count++;
    for (let axis = 0; axis < 3; axis++) {
      const c = centroid(t, axis);
      if (c < min[axis]) min[axis] = c;
      if (c > max[axis]) max[axis] = c;
    }
  }
  // 9 bits an axis: a 27-bit code and a 26-bit triangle index are 53 bits, exact in a float64.
  const scale = min.map((lo, axis) => 511.999 / Math.max(max[axis] - lo, 1e-30));
  const keys = new Float64Array(count);
  let j = 0;
  for (let t = 0; t < nt; t++) {
    if (!(areas[t] > 0)) continue;
    const x = ((centroid(t, 0) - min[0]) * scale[0]) | 0;
    const y = ((centroid(t, 1) - min[1]) * scale[1]) | 0;
    const z = ((centroid(t, 2) - min[2]) * scale[2]) | 0;
    keys[j++] = (spread(x) | (spread(y) << 1) | (spread(z) << 2)) * MAX_TRIANGLES + t;
  }
  keys.sort();
  return Uint32Array.from(keys, (key) => key % MAX_TRIANGLES);
}

/** Puts two zero bits after each of the low nine bits. */
function spread(x: number): number {
  x &= 0x1ff;
  x = (x | (x << 16)) & 0x030000ff;
  x = (x | (x << 8)) & 0x0300f00f;
  x = (x | (x << 4)) & 0x030c30c3;
  x = (x | (x << 2)) & 0x09249249;
  return x;
}

/** Every point twice, the second time for the back of its triangle. */
function withBackSides(front: Samples): Samples {
  const n = front.n;
  const out: Samples = {
    n: 2 * n,
    pos: new Float64Array(6 * n),
    nrm: new Float32Array(6 * n),
    tri: new Uint32Array(2 * n),
    areaPerSample: front.areaPerSample,
    totalArea: 2 * front.totalArea,
  };
  out.pos.set(front.pos);
  out.pos.set(front.pos, 3 * n);
  out.nrm.set(front.nrm);
  out.nrm.set(
    front.nrm.map((v) => -v),
    3 * n,
  );
  out.tri.set(front.tri);
  out.tri.set(front.tri, n);
  return out;
}
