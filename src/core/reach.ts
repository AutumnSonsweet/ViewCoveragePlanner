/**
 * What of the surface could be seen at all: the two denominators of coverage below all of it.
 * Both are lower estimates: what only a sliver of directions sees may be passed over. With 1024
 * lines of sight that is, with 95 % confidence, less than 0.3 % of the directions it faces.
 */
import { type Bits, both, clearFrom, orInto, unionOf } from './bits.ts';
import type { Camera } from './camera.ts';
import type { RayVisibility } from './providers.ts';
import type { Samples } from './sampling.ts';
import type { Scene } from './scene.ts';
import type { CameraSpace } from './space.ts';
import type { Ball } from './standing.ts';
import type { SeenRule } from './visibility.ts';

export interface Search {
  scene: Scene;
  samples: Samples;
  rays: RayVisibility;
  space: CameraSpace;
  rule: SeenRule;
  /** Lines of sight tried for a sample. */
  lines: number;
}

/**
 * The samples that can be seen from outside the model: those with a straight line that leads
 * clear of it. No constraint has a part in it, so it may be asked before any is known.
 * @param mask the samples to ask about
 */
export function exteriorOf(search: Search, mask: Bits): Promise<Bits> {
  const { samples, rays, scene, space, rule, lines } = search;
  const anyAngle = { ...rule, maxIncidence: 90, minDensity: 0 };
  const target = { ...ballOf(scene), space };
  return rays.probe(samples, target, anyAngle, lines, mask, 'outside');
}

/**
 * Of the exterior, the samples a camera tried sees, and those any camera allowed could see.
 * @param candidates the cameras the constraints allow that were tried
 * @param seen samples known to be seen by a camera
 */
export async function reachableOf(
  search: Search,
  exterior: Bits,
  candidates: Camera[],
  seen: Bits,
): Promise<{ byCameras: Bits; reachable: Bits }> {
  const { samples, rays, scene, space, rule, lines } = search;
  const { n } = samples;
  const byCameras = both(seen, exterior);
  const left = () => {
    const rest = exterior.slice();
    clearFrom(rest, byCameras);
    return rest;
  };
  orInto(byCameras, await rays.seenByAny(samples, candidates, rule, left()));
  const target = { ...ballOf(scene), space };
  const probed = await rays.probe(samples, target, rule, lines, left(), 'reachable');
  return { byCameras, reachable: unionOf(n, byCameras, probed) };
}

/** A sphere that holds the whole model with a little to spare. */
export function ballOf({ bounds }: Scene): Ball {
  return { center: bounds.center, radius: bounds.radius * 1.001 };
}
