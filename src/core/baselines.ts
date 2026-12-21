/**
 * The camera layouts people use without planning, to compare a plan against: evenly spread, one
 * turntable ring, and the fixed sets of 4, 6, 8 and 12. Only those the constraints allow.
 */

import { type Camera, DEG, directionOf, orbitCamera } from './camera.ts';
import { allowsDirection, type CameraSpace, type Direction, spreadDirections } from './space.ts';
import * as trig from './trig.ts';

export type BaselineId =
  'uniform' | 'ring' | 'tetrahedron' | 'six-sides' | 'cube-corners' | 'icosahedron';

export interface Baseline {
  id: BaselineId;
  cameras: Camera[];
  /** The elevation of the ring, in degrees. */
  elevation?: number;
}

/** The elevation of a turntable ring when the limits leave a choice. */
const RING_ELEVATION = 20;
/** Elevation of a cube corner seen from the centre. */
const CORNER = trig.asin(1 / Math.sqrt(3)) / DEG;

const FIXED: Partial<Record<number, { id: BaselineId; directions: Direction[] }>> = {
  4: {
    id: 'tetrahedron',
    directions: [at(0, 90), ...[0, 120, -120].map((az) => at(az, -trig.asin(1 / 3) / DEG))],
  },
  6: {
    id: 'six-sides',
    directions: [at(0, 0), at(180, 0), at(90, 0), at(-90, 0), at(0, 90), at(0, -90)],
  },
  8: {
    id: 'cube-corners',
    directions: [45, 135, -135, -45].flatMap((az) => [at(az, CORNER), at(az, -CORNER)]),
  },
  12: {
    id: 'icosahedron',
    directions: [
      at(0, 90),
      at(0, -90),
      ...[0, 72, 144, -144, -72].map((az) => at(az, trig.atan2(1, 2) / DEG)),
      ...[36, 108, 180, -108, -36].map((az) => at(az, -trig.atan2(1, 2) / DEG)),
    ],
  },
};

function at(azimuth: number, elevation: number): Direction {
  return { azimuth, elevation };
}

/** `n` directions at one elevation, evenly spaced over the azimuths allowed. */
export function ringDirections(
  n: number,
  azimuth: [number, number],
  elevation: number,
): Direction[] {
  const span = azimuth[1] - azimuth[0];
  const full = span >= 360 - 1e-9;
  return Array.from({ length: n }, (_, i) =>
    at(azimuth[0] + (full ? (span * i) / n : (span * (i + 0.5)) / n), elevation),
  );
}

/** The layouts of `n` cameras the space allows, all at its nearest distance. */
export function baselines(space: CameraSpace, n: number): Baseline[] {
  const distance = space.distances[0];
  const cameras = (directions: Direction[]) =>
    directions.map((d) => orbitCamera(space, d.azimuth, d.elevation, distance));
  const [low, high] = space.elevation;
  const ringAt = Math.min(high, Math.max(low, RING_ELEVATION));
  const out: Baseline[] = [];
  if (low < high) {
    out.push({
      id: 'uniform',
      cameras: cameras(spreadDirections(n, space.azimuth, space.elevation)),
    });
  }
  out.push({
    id: 'ring',
    elevation: ringAt,
    cameras: cameras(ringDirections(n, space.azimuth, ringAt)),
  });
  const fixed = FIXED[n];
  if (
    fixed?.directions.every((d) =>
      allowsDirection(space, directionOf(d.azimuth, d.elevation, space.upAxis)),
    )
  ) {
    out.push({ id: fixed.id, cameras: cameras(fixed.directions) });
  }
  return out;
}
