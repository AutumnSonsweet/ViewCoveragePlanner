/**
 * Is there any place at all a sample can be seen from? Asked without the candidate cameras, so
 * that what they miss can be told apart from what cannot be photographed.
 *
 * Lines of sight are tried from the sample outwards, spread evenly over the directions it faces.
 * One that runs clear of the model proves the sample visible from outside; if a camera of the
 * space stands on that line and sees the sample by the rule, it is within reach as well. None in
 * `tries` proves nothing, but bounds it: with 95 % confidence less than 3 / tries of the
 * directions are clear (the rule of three). So what a probe finds is a lower estimate, short by
 * the samples that only a sliver of directions can see.
 */

import { type Bits, getBit, setBit } from './bits.ts';
import { type Bvh, occluder } from './bvh.ts';
import { type Camera, DEG, dot, tangents } from './camera.ts';
import type { Vec3 } from './mesh.ts';
import type { Samples } from './sampling.ts';
import {
  aimedCamera,
  aimedReach,
  allowsDirection,
  type CameraSpace,
  cameraToward,
  mayStand,
} from './space.ts';
import type { Ball } from './standing.ts';
import * as trig from './trig.ts';
import { prepareView, type SeenRule, sees } from './visibility.ts';

/** The sphere holds the whole model: a line that leaves it meets nothing more. */
export interface ProbeTarget extends Ball {
  /** Where cameras may stand. */
  space: CameraSpace;
}

/**
 * What a probe looks for: a clear line to `outside` the model, or one a camera of the space sees
 * the sample along, which makes it `reachable`.
 */
export type Sought = 'outside' | 'reachable';

// The R2 sequence: evenly spread however many of its points are used.
const R2A = 0.7548776662466927;
const R2B = 0.5698402909980532;

/** A camera that proved a sample within reach; `aimed`: one aimed at the surface. */
export type Witness = (sample: number, camera: Camera, aimed: boolean) => void;

/**
 * Sets in `found` the samples of `mask`, within words [fromWord, toWord), for which the probe
 * finds what is `sought`. A sample's lines depend on its index alone, so any split into ranges
 * gives one result. `witness` is told the camera that proved each sample within reach.
 */
export function probeSamples(
  bvh: Bvh,
  samples: Samples,
  target: ProbeTarget,
  rule: SeenRule,
  tries: number,
  mask: Bits,
  sought: Sought,
  fromWord: number,
  toWord: number,
  found: Bits,
  witness?: Witness,
): void {
  const { pos, nrm, tri } = samples;
  const { space } = target;
  const sides = rule.sides === 'either' ? [1, -1] : [1];
  const cosMin = trig.cos(Math.min(rule.maxIncidence, 90) * DEG);
  const blockers = new Int32Array(WAYS ** 3).fill(-1);
  const end = Math.min(samples.n, toWord * 32);
  for (let i = fromWord * 32; i < end; i++) {
    if (!getBit(mask, i)) continue;
    const turn = (Math.imul(i + 1, 2654435761) >>> 0) / 4294967296;
    const p: Vec3 = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
    let done = false;
    for (const side of sides) {
      const n: Vec3 = [nrm[3 * i] * side, nrm[3 * i + 1] * side, nrm[3 * i + 2] * side];
      const [t, b] = tangents(n);
      const o: Vec3 = [
        p[0] + n[0] * rule.offset,
        p[1] + n[1] * rule.offset,
        p[2] + n[2] * rule.offset,
      ];
      const fromCenter: Vec3 = [
        o[0] - target.center[0],
        o[1] - target.center[1],
        o[2] - target.center[2],
      ];
      const fromAim: Vec3 = [
        o[0] - space.center[0],
        o[1] - space.center[1],
        o[2] - space.center[2],
      ];
      const seenBy = (camera: Camera, aimed = false) => {
        const seen = sees(bvh, prepareView(camera, rule), ...p, ...n, tri[i]);
        if (seen) witness?.(i, camera, aimed);
        return seen;
      };
      const seenFrom = (direction: Vec3, distance: number) =>
        seenBy(cameraToward(space, direction, distance));
      for (let k = 0; k < tries && !done; k++) {
        let d = n;
        if (k > 0) {
          // Even in solid angle over the side the sample faces, and never quite edge-on.
          const cos = 1 - ((0.5 + k * R2A) % 1) * (1 - 1e-9);
          const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
          const phi = 2 * Math.PI * ((0.5 + k * R2B + turn) % 1);
          const u = sin * trig.cos(phi);
          const v = sin * trig.sin(phi);
          d = [
            u * t[0] + v * b[0] + cos * n[0],
            u * t[1] + v * b[1] + cos * n[1],
            u * t[2] + v * b[2] + cos * n[2],
          ];
        }
        const exit = sphereExit(fromCenter, d, target.radius);
        if (exit < 0) continue;
        const isClear = () => {
          // What blocked the last line that went much the same way is likely to block this one.
          const way = wayOf(d);
          const hit = occluder(
            bvh,
            o[0],
            o[1],
            o[2],
            d[0],
            d[1],
            d[2],
            exit,
            tri[i],
            blockers[way],
          );
          if (hit >= 0) blockers[way] = hit;
          return hit < 0;
        };
        if (sought === 'outside') {
          done = isClear();
          continue;
        }
        // Where the line is clear all the way out, the cameras that stand on it are asked, unless
        // they would see the sample at too flat an angle, which is the angle of the line. Whether
        // there is such a camera is the cheaper question, so it comes first.
        if (dot(d, n) < cosMin - 1e-9) continue;
        // A camera aimed at the surface may stand on a clear line as far back as it can.
        if (space.aimed) {
          const reach = aimedReach(space, rule, dot(d, n));
          if (reach >= space.aimed.least) {
            if (!isClear()) continue;
            const camera = aimedCamera(space, rule, p, d, reach);
            if (mayStand(bvh, target, space.aimed, camera.position) && seenBy(camera, true)) {
              done = true;
              continue;
            }
          }
        }
        if (space.lens.ortho) {
          // An orthographic camera sees along its own direction: the line must be that direction.
          done = allowsDirection(space, d) && isClear() && seenFrom(d, space.distances[0]);
          continue;
        }
        for (const distance of space.distances) {
          const along = sphereExit(fromAim, d, distance);
          if (along < 0) continue;
          const at: Vec3 = [
            fromAim[0] + along * d[0],
            fromAim[1] + along * d[1],
            fromAim[2] + along * d[2],
          ];
          if (!allowsDirection(space, at)) continue;
          if (!isClear()) break;
          if (seenFrom(at, distance)) {
            done = true;
            break;
          }
        }
      }
      if (done) break;
    }
    if (done) setBit(found, i);
  }
}

/** Directions are told apart to this many steps on each axis. */
const WAYS = 16;

function wayOf(d: Vec3): number {
  const step = (v: number) => Math.min(WAYS - 1, Math.floor((v + 1) * (WAYS / 2)));
  return (step(d[0]) * WAYS + step(d[1])) * WAYS + step(d[2]);
}

/** How far along the ray from `q` (relative to the centre) the sphere of this radius is, or -1. */
function sphereExit(q: Vec3, d: Vec3, radius: number): number {
  const qd = dot(q, d);
  const disc = qd * qd - dot(q, q) + radius * radius;
  if (disc <= 0) return -1;
  const exit = -qd + Math.sqrt(disc);
  return exit > 0 ? exit : -1;
}
