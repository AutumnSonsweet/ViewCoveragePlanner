/**
 * Which empty space around the model joins up with the outside: a grid of cells, those the
 * surface passes through marked, the rest flooded from the border. It needs no normals, so it
 * holds on meshes whose inside and outside cannot be told from the triangles. An opening
 * narrower than a cell counts as closed.
 */

import { type Bvh, occluder } from './bvh.ts';
import type { Bounds } from './mesh.ts';
import type { Scene } from './scene.ts';
import * as trig from './trig.ts';

/** What lies in front of a point of the surface. */
export type Reach = 'outside' | 'sealed' | 'unresolved';

const SEALED = 0;
const SURFACE = 1;
const OUTSIDE = 2;

/** Cells along the longest side of the bounding box, unless asked otherwise. */
export const VOXEL_RESOLUTION = 128;

export interface VoxelGrid {
  nx: number;
  ny: number;
  nz: number;
  cell: number;
  origin: [number, number, number];
  state: Uint8Array;
}

/** The side of a cell of the grid built on these bounds. */
export function cellSize(bounds: Bounds, resolution = VOXEL_RESOLUTION): number {
  const extent = [0, 1, 2].map((k) => bounds.max[k] - bounds.min[k]);
  return Math.max(...extent) / resolution || 1;
}

/** The grid of a scene, built when it is first asked for. */
export function voxelsOf(scene: Scene): VoxelGrid {
  scene.voxels ??= buildVoxelGrid(scene.bvh, scene.bounds);
  return scene.voxels;
}

/** `resolution`: cells along the longest side of the bounding box. */
export function buildVoxelGrid(bvh: Bvh, bounds: Bounds, resolution = VOXEL_RESOLUTION): VoxelGrid {
  const extent = [0, 1, 2].map((k) => bounds.max[k] - bounds.min[k]);
  const cell = cellSize(bounds, resolution);
  // Two empty cells all round, for the flood to start in.
  const pad = 2;
  const [nx, ny, nz] = extent.map((e) => Math.ceil(e / cell) + 2 * pad + 1);
  const origin = bounds.min.map((v) => v - pad * cell) as [number, number, number];
  const state = new Uint8Array(nx * ny * nz);
  const { tri } = bvh;
  const size = [nx, ny, nz];
  const lo = [0, 0, 0];
  const hi = [0, 0, 0];
  const v = new Float64Array(9);
  const half = (cell / 2) * 1.0001;
  for (let p = 0; p < tri.length; p += 9) {
    for (let k = 0; k < 3; k++) {
      const least = Math.min(tri[p + k], tri[p + 3 + k], tri[p + 6 + k]);
      const most = Math.max(tri[p + k], tri[p + 3 + k], tri[p + 6 + k]);
      lo[k] = Math.max(0, Math.floor((least - origin[k]) / cell));
      hi[k] = Math.min(size[k] - 1, Math.floor((most - origin[k]) / cell));
    }
    if (lo[0] === hi[0] && lo[1] === hi[1] && lo[2] === hi[2]) {
      state[(lo[2] * ny + lo[1]) * nx + lo[0]] = SURFACE;
      continue;
    }
    // Only cells near the triangle's plane can touch it. Along the axis the plane is steepest
    // to, those are a few in each column, so columns are walked and not the whole box of cells.
    const nrm = [
      (tri[p + 4] - tri[p + 1]) * (tri[p + 8] - tri[p + 2]) -
        (tri[p + 5] - tri[p + 2]) * (tri[p + 7] - tri[p + 1]),
      (tri[p + 5] - tri[p + 2]) * (tri[p + 6] - tri[p]) -
        (tri[p + 3] - tri[p]) * (tri[p + 8] - tri[p + 2]),
      (tri[p + 3] - tri[p]) * (tri[p + 7] - tri[p + 1]) -
        (tri[p + 4] - tri[p + 1]) * (tri[p + 6] - tri[p]),
    ];
    const size3 = Math.abs(nrm[0]) + Math.abs(nrm[1]) + Math.abs(nrm[2]);
    const a =
      Math.abs(nrm[0]) >= Math.abs(nrm[1]) && Math.abs(nrm[0]) >= Math.abs(nrm[2])
        ? 0
        : Math.abs(nrm[1]) >= Math.abs(nrm[2])
          ? 1
          : 2;
    const b = (a + 1) % 3;
    const c = (a + 2) % 3;
    const offset = nrm[0] * tri[p] + nrm[1] * tri[p + 1] + nrm[2] * tri[p + 2];
    const reach = half * size3;
    const at = [0, 0, 0];
    for (at[c] = lo[c]; at[c] <= hi[c]; at[c]++) {
      for (at[b] = lo[b]; at[b] <= hi[b]; at[b]++) {
        let from = lo[a];
        let to = hi[a];
        if (nrm[a] !== 0) {
          // Where along the column the middle of a cell is within reach of the plane.
          const rest =
            nrm[b] * (origin[b] + (at[b] + 0.5) * cell) +
            nrm[c] * (origin[c] + (at[c] + 0.5) * cell);
          const p1 = (offset - rest - reach) / nrm[a];
          const p2 = (offset - rest + reach) / nrm[a];
          from = Math.max(from, Math.floor((Math.min(p1, p2) - origin[a]) / cell - 0.5 - 1e-6));
          to = Math.min(to, Math.ceil((Math.max(p1, p2) - origin[a]) / cell - 0.5 + 1e-6));
        }
        for (at[a] = from; at[a] <= to; at[a]++) {
          const id = (at[2] * ny + at[1]) * nx + at[0];
          if (state[id] === SURFACE) continue;
          for (let e = 0; e < 9; e++)
            v[e] = tri[p + e] - (origin[e % 3] + (at[e % 3] + 0.5) * cell);
          if (triangleTouchesCube(v, half)) state[id] = SURFACE;
        }
      }
    }
  }

  const queue = new Int32Array(nx * ny * nz);
  let head = 0;
  let tail = 0;
  const reach = (id: number) => {
    if (state[id] === SEALED) {
      state[id] = OUTSIDE;
      queue[tail++] = id;
    }
  };
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1)
          reach((k * ny + j) * nx + i);
      }
    }
  }
  const slab = nx * ny;
  while (head < tail) {
    const id = queue[head++];
    const i = id % nx;
    const j = Math.floor(id / nx) % ny;
    const k = Math.floor(id / slab);
    if (i > 0) reach(id - 1);
    if (i < nx - 1) reach(id + 1);
    if (j > 0) reach(id - nx);
    if (j < ny - 1) reach(id + nx);
    if (k > 0) reach(id - slab);
    if (k < nz - 1) reach(id + slab);
  }
  return { nx, ny, nz, cell, origin, state };
}

/**
 * What a point of space is: in the space joined to the outside (`open`), in a cell the surface
 * passes through (`surface`), or shut in by the surface (`sealed`). Beyond the grid is open.
 */
export function spaceAt(grid: VoxelGrid, p: ArrayLike<number>): 'open' | 'surface' | 'sealed' {
  const { cell, origin, nx, ny, nz } = grid;
  const i = Math.floor((p[0] - origin[0]) / cell);
  const j = Math.floor((p[1] - origin[1]) / cell);
  const k = Math.floor((p[2] - origin[2]) / cell);
  if (!(i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz)) return 'open';
  const state = grid.state[(k * ny + j) * nx + i];
  return state === OUTSIDE ? 'open' : state === SURFACE ? 'surface' : 'sealed';
}

/** The cells around one, nearest first, out to three and a half cells away. */
const NEIGHBOURS: number[][] = [];
for (let k = -3; k <= 3; k++)
  for (let j = -3; j <= 3; j++)
    for (let i = -3; i <= 3; i++) if (trig.norm(i, j, k) <= 3.5) NEIGHBOURS.push([i, j, k]);
NEIGHBOURS.sort(([a, b, c], [i, j, k]) => a * a + b * b + c * c - (i * i + j * j + k * k));

/**
 * The space in front of the point `p` of a triangle, on the side `n` points to: that of the
 * nearest cell free of surface whose middle the point has a clear line to. A cell free of
 * surface lies in one space throughout, so seeing its middle is being in that space. `offset`
 * lifts the start of the line off the triangle, as for any ray. Where no such cell is in sight
 * the answer is a guess, and where the guess finds nothing either, `unresolved`.
 */
export function reachAt(
  grid: VoxelGrid,
  bvh: Bvh,
  p: ArrayLike<number>,
  n: ArrayLike<number>,
  offset: number,
  triangle: number,
): Reach {
  const { cell, origin, nx, ny, nz } = grid;
  const o = [p[0] + n[0] * offset, p[1] + n[1] * offset, p[2] + n[2] * offset];
  const base = o.map((value, axis) => Math.floor((value - origin[axis]) / cell));
  for (const [di, dj, dk] of NEIGHBOURS) {
    const i = base[0] + di;
    const j = base[1] + dj;
    const k = base[2] + dk;
    // Beyond the grid is beyond the model.
    const inside = i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz;
    const state = inside ? grid.state[(k * ny + j) * nx + i] : OUTSIDE;
    if (state === SURFACE) continue;
    const dx = origin[0] + (i + 0.5) * cell - o[0];
    const dy = origin[1] + (j + 0.5) * cell - o[1];
    const dz = origin[2] + (k + 0.5) * cell - o[2];
    if (dx * n[0] + dy * n[1] + dz * n[2] <= 0) continue;
    if (occluder(bvh, o[0], o[1], o[2], dx, dy, dz, 1, triangle) >= 0) continue;
    return state === OUTSIDE ? 'outside' : 'sealed';
  }
  // Nothing free in sight: the surface lies against other surface, or in a gap narrower than a
  // cell. Then it goes by what is beyond, the way it faces: two parts in contact bury each other.
  for (const step of [0.9, 1.6, 2.4, 3.2]) {
    const i = Math.floor((p[0] + n[0] * step * cell - origin[0]) / cell);
    const j = Math.floor((p[1] + n[1] * step * cell - origin[1]) / cell);
    const k = Math.floor((p[2] + n[2] * step * cell - origin[2]) / cell);
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return 'outside';
    const state = grid.state[(k * ny + j) * nx + i];
    if (state !== SURFACE) return state === OUTSIDE ? 'outside' : 'sealed';
  }
  return 'unresolved';
}

/**
 * Whether a triangle, its nine coordinates given from the cube's centre, touches a cube of half
 * side `h`: the separating-axis test of Akenine-Moller.
 */
function triangleTouchesCube(v: Float64Array, h: number): boolean {
  for (let k = 0; k < 3; k++) {
    if (Math.min(v[k], v[3 + k], v[6 + k]) > h || Math.max(v[k], v[3 + k], v[6 + k]) < -h)
      return false;
  }
  const edges = [
    [v[3] - v[0], v[4] - v[1], v[5] - v[2]],
    [v[6] - v[3], v[7] - v[4], v[8] - v[5]],
    [v[0] - v[6], v[1] - v[7], v[2] - v[8]],
  ];
  const separates = (ax: number, ay: number, az: number) => {
    const p0 = ax * v[0] + ay * v[1] + az * v[2];
    const p1 = ax * v[3] + ay * v[4] + az * v[5];
    const p2 = ax * v[6] + ay * v[7] + az * v[8];
    const r = h * (Math.abs(ax) + Math.abs(ay) + Math.abs(az));
    return Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r;
  };
  // The nine axes that are an edge of the triangle crossed with an axis of the cube.
  for (const [ex, ey, ez] of edges) {
    if (separates(0, -ez, ey) || separates(ez, 0, -ex) || separates(-ey, ex, 0)) return false;
  }
  const [e0, e1] = edges;
  const nx = e0[1] * e1[2] - e0[2] * e1[1];
  const ny = e0[2] * e1[0] - e0[0] * e1[2];
  const nz = e0[0] * e1[1] - e0[1] * e1[0];
  return (
    Math.abs(nx * v[0] + ny * v[1] + nz * v[2]) <= h * (Math.abs(nx) + Math.abs(ny) + Math.abs(nz))
  );
}
