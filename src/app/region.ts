/** Where most of a set of samples lie together, for turning the view to them. */
import { normalize, sub } from '../core/camera.ts';
import type { Bounds, Vec3 } from '../core/mesh.ts';
import type { Samples } from '../core/sampling.ts';

export interface Region {
  center: Vec3;
  /** The way the surface there faces, on the whole. */
  normal: Vec3;
  /** Of a sphere around the centre that holds the region. */
  radius: number;
  /** The samples in it, as a share of the set. */
  share: number;
}

/** Cells to the radius of the model: samples in cells that touch are taken to lie together. */
const CELLS = 12;

export function regionOf(samples: Samples, which: Uint32Array, bounds: Bounds): Region {
  const size = bounds.radius / CELLS;
  const span = 4 * CELLS + 8;
  const keyOf = (i: number) => {
    let key = 0;
    for (let axis = 0; axis < 3; axis++) {
      const cell = Math.floor((samples.pos[3 * i + axis] - bounds.min[axis]) / size) + 1;
      key = key * span + cell;
    }
    return key;
  };
  const cells = new Map<number, number[]>();
  for (const i of which) {
    const key = keyOf(i);
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  }

  // The largest group of cells that touch, across corners as well.
  let largest: number[] = [];
  while (cells.size > 0) {
    const [first] = cells.keys();
    const queue = [first];
    const group: number[] = [];
    while (queue.length > 0) {
      const key = queue.pop() as number;
      const cell = cells.get(key);
      if (!cell) continue;
      cells.delete(key);
      for (const i of cell) group.push(i);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) queue.push(key + (dx * span + dy) * span + dz);
    }
    if (group.length > largest.length) largest = group;
  }

  const center: Vec3 = [0, 0, 0];
  const normal: Vec3 = [0, 0, 0];
  for (const i of largest) {
    for (let axis = 0; axis < 3; axis++) {
      center[axis] += samples.pos[3 * i + axis] / largest.length;
      normal[axis] += samples.nrm[3 * i + axis] / largest.length;
    }
  }
  let radius = 0;
  for (const i of largest)
    radius = Math.max(radius, Math.hypot(...sub(samples.pos.subarray(3 * i, 3 * i + 3), center)));
  // Surface that faces every way at once has no side of its own: it is looked at from outside.
  const outwards = sub(center, bounds.center);
  const facing =
    Math.hypot(...normal) > 0.3 ? normal : Math.hypot(...outwards) > 0 ? outwards : [0, 0, 1];
  return {
    center,
    normal: normalize(facing),
    radius: Math.max(radius, size),
    share: largest.length / which.length,
  };
}
