/**
 * Which samples a camera sees. A sample is seen when it
 *   1. faces the camera: the angle between its normal and the line to the camera is under 90
 *      degrees and within `maxIncidence` (with `sides: 'either'` the back counts as well),
 *   2. is in the picture: inside the frame and between the clip distances,
 *   3. is drawn finely enough, if `minDensity` asks: pixels per model unit, along the direction
 *      in which the surface is most foreshortened, = focal length in pixels x cos(incidence) / depth,
 *   4. is not hidden: nothing lies on the line from it to the camera. Every triangle blocks,
 *      whichever way it faces.
 */

import { type Bits, makeBits, orInto, wordsFor } from './bits.ts';
import { type Bvh, occluder } from './bvh.ts';
import { type Camera, cameraBasis, DEG } from './camera.ts';
import type { Samples } from './sampling.ts';
import * as trig from './trig.ts';

export interface SeenRule {
  /** `front`: only the side the winding order faces. `either`: seeing one side is enough. */
  sides: 'front' | 'either';
  /** Largest angle between normal and line of sight, in degrees. 90: being in the picture is enough. */
  maxIncidence: number;
  /** Fewest pixels per model unit; 0 for no limit. */
  minDensity: number;
  /** Height of the picture in pixels, which `minDensity` is measured against. */
  imageHeight: number;
  /** How far off the surface a line of sight starts, so that it clears its own triangle's neighbours. */
  offset: number;
}

/** The offset that suits a model of this size: beyond float32 rounding, far below any feature. */
export function rayOffset(diagonal: number): number {
  return 1e-6 * diagonal;
}

/** A camera and a rule, worked out once for all the samples they are tried on. */
export interface View {
  px: number;
  py: number;
  pz: number;
  fx: number;
  fy: number;
  fz: number;
  rx: number;
  ry: number;
  rz: number;
  ux: number;
  uy: number;
  uz: number;
  ortho: boolean;
  /** Perspective: tangent of half the field of view. Orthographic: half the size of the view. */
  halfX: number;
  halfY: number;
  near: number;
  far: number;
  /** Pixels per model unit at depth 1 (perspective) or anywhere (orthographic). */
  pixels: number;
  either: boolean;
  cosMin: number;
  minDensity: number;
  offset: number;
  /** The leaf slot that hid the last sample: tried first for the next. */
  blocker: number;
}

export function prepareView(camera: Camera, rule: SeenRule): View {
  const b = cameraBasis(camera);
  const ortho = camera.orthoHalfHeight !== undefined;
  const halfY = ortho ? (camera.orthoHalfHeight as number) : trig.tan((camera.fovY * DEG) / 2);
  return {
    px: camera.position[0],
    py: camera.position[1],
    pz: camera.position[2],
    fx: b.forward[0],
    fy: b.forward[1],
    fz: b.forward[2],
    rx: b.right[0],
    ry: b.right[1],
    rz: b.right[2],
    ux: b.up[0],
    uy: b.up[1],
    uz: b.up[2],
    ortho,
    halfX: halfY * camera.aspect,
    halfY,
    near: camera.near ?? 0,
    far: camera.far ?? Infinity,
    pixels: rule.imageHeight / 2 / halfY,
    either: rule.sides === 'either',
    // Never exactly edge-on: a surface seen at 90 degrees has no size in the picture.
    cosMin: Math.max(trig.cos(Math.min(rule.maxIncidence, 90) * DEG), 1e-9),
    minDensity: rule.minDensity,
    offset: rule.offset,
    blocker: -1,
  };
}

/** Whether the view sees the point `p` of triangle `triangle`, whose normal is `n`. */
export function sees(
  bvh: Bvh,
  view: View,
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
  triangle: number,
): boolean {
  const dx = px - view.px;
  const dy = py - view.py;
  const dz = pz - view.pz;
  const depth = dx * view.fx + dy * view.fy + dz * view.fz;
  if (!(depth > view.near && depth < view.far)) return false;
  const x = dx * view.rx + dy * view.ry + dz * view.rz;
  const y = dx * view.ux + dy * view.uy + dz * view.uz;
  // The unit vector from the point to where the camera sees it from, and how far that is.
  let tx: number;
  let ty: number;
  let tz: number;
  let range: number;
  if (view.ortho) {
    if (Math.abs(x) > view.halfX || Math.abs(y) > view.halfY) return false;
    tx = -view.fx;
    ty = -view.fy;
    tz = -view.fz;
    range = depth;
  } else {
    if (Math.abs(x) > depth * view.halfX || Math.abs(y) > depth * view.halfY) return false;
    range = Math.sqrt(dx * dx + dy * dy + dz * dz);
    tx = -dx / range;
    ty = -dy / range;
    tz = -dz / range;
  }
  let cos = nx * tx + ny * ty + nz * tz;
  if (cos < 0) {
    if (!view.either) return false;
    cos = -cos;
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  if (cos < view.cosMin) return false;
  if (view.minDensity > 0) {
    const density = view.ortho ? view.pixels * cos : (view.pixels * cos) / depth;
    if (density < view.minDensity) return false;
  }
  const ox = px + nx * view.offset;
  const oy = py + ny * view.offset;
  const oz = pz + nz * view.offset;
  const hit = occluder(bvh, ox, oy, oz, tx, ty, tz, range, triangle, view.blocker);
  if (hit >= 0) view.blocker = hit;
  return hit < 0;
}

/** Fills `out` with the samples the camera sees; with a `mask`, only its samples are tried. */
export function visibleRow(
  bvh: Bvh,
  samples: Samples,
  camera: Camera,
  rule: SeenRule,
  out: Bits,
  mask?: Bits,
): void {
  const view = prepareView(camera, rule);
  if (bvh.fast) return bvh.fast.visibleRow(samples, view, out, mask);
  const { pos, nrm, tri, n } = samples;
  for (let w = 0; w < out.length; w++) {
    const todo = mask ? mask[w] : 0xffffffff;
    let bits = 0;
    if (todo !== 0) {
      const end = Math.min(32, n - 32 * w);
      for (let j = 0; j < end; j++) {
        if (!(todo & (1 << j))) continue;
        const i = 3 * (32 * w + j);
        if (
          sees(
            bvh,
            view,
            pos[i],
            pos[i + 1],
            pos[i + 2],
            nrm[i],
            nrm[i + 1],
            nrm[i + 2],
            tri[32 * w + j],
          )
        ) {
          bits |= 1 << j;
        }
      }
    }
    out[w] = bits;
  }
}

/** Row `c` holds the samples camera `c` sees. */
export interface VisMatrix {
  nCams: number;
  nSamples: number;
  /** Words per row. */
  words: number;
  bits: Uint32Array;
}

export function rowOf(vis: VisMatrix, c: number): Bits {
  return vis.bits.subarray(c * vis.words, (c + 1) * vis.words);
}

/** The rows of `a` and then those of `b`, for the same samples. */
export function joinRows(a: VisMatrix, b: VisMatrix): VisMatrix {
  const bits = new Uint32Array(a.bits.length + b.bits.length);
  bits.set(a.bits);
  bits.set(b.bits, a.bits.length);
  return { nCams: a.nCams + b.nCams, nSamples: a.nSamples, words: a.words, bits };
}

/**
 * The samples that at least `k` of the rows `from` to `rows` see. One set per count is kept: a
 * row moves each sample it sees up from the set it is in to the next.
 */
export function seenAtLeast(vis: VisMatrix, k: number, rows = vis.nCams, from = 0): Bits {
  const levels = Array.from({ length: k }, () => new Uint32Array(vis.words));
  for (let r = from; r < rows; r++) {
    const row = rowOf(vis, r);
    for (let j = k - 1; j > 0; j--) {
      const below = levels[j - 1];
      const level = levels[j];
      for (let w = 0; w < vis.words; w++) level[w] |= below[w] & row[w];
    }
    const first = levels[0];
    for (let w = 0; w < vis.words; w++) first[w] |= row[w];
  }
  return levels[k - 1];
}

export function visMatrix(
  bvh: Bvh,
  samples: Samples,
  cameras: Camera[],
  rule: SeenRule,
  mask?: Bits,
): VisMatrix {
  const words = wordsFor(samples.n);
  const vis = {
    nCams: cameras.length,
    nSamples: samples.n,
    words,
    bits: new Uint32Array(cameras.length * words),
  };
  cameras.forEach((camera, c) => {
    visibleRow(bvh, samples, camera, rule, rowOf(vis, c), mask);
  });
  return vis;
}

export function seenByAny(
  bvh: Bvh,
  samples: Samples,
  cameras: Camera[],
  rule: SeenRule,
  mask: Bits,
): Bits {
  const seen = makeBits(samples.n);
  const left = mask.slice();
  const row = makeBits(samples.n);
  for (const camera of cameras) {
    visibleRow(bvh, samples, camera, rule, row, left);
    orInto(seen, row);
    for (let w = 0; w < left.length; w++) left[w] &= ~row[w];
  }
  return seen;
}
