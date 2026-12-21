/**
 * A bounding volume hierarchy over the triangles, and what the planner asks of it: two
 * ray queries, and whether the surface comes near a point.
 * Typed arrays only, so that the tree can be shared with worker threads without a copy.
 *
 * A node is 32 bytes (the layout three-mesh-bvh uses), `n` being its index times 8:
 *   f32[n..n+2] box minimum, f32[n+3..n+5] box maximum
 *   leaf:     u32[n+6] first triangle slot, u16[2n+14] count, u16[2n+15] = LEAF
 *   internal: u32[n+6] offset of the right child in nodes, u32[n+7] split axis; the left child
 *             is the next node
 */

import type { FastRays } from './fast-rays.ts';

export interface Bvh {
  nodes: ArrayBufferLike;
  f32: Float32Array;
  u32: Uint32Array;
  u16: Uint16Array;
  /** Nine coordinates per triangle, in leaf order. */
  tri: Float32Array;
  /** Leaf slot to the triangle's index in the mesh. */
  triId: Uint32Array;
  /** The same tree as fast-rays.ts has it, on a thread that asks much of it. */
  fast?: FastRays;
}

export const LEAF = 0xffff;
const BINS = 16;
const MAX_LEAF = 4;
/** With all centroids at one point nothing splits; a leaf may hold this many before it is halved. */
const MAX_UNSPLIT = 4096;
/** Splits by cost may be lopsided this many levels down; 26 more levels halve any list to leaves. */
const MAX_SAH_DEPTH = 64;
const STACK_SIZE = MAX_SAH_DEPTH + 32;

/**
 * Builds the tree by binned surface-area heuristic. Triangles no ray can hit are left out: those
 * with a vertex that is not finite, and those of no area. `shared` puts the result in
 * SharedArrayBuffers.
 */
export function buildBvh(positions: Float32Array, indices: Uint32Array, shared = false): Bvh {
  const nt = indices.length / 3;
  const box = new Float32Array(nt * 6);
  const order = new Uint32Array(nt);
  let count = 0;
  for (let t = 0; t < nt; t++) {
    let finite = true;
    for (let k = 0; k < 3; k++) {
      const x = positions[indices[3 * t] * 3 + k];
      const y = positions[indices[3 * t + 1] * 3 + k];
      const z = positions[indices[3 * t + 2] * 3 + k];
      const lo = Math.min(x, y, z);
      const hi = Math.max(x, y, z);
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) finite = false;
      box[6 * t + k] = lo;
      box[6 * t + 3 + k] = hi;
    }
    if (finite && hasArea(positions, indices, t)) order[count++] = t;
  }

  let capacity = (count >> 1) + 64;
  let scratch = new ArrayBuffer(capacity * 32);
  let f32 = new Float32Array(scratch);
  let u32 = new Uint32Array(scratch);
  let u16 = new Uint16Array(scratch);
  let nNodes = 0;
  const newNode = () => {
    if (nNodes === capacity) {
      capacity = Math.ceil(capacity * 1.5);
      const larger = new ArrayBuffer(capacity * 32);
      new Uint8Array(larger).set(new Uint8Array(scratch));
      scratch = larger;
      f32 = new Float32Array(scratch);
      u32 = new Uint32Array(scratch);
      u16 = new Uint16Array(scratch);
    }
    return nNodes++;
  };

  const binCount = new Uint32Array(BINS);
  const binBox = new Float32Array(BINS * 6);
  const rightArea = new Float64Array(BINS);
  const bounds = new Float32Array(6);
  const centroids = new Float32Array(6);
  const acc = new Float32Array(6);
  const empty = (b: Float32Array, o: number) => {
    b[o] = b[o + 1] = b[o + 2] = Infinity;
    b[o + 3] = b[o + 4] = b[o + 5] = -Infinity;
  };
  const grow = (b: Float32Array, o: number, from: Float32Array, f: number) => {
    for (let k = 0; k < 3; k++) {
      if (from[f + k] < b[o + k]) b[o + k] = from[f + k];
      if (from[f + 3 + k] > b[o + 3 + k]) b[o + 3 + k] = from[f + 3 + k];
    }
  };
  const halfArea = (b: Float32Array) => {
    const dx = b[3] - b[0];
    const dy = b[4] - b[1];
    const dz = b[5] - b[2];
    return dx * dy + dy * dz + dz * dx;
  };
  /** The bin of a triangle along an axis; centroids are kept doubled, as lo + hi. */
  const binOf = (t: number, axis: number, lo: number, scale: number) =>
    Math.min(BINS - 1, ((box[6 * t + axis] + box[6 * t + 3 + axis] - lo) * scale) | 0);

  const build = (start: number, end: number, depth: number): void => {
    const node = newNode();
    const n = node * 8;
    empty(bounds, 0);
    empty(centroids, 0);
    for (let i = start; i < end; i++) {
      const o = order[i] * 6;
      grow(bounds, 0, box, o);
      for (let k = 0; k < 3; k++) {
        const c = box[o + k] + box[o + 3 + k];
        if (c < centroids[k]) centroids[k] = c;
        if (c > centroids[3 + k]) centroids[3 + k] = c;
      }
    }
    f32.set(bounds, n);
    const size = end - start;
    const leaf = () => {
      u32[n + 6] = start;
      u16[2 * n + 14] = size;
      u16[2 * n + 15] = LEAF;
    };
    if (size <= MAX_LEAF) {
      leaf();
      return;
    }

    let bestCost = Infinity;
    let bestAxis = -1;
    let bestBin = -1;
    // Past MAX_SAH_DEPTH the list is halved as it stands, which bounds the depth for any input.
    for (let axis = 0; axis < 3 && depth < MAX_SAH_DEPTH; axis++) {
      const lo = centroids[axis];
      const extent = centroids[3 + axis] - lo;
      if (!(extent > 0)) continue;
      const scale = BINS / extent;
      binCount.fill(0);
      for (let b = 0; b < BINS; b++) empty(binBox, b * 6);
      for (let i = start; i < end; i++) {
        const b = binOf(order[i], axis, lo, scale);
        binCount[b]++;
        grow(binBox, b * 6, box, order[i] * 6);
      }
      empty(acc, 0);
      for (let b = BINS - 1; b > 0; b--) {
        grow(acc, 0, binBox, b * 6);
        rightArea[b] = halfArea(acc);
      }
      empty(acc, 0);
      let left = 0;
      for (let b = 0; b < BINS - 1; b++) {
        grow(acc, 0, binBox, b * 6);
        left += binCount[b];
        if (left === 0 || left === size) continue;
        const cost = left * halfArea(acc) + (size - left) * rightArea[b + 1];
        if (cost < bestCost) {
          bestCost = cost;
          bestAxis = axis;
          bestBin = b;
        }
      }
    }

    let mid = (start + end) >> 1;
    if (bestAxis < 0) {
      if (size <= MAX_UNSPLIT && depth < MAX_SAH_DEPTH) {
        leaf();
        return;
      }
    } else {
      // A leaf when splitting would not pay: one step down costs about one triangle test.
      if (size <= 4 * MAX_LEAF && bestCost / halfArea(bounds) + 1 >= size) {
        leaf();
        return;
      }
      const lo = centroids[bestAxis];
      const scale = BINS / (centroids[3 + bestAxis] - lo);
      let i = start;
      let j = end - 1;
      while (i <= j) {
        if (binOf(order[i], bestAxis, lo, scale) <= bestBin) i++;
        else {
          const t = order[i];
          order[i] = order[j];
          order[j--] = t;
        }
      }
      if (i > start && i < end) mid = i;
    }
    build(start, mid, depth + 1);
    u32[n + 6] = nNodes - node;
    u32[n + 7] = Math.max(bestAxis, 0);
    build(mid, end, depth + 1);
  };
  if (count > 0) build(0, count, 0);
  else u16[2 * newNode() + 15] = LEAF;

  const Buffer = shared ? SharedArrayBuffer : ArrayBuffer;
  const nodes = new Buffer(nNodes * 32);
  new Uint8Array(nodes).set(new Uint8Array(scratch, 0, nNodes * 32));
  const tri = new Float32Array(new Buffer(count * 36));
  const triId = new Uint32Array(new Buffer(count * 4));
  for (let s = 0; s < count; s++) {
    const t = order[s];
    triId[s] = t;
    for (let v = 0; v < 3; v++) {
      const p = indices[3 * t + v] * 3;
      tri[9 * s + 3 * v] = positions[p];
      tri[9 * s + 3 * v + 1] = positions[p + 1];
      tri[9 * s + 3 * v + 2] = positions[p + 2];
    }
  }
  return wrapBvh(nodes, tri, triId);
}

function hasArea(P: Float32Array, I: Uint32Array, t: number): boolean {
  const a = I[3 * t] * 3;
  const b = I[3 * t + 1] * 3;
  const c = I[3 * t + 2] * 3;
  const e1x = P[b] - P[a];
  const e1y = P[b + 1] - P[a + 1];
  const e1z = P[b + 2] - P[a + 2];
  const e2x = P[c] - P[a];
  const e2y = P[c + 1] - P[a + 1];
  const e2z = P[c + 2] - P[a + 2];
  return e1y * e2z - e1z * e2y !== 0 || e1z * e2x - e1x * e2z !== 0 || e1x * e2y - e1y * e2x !== 0;
}

/** The tree from its three buffers, as when they arrive in another thread. */
export function wrapBvh(nodes: ArrayBufferLike, tri: Float32Array, triId: Uint32Array): Bvh {
  return {
    nodes,
    f32: new Float32Array(nodes),
    u32: new Uint32Array(nodes),
    u16: new Uint16Array(nodes),
    tri,
    triId,
  };
}

const stack = new Int32Array(STACK_SIZE + 2);
/** Edges count as part of a triangle: a ray through a shared edge hits and does not leak. */
const EDGE = 1e-12;

/**
 * Where the ray o + t d meets the triangle in leaf slot `s`, or -1 when it misses or `t` is not
 * inside (tmin, tmax). Both sides of a triangle are hit; one of no area never is.
 */
function hitDistance(
  tri: Float32Array,
  s: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  tmin: number,
  tmax: number,
): number {
  const p = 9 * s;
  const ax = tri[p];
  const ay = tri[p + 1];
  const az = tri[p + 2];
  const e1x = tri[p + 3] - ax;
  const e1y = tri[p + 4] - ay;
  const e1z = tri[p + 5] - az;
  const e2x = tri[p + 6] - ax;
  const e2y = tri[p + 7] - ay;
  const e2z = tri[p + 8] - az;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (det === 0) return -1;
  const inv = 1 / det;
  const sx = ox - ax;
  const sy = oy - ay;
  const sz = oz - az;
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < -EDGE || u > 1 + EDGE) return -1;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < -EDGE || u + v > 1 + EDGE) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > tmin && t < tmax ? t : -1;
}

/** Whether the ray can pass through the box of node `n` for some t in (tmin, tmax). */
function entersBox(
  f32: Float32Array,
  n: number,
  ox: number,
  oy: number,
  oz: number,
  ix: number,
  iy: number,
  iz: number,
  tmin: number,
  tmax: number,
): boolean {
  let lo = tmin;
  let hi = tmax;
  let t0 = (f32[n] - ox) * ix;
  let t1 = (f32[n + 3] - ox) * ix;
  if (t0 > t1) {
    const t = t0;
    t0 = t1;
    t1 = t;
  }
  if (t0 > lo) lo = t0;
  if (t1 < hi) hi = t1;
  t0 = (f32[n + 1] - oy) * iy;
  t1 = (f32[n + 4] - oy) * iy;
  if (t0 > t1) {
    const t = t0;
    t0 = t1;
    t1 = t;
  }
  if (t0 > lo) lo = t0;
  if (t1 < hi) hi = t1;
  t0 = (f32[n + 2] - oz) * iz;
  t1 = (f32[n + 5] - oz) * iz;
  if (t0 > t1) {
    const t = t0;
    t0 = t1;
    t1 = t;
  }
  if (t0 > lo) lo = t0;
  if (t1 < hi) hi = t1;
  return lo <= hi;
}

/**
 * The leaf slot of some triangle the segment o + t d, t in (0, tmax), runs into, or -1 when the
 * way is clear. `skip` is a triangle (by mesh index) to pass through: the one the ray starts on.
 * `first` is a slot to try before the tree: neighbouring samples are mostly blocked by the same
 * triangle.
 */
export function occluder(
  bvh: Bvh,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  tmax: number,
  skip = -1,
  first = -1,
): number {
  if (bvh.fast) return bvh.fast.occluder(ox, oy, oz, dx, dy, dz, tmax, skip, first);
  const { f32, u32, u16, tri, triId } = bvh;
  if (first >= 0 && triId[first] !== skip) {
    if (hitDistance(tri, first, ox, oy, oz, dx, dy, dz, 0, tmax) >= 0) return first;
  }
  const ix = 1 / dx;
  const iy = 1 / dy;
  const iz = 1 / dz;
  let sp = 0;
  stack[sp++] = 0;
  while (sp > 0) {
    const n = stack[--sp];
    if (!entersBox(f32, n, ox, oy, oz, ix, iy, iz, 0, tmax)) continue;
    if (u16[2 * n + 15] === LEAF) {
      const end = u32[n + 6] + u16[2 * n + 14];
      for (let s = u32[n + 6]; s < end; s++) {
        if (triId[s] === skip) continue;
        if (hitDistance(tri, s, ox, oy, oz, dx, dy, dz, 0, tmax) >= 0) return s;
      }
    } else {
      stack[sp++] = n + 8;
      stack[sp++] = n + u32[n + 6] * 8;
    }
  }
  return -1;
}

/** Whether any triangle comes nearer to the point `p` than `r`. */
export function surfaceWithin(bvh: Bvh, p: ArrayLike<number>, r: number): boolean {
  const { f32, u32, u16, tri } = bvh;
  const within = r * r;
  let sp = 0;
  stack[sp++] = 0;
  while (sp > 0) {
    const n = stack[--sp];
    let gap = 0;
    for (let k = 0; k < 3; k++) {
      const off = Math.max(f32[n + k] - p[k], p[k] - f32[n + 3 + k], 0);
      gap += off * off;
    }
    if (gap >= within) continue;
    if (u16[2 * n + 15] === LEAF) {
      const end = u32[n + 6] + u16[2 * n + 14];
      for (let s = u32[n + 6]; s < end; s++)
        if (squaredDistance(tri, 9 * s, p) < within) return true;
    } else {
      stack[sp++] = n + 8;
      stack[sp++] = n + u32[n + 6] * 8;
    }
  }
  return false;
}

/** From `p` to the triangle whose nine coordinates start at `at`, squared. */
function squaredDistance(tri: Float32Array, at: number, p: ArrayLike<number>): number {
  // The corner A seen from P, and the edges from A.
  const ax = tri[at] - p[0];
  const ay = tri[at + 1] - p[1];
  const az = tri[at + 2] - p[2];
  const ux = tri[at + 3] - tri[at];
  const uy = tri[at + 4] - tri[at + 1];
  const uz = tri[at + 5] - tri[at + 2];
  const vx = tri[at + 6] - tri[at];
  const vy = tri[at + 7] - tri[at + 1];
  const vz = tri[at + 8] - tri[at + 2];
  const uu = ux * ux + uy * uy + uz * uz;
  const uv = ux * vx + uy * vy + uz * vz;
  const vv = vx * vx + vy * vy + vz * vz;
  const ua = ux * ax + uy * ay + uz * az;
  const va = vx * ax + vy * ay + vz * az;
  // The foot of P on the plane, as A + s U + t V, where it lies inside the triangle.
  const det = uu * vv - uv * uv;
  const s = (uv * va - vv * ua) / det;
  const t = (uv * ua - uu * va) / det;
  const squared = (s: number, t: number) => {
    const x = ax + s * ux + t * vx;
    const y = ay + s * uy + t * vy;
    const z = az + s * uz + t * vz;
    return x * x + y * y + z * z;
  };
  if (s >= 0 && t >= 0 && s + t <= 1) return squared(s, t);
  // Else the nearest point is on one of the edges: AB, AC, or BC.
  const part = (value: number) => Math.max(0, Math.min(1, value));
  const along = part((uu - uv + ua - va) / (uu + vv - 2 * uv));
  return Math.min(
    squared(part(-ua / uu), 0),
    squared(0, part(-va / vv)),
    squared(1 - along, along),
  );
}

export interface Hit {
  /** Distance along the ray, in lengths of its direction. */
  t: number;
  /** The triangle's index in the mesh. */
  triangle: number;
}

/** The nearest triangle along the ray o + t d for t in (tmin, tmax), or `null`. */
export function firstHit(
  bvh: Bvh,
  o: ArrayLike<number>,
  d: ArrayLike<number>,
  tmin = 0,
  tmax = Infinity,
): Hit | null {
  const { f32, u32, u16, tri, triId } = bvh;
  const ix = 1 / d[0];
  const iy = 1 / d[1];
  const iz = 1 / d[2];
  let best = tmax;
  let triangle = -1;
  let sp = 0;
  stack[sp++] = 0;
  while (sp > 0) {
    const n = stack[--sp];
    if (!entersBox(f32, n, o[0], o[1], o[2], ix, iy, iz, tmin, best)) continue;
    if (u16[2 * n + 15] === LEAF) {
      const end = u32[n + 6] + u16[2 * n + 14];
      for (let s = u32[n + 6]; s < end; s++) {
        const t = hitDistance(tri, s, o[0], o[1], o[2], d[0], d[1], d[2], tmin, best);
        if (t >= 0) {
          best = t;
          triangle = triId[s];
        }
      }
    } else {
      // The child on the near side of the split goes on top of the stack.
      const near = d[u32[n + 7]] >= 0 ? n + 8 : n + u32[n + 6] * 8;
      const far = near === n + 8 ? n + u32[n + 6] * 8 : n + 8;
      stack[sp++] = far;
      stack[sp++] = near;
    }
  }
  return triangle >= 0 ? { t: best, triangle } : null;
}
