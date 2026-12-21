/**
 * The two loops the planner spends its time in, in AssemblyScript: whether a line of sight is
 * blocked (`occluder` in src/core/bvh.ts) and which samples a camera sees (`visibleRow` in
 * src/core/visibility.ts). The answers are those of the TypeScript, bit for bit: what decides is
 * the same arithmetic in the same order, in float64. Only the way to it is shorter: the tree has
 * four children to a node, and their boxes are tested together in float32, each a little larger
 * than it is, so that no leaf the float64 test would enter is passed by.
 *
 * `npm run build:wasm` compiles this into src/core/rays-wasm.ts.
 *
 * A node is 128 bytes: the minima of its children's boxes in x, y and z and then the maxima, four
 * float32 each; for a leaf its first triangle slot and how many there are, for any other child
 * where its node is and 0.
 */

/** From the minima of a node to its maxima, on any axis. */
const MAXIMA: usize = 48;
const REF: usize = 96;
const COUNT: usize = 112;

/** Edges count as part of a triangle, as in bvh.ts. */
const EDGE: f64 = 1e-12;
/** What rounding in float32 may take from the far end of a box. */
const STRETCH: f32 = 1.000002;
const STEEPEST: f64 = 1e18;

/** From here on the memory is the caller's. */
export const FREE: usize = __heap_base;

/** Children still to visit: at most three more for each level of the tree. */
const stack: usize = memory.data(4 * 4 * 128);

let nodes: usize = 0;
let tri: usize = 0;
let triId: usize = 0;
/** How far the corner of a box or the start of a ray may be off in float32. */
let slack: f32 = 0;

let pos: usize = 0;
let nrm: usize = 0;
let owner: usize = 0;
let count: i32 = 0;

export function setTree(nodesAt: usize, triAt: usize, triIdAt: usize, slackOf: f32): void {
  nodes = nodesAt;
  tri = triAt;
  triId = triIdAt;
  slack = slackOf;
}

export function setSamples(posAt: usize, nrmAt: usize, ownerAt: usize, n: i32): void {
  pos = posAt;
  nrm = nrmAt;
  owner = ownerAt;
  count = n;
}

/** `hitDistance(...) >= 0` of bvh.ts, from 0 to `tmax`. */
function hits(s: i32, ox: f64, oy: f64, oz: f64, dx: f64, dy: f64, dz: f64, tmax: f64): bool {
  const p = tri + 36 * (s as usize);
  const ax: f64 = load<f32>(p);
  const ay: f64 = load<f32>(p, 4);
  const az: f64 = load<f32>(p, 8);
  const e1x: f64 = (load<f32>(p, 12) as f64) - ax;
  const e1y: f64 = (load<f32>(p, 16) as f64) - ay;
  const e1z: f64 = (load<f32>(p, 20) as f64) - az;
  const e2x: f64 = (load<f32>(p, 24) as f64) - ax;
  const e2y: f64 = (load<f32>(p, 28) as f64) - ay;
  const e2z: f64 = (load<f32>(p, 32) as f64) - az;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (det === 0) return false;
  const inv = 1 / det;
  const sx = ox - ax;
  const sy = oy - ay;
  const sz = oz - az;
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < -EDGE || u > 1 + EDGE) return false;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < -EDGE || u + v > 1 + EDGE) return false;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 0 && t < tmax;
}

/** `entersBox` of bvh.ts, from 0 to `tmax`, for a child of a node. */
function enters(box: usize, ox: f64, oy: f64, oz: f64, ix: f64, iy: f64, iz: f64, tmax: f64): bool {
  let lo: f64 = 0;
  let hi = tmax;
  let t0 = ((load<f32>(box) as f64) - ox) * ix;
  let t1 = ((load<f32>(box, 48) as f64) - ox) * ix;
  if (t0 > t1) {
    const t = t0;
    t0 = t1;
    t1 = t;
  }
  if (t0 > lo) lo = t0;
  if (t1 < hi) hi = t1;
  t0 = ((load<f32>(box, 16) as f64) - oy) * iy;
  t1 = ((load<f32>(box, 64) as f64) - oy) * iy;
  if (t0 > t1) {
    const t = t0;
    t0 = t1;
    t1 = t;
  }
  if (t0 > lo) lo = t0;
  if (t1 < hi) hi = t1;
  t0 = ((load<f32>(box, 32) as f64) - oz) * iz;
  t1 = ((load<f32>(box, 80) as f64) - oz) * iz;
  if (t0 > t1) {
    const t = t0;
    t0 = t1;
    t1 = t;
  }
  if (t0 > lo) lo = t0;
  if (t1 < hi) hi = t1;
  return lo <= hi;
}

function inverse(i: f64): v128 {
  return f32x4.splat(Math.min(Math.max(i, -STEEPEST), STEEPEST) as f32);
}

/** `occluder` of bvh.ts. */
export function occluder(
  ox: f64,
  oy: f64,
  oz: f64,
  dx: f64,
  dy: f64,
  dz: f64,
  tmax: f64,
  skip: i32,
  first: i32,
): i32 {
  if (first >= 0 && load<i32>(triId + 4 * (first as usize)) !== skip) {
    if (hits(first, ox, oy, oz, dx, dy, dz, tmax)) return first;
  }
  const ix = 1 / dx;
  const iy = 1 / dy;
  const iz = 1 / dz;
  const wx = inverse(ix);
  const wy = inverse(iy);
  const wz = inverse(iz);
  // For each axis where in a node the planes the ray meets first are, and those it meets last;
  // and the start of the ray, moved so that the first come nearer and the last farther.
  const back = -slack;
  const nearX: usize = ix > 0 ? 0 : MAXIMA;
  const nearY: usize = iy > 0 ? 16 : 16 + MAXIMA;
  const nearZ: usize = iz > 0 ? 32 : 32 + MAXIMA;
  const farX: usize = ix > 0 ? MAXIMA : 0;
  const farY: usize = iy > 0 ? 16 + MAXIMA : 16;
  const farZ: usize = iz > 0 ? 32 + MAXIMA : 32;
  const nx = f32x4.splat((ox as f32) + (ix > 0 ? slack : back));
  const ny = f32x4.splat((oy as f32) + (iy > 0 ? slack : back));
  const nz = f32x4.splat((oz as f32) + (iz > 0 ? slack : back));
  const fx = f32x4.splat((ox as f32) + (ix > 0 ? back : slack));
  const fy = f32x4.splat((oy as f32) + (iy > 0 ? back : slack));
  const fz = f32x4.splat((oz as f32) + (iz > 0 ? back : slack));
  const zero = f32x4.splat(0);
  const stretch = f32x4.splat(STRETCH);
  const end = f32x4.splat((tmax as f32) * STRETCH);

  let top = stack;
  let node = nodes;
  while (true) {
    const near = f32x4.max(
      f32x4.max(f32x4.mul(f32x4.sub(v128.load(node + nearX), nx), wx), zero),
      f32x4.max(
        f32x4.mul(f32x4.sub(v128.load(node + nearY), ny), wy),
        f32x4.mul(f32x4.sub(v128.load(node + nearZ), nz), wz),
      ),
    );
    const far = f32x4.min(
      f32x4.min(f32x4.mul(f32x4.sub(v128.load(node + farX), fx), wx), end),
      f32x4.min(
        f32x4.mul(f32x4.sub(v128.load(node + farY), fy), wy),
        f32x4.mul(f32x4.sub(v128.load(node + farZ), fz), wz),
      ),
    );
    let open = i32x4.bitmask(f32x4.le(near, f32x4.mul(far, stretch)));
    while (open !== 0) {
      const child = node + 4 * (ctz(open) as usize);
      open &= open - 1;
      const size = load<i32>(child, COUNT);
      if (size === 0) {
        store<u32>(top, load<u32>(child, REF));
        top += 4;
        continue;
      }
      if (!enters(child, ox, oy, oz, ix, iy, iz, tmax)) continue;
      const from = load<i32>(child, REF);
      for (let s = from; s < from + size; s++) {
        if (load<i32>(triId + 4 * (s as usize)) === skip) continue;
        if (hits(s, ox, oy, oz, dx, dy, dz, tmax)) return s;
      }
    }
    if (top === stack) return -1;
    top -= 4;
    node = load<u32>(top) as usize;
  }
}

/**
 * `visibleRow` of visibility.ts for a camera laid out as in `packView`: one bit for each sample,
 * to `out`. With `mask` not 0, only for the samples set there.
 */
export function visibleRow(view: usize, mask: usize, out: usize): void {
  const vx = load<f64>(view);
  const vy = load<f64>(view, 8);
  const vz = load<f64>(view, 16);
  const fx = load<f64>(view, 24);
  const fy = load<f64>(view, 32);
  const fz = load<f64>(view, 40);
  const rx = load<f64>(view, 48);
  const ry = load<f64>(view, 56);
  const rz = load<f64>(view, 64);
  const ux = load<f64>(view, 72);
  const uy = load<f64>(view, 80);
  const uz = load<f64>(view, 88);
  const halfX = load<f64>(view, 96);
  const halfY = load<f64>(view, 104);
  const nearest = load<f64>(view, 112);
  const farthest = load<f64>(view, 120);
  const pixels = load<f64>(view, 128);
  const cosMin = load<f64>(view, 136);
  const minDensity = load<f64>(view, 144);
  const offset = load<f64>(view, 152);
  const ortho = load<f64>(view, 160) !== 0;
  const either = load<f64>(view, 168) !== 0;
  const facing = !ortho && !either;
  let blocker: i32 = -1;

  for (let w = 0; 32 * w < count; w++) {
    const todo: u32 = mask ? load<u32>(mask + 4 * (w as usize)) : 0xffffffff;
    let bits: u32 = 0;
    if (todo !== 0) {
      const last = min(32, count - 32 * w);
      for (let j = 0; j < last; j++) {
        if (!(todo & (1 << j))) continue;
        const i = 32 * w + j;
        const p = pos + 24 * (i as usize);
        const n = nrm + 12 * (i as usize);
        const px = load<f64>(p);
        const py = load<f64>(p, 8);
        const pz = load<f64>(p, 16);
        let nx: f64 = load<f32>(n);
        let ny: f64 = load<f32>(n, 4);
        let nz: f64 = load<f32>(n, 8);
        const dx = px - vx;
        const dy = py - vy;
        const dz = pz - vz;
        // Turned away: no need to work out by how much.
        if (facing && nx * dx + ny * dy + nz * dz >= 0) continue;
        const depth = dx * fx + dy * fy + dz * fz;
        if (!(depth > nearest && depth < farthest)) continue;
        const x = dx * rx + dy * ry + dz * rz;
        const y = dx * ux + dy * uy + dz * uz;
        let tx: f64;
        let ty: f64;
        let tz: f64;
        let range: f64;
        if (ortho) {
          if (Math.abs(x) > halfX || Math.abs(y) > halfY) continue;
          tx = -fx;
          ty = -fy;
          tz = -fz;
          range = depth;
        } else {
          if (Math.abs(x) > depth * halfX || Math.abs(y) > depth * halfY) continue;
          range = Math.sqrt(dx * dx + dy * dy + dz * dz);
          tx = -dx / range;
          ty = -dy / range;
          tz = -dz / range;
        }
        let cos = nx * tx + ny * ty + nz * tz;
        if (cos < 0) {
          if (!either) continue;
          cos = -cos;
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        if (cos < cosMin) continue;
        if (minDensity > 0) {
          const density = ortho ? pixels * cos : (pixels * cos) / depth;
          if (density < minDensity) continue;
        }
        const hit = occluder(
          px + nx * offset,
          py + ny * offset,
          pz + nz * offset,
          tx,
          ty,
          tz,
          range,
          load<i32>(owner + 4 * (i as usize)),
          blocker,
        );
        if (hit >= 0) blocker = hit;
        else bits |= 1 << j;
      }
    }
    store<u32>(out + 4 * (w as usize), bits);
  }
}
