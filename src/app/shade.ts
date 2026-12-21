/**
 * What colours the model as it is drawn: how many cameras see each place, made even over the
 * surface, and how open each place lies. It is for looking at only; no number comes from here.
 */
import { getBit } from '../core/bits.ts';
import { type Camera, DEG } from '../core/camera.ts';
import type { Bounds } from '../core/mesh.ts';
import type { RayVisibility } from '../core/providers.ts';
import { makeRng } from '../core/rng.ts';
import type { Samples } from '../core/sampling.ts';
import { cameraSpace, candidateCameras, FULL_AZIMUTH, FULL_ELEVATION } from '../core/space.ts';
import { prepareView, rowOf, type SeenRule } from '../core/visibility.ts';
import type { Corners } from './display.ts';

/** What is asked about the middle of each triangle drawn. */
export interface Pieces {
  centres: Samples;
  /** The normal the light falls on there, xyz as signed bytes: that of the rounded surface. */
  facing: Int8Array;
  corners: Corners;
}

/** For each triangle drawn. */
export interface Counted {
  /** How many of the cameras see its middle, by the rule of the plan to the letter. */
  seen: Uint8Array<ArrayBuffer>;
  /** The same for the eye: from 1 (0) to 4 (255) cameras, and between as one comes into sight. */
  tone: Uint8Array<ArrayBuffer>;
}

/** Over how many degrees about the largest incidence a camera comes to count. */
const EASE = 12;
const MOST = 4;

export async function countCameras(
  { centres, facing }: Pieces,
  cameras: Camera[],
  rule: SeenRule,
  rays: RayVisibility,
  progress: (done: number, total: number) => void,
): Promise<Counted> {
  // Asked a little past the limit of incidence, which is then told from the answer: near the
  // limit the facets of a round surface fall on either side of it, and the eye is spared that.
  const beyond = Math.min(90, rule.maxIncidence + EASE / 2);
  const vis = await rays.matrix(centres, cameras, { ...rule, maxIncidence: beyond }, progress);
  const { n, pos, nrm } = centres;
  const seen = new Uint8Array(n);
  const sum = new Float32Array(n);
  const from = Math.cos(beyond * DEG);
  const to = Math.cos((Math.min(rule.maxIncidence, 90 - EASE / 2) - EASE / 2) * DEG);
  for (const [c, camera] of cameras.entries()) {
    const row = rowOf(vis, c);
    const { px, py, pz, either, cosMin } = prepareView(camera, rule);
    for (let i = 0; i < n; i++) {
      if (!getBit(row, i)) continue;
      const k = 3 * i;
      const dx = pos[k] - px;
      const dy = pos[k + 1] - py;
      const dz = pos[k + 2] - pz;
      const range = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const tx = -dx / range;
      const ty = -dy / range;
      const tz = -dz / range;
      const flat = nrm[k] * tx + nrm[k + 1] * ty + nrm[k + 2] * tz;
      if ((either ? Math.abs(flat) : flat) >= cosMin && seen[i] < 255) seen[i]++;
      const round = (facing[k] * tx + facing[k + 1] * ty + facing[k + 2] * tz) / 127;
      sum[i] += smoothstep(from, to, either ? Math.abs(round) : round);
    }
  }
  const tone = new Uint8Array(n);
  for (let i = 0; i < n; i++)
    tone[i] = Math.round((255 * (clamp(sum[i], 1, MOST) - 1)) / (MOST - 1));
  return { seen, tone };
}

/** Rounds of evening out: each carries what a triangle has to those beside it. */
const TONE_ROUNDS = 3;
/** The three corners of a triangle, as `coverOf` writes them and the shader reads them. */
const CORNERS = [0, 127, 255];
const LIGHT_ROUNDS = 2;

/**
 * Four bytes for each corner drawn: the tone there; how much of what lies round it no camera
 * sees; how much more of that the triangle itself has than its corners in the mean, from -1 (1)
 * to 1 (255), so that one alone is not lost among its neighbours; which of its corners it is.
 */
export function coverOf(corners: Corners, { seen, tone }: Counted): Uint8Array<ArrayBuffer> {
  const { ids } = corners;
  const missed = new Float32Array(seen.length);
  for (let t = 0; t < missed.length; t++) missed[t] = seen[t] === 0 ? 255 : 0;
  const tones = evenedOut(corners, tone, TONE_ROUNDS);
  const misses = evenedOut(corners, missed, 1);
  const out = new Uint8Array(4 * ids.length);
  for (let t = 0; t < missed.length; t++) {
    const i = 3 * t;
    const mean = (misses[ids[i]] + misses[ids[i + 1]] + misses[ids[i + 2]]) / 3;
    for (let k = 0; k < 3; k++) {
      const at = 4 * (i + k);
      out[at] = tones[ids[i + k]] + 0.5;
      out[at + 1] = misses[ids[i + k]] + 0.5;
      out[at + 2] = 128.5 + (127 * (missed[t] - mean)) / 255;
      out[at + 3] = CORNERS[k];
    }
  }
  return out;
}

/** For each corner drawn, how open it lies: 0 to 127. @param open the same of each triangle */
export function lightOf(corners: Corners, open: Uint8Array): Uint8Array<ArrayBuffer> {
  const { ids } = corners;
  const known = Float32Array.from(open, (value) => (value === UNASKED ? 0 : 1));
  const asked = known.reduce((sum, one) => sum + one, 0);
  // Those between are filled in from around: the fewer were asked, the wider that has to reach.
  const rounds = LIGHT_ROUNDS + Math.ceil(Math.sqrt(open.length / asked) - 1);
  const weights = evenedOut(corners, known, rounds);
  const values = evenedOut(
    corners,
    known.map((one, t) => one * open[t]),
    rounds,
  );
  const out = new Uint8Array(ids.length);
  for (let i = 0; i < ids.length; i++) {
    const weight = weights[ids[i]];
    out[i] = weight > 0 ? values[ids[i]] / weight + 0.5 : 127;
  }
  return out;
}

/** The mean at each corner of the triangles that meet there, gone over a few times. */
function evenedOut({ ids, count }: Corners, values: ArrayLike<number>, rounds: number) {
  const share = new Float32Array(count);
  for (let i = 0; i < ids.length; i++) share[ids[i]]++;
  for (let v = 0; v < count; v++) share[v] = 1 / share[v];
  const own = Float32Array.from(values);
  const out = new Float32Array(count);
  for (let round = 1; ; round++) {
    out.fill(0);
    for (let t = 0, i = 0; t < own.length; t++, i += 3) {
      out[ids[i]] += own[t];
      out[ids[i + 1]] += own[t];
      out[ids[i + 2]] += own[t];
    }
    for (let v = 0; v < count; v++) out[v] *= share[v];
    if (round >= rounds) return out;
    for (let t = 0, i = 0; t < own.length; t++, i += 3)
      own[t] = (out[ids[i]] + out[ids[i + 1]] + out[ids[i + 2]]) / 3;
  }
}

/** From how many sides it is asked whether a place lies open, and of how many places at most. */
const SIDES = 64;
const ASKED = 150_000;
/** In place of the answer for a triangle that was not asked about. */
const UNASKED = 255;

/** For each triangle drawn, the share of the light from all round that comes to it: 0 to 127. */
export async function openness(
  { centres }: Pieces,
  bounds: Bounds,
  offset: number,
  rays: RayVisibility,
): Promise<Uint8Array<ArrayBuffer>> {
  const space = cameraSpace(bounds, {
    upAxis: 'y',
    lens: { fovY: 40, aspect: 1, ortho: true },
    azimuth: FULL_AZIMUTH,
    elevation: FULL_ELEVATION,
    distance: null,
    frameAll: true,
    free: false,
  });
  const sides = candidateCameras(space, SIDES);
  const rule = { sides: 'front', maxIncidence: 90, minDensity: 0, imageHeight: 1, offset } as const;
  const which = someOf(centres.n, ASKED);
  const asked = pick(centres, which);
  const vis = await rays.matrix(asked, sides, rule);
  const { n, nrm } = asked;
  const all = new Float32Array(n);
  const come = new Float32Array(n);
  for (const [c, camera] of sides.entries()) {
    const row = rowOf(vis, c);
    const { fx, fy, fz } = prepareView(camera, rule);
    for (let i = 0; i < n; i++) {
      const cos = -(nrm[3 * i] * fx + nrm[3 * i + 1] * fy + nrm[3 * i + 2] * fz);
      if (cos <= 0) continue;
      all[i] += cos;
      if (getBit(row, i)) come[i] += cos;
    }
  }
  const out = new Uint8Array(centres.n).fill(UNASKED);
  for (let i = 0; i < n; i++)
    out[which[i]] = all[i] > 0 ? Math.round((127 * come[i]) / all[i]) : 127;
  return out;
}

/** About `most` of `n` numbers, one from each stretch of them, not always at the same place. */
function someOf(n: number, most: number): Uint32Array {
  const stretch = Math.max(1, n / most);
  const random = makeRng(1);
  return Uint32Array.from({ length: Math.floor(n / stretch) }, (_, i) =>
    Math.min(n - 1, Math.floor((i + random()) * stretch)),
  );
}

function pick(samples: Samples, which: Uint32Array): Samples {
  const triples = <T extends Float64Array | Float32Array>(from: T, to: T) => {
    for (const [i, k] of which.entries())
      for (let axis = 0; axis < 3; axis++) to[3 * i + axis] = from[3 * k + axis];
    return to;
  };
  const n = which.length;
  return {
    ...samples,
    n,
    pos: triples(samples.pos, new Float64Array(3 * n)),
    nrm: triples(samples.nrm, new Float32Array(3 * n)),
    tri: Uint32Array.from(which, (k) => samples.tri[k]),
    areaPerSample: samples.totalArea / n,
  };
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function smoothstep(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}
