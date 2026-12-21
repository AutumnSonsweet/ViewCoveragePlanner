/** Whether cameras and plans from a file are of the model that is open. */
import { type Camera, cameraBasis, DEG, dot, sub } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';
import { asin, atan2, norm } from '../core/trig.ts';
import type { CamerasRead } from '../export/read.ts';
import { t } from '../text/index.ts';
import type { ModelInfo } from './document.ts';

/** How far two models may be apart in size and place, in R, and still be taken for the same. */
const APART = 0.01;

/** What to say of cameras that look to be of another model; `null`: they do not. */
export function otherModel(
  { cameras, model }: Pick<CamerasRead, 'cameras' | 'model'>,
  { center, radius }: Pick<ModelInfo, 'center' | 'radius'>,
): string | null {
  const middle = center as Vec3;
  if (model) {
    const apart = norm(...sub(model.center, middle));
    if (Math.abs(model.radius - radius) <= APART * radius && apart <= APART * radius) return null;
    return model.file ? t.cameras.otherModelOf(model.file) : t.cameras.otherModel;
  }
  const astray = cameras.filter((camera) => !facing(camera, middle, radius)).length;
  if (2 * astray <= cameras.length) return null;
  return t.cameras.astray(cameras.length, astray);
}

/** Whether any of the model's sphere can be in the picture. */
function facing(camera: Camera, center: Vec3, radius: number): boolean {
  const to = sub(center, camera.position);
  const distance = norm(...to);
  if (distance <= radius || camera.orthoHalfHeight !== undefined) return true;
  const { forward } = cameraBasis(camera);
  const ahead = dot(to, forward);
  const aside = Math.sqrt(Math.max(0, distance * distance - ahead * ahead));
  const half = (camera.fovY * DEG) / 2;
  // To the corner of the picture.
  const corner = half * Math.max(1, camera.aspect) * Math.SQRT2;
  return atan2(aside, ahead) <= corner + asin(radius / distance);
}

/** Whether a plan was made with this model: the file it was read from has the same triangles. */
export function sameModel(a: ModelInfo, b: ModelInfo): boolean {
  const [p, q] = [a.inspection, b.inspection];
  return p.triangles === q.triangles && Math.abs(p.surface_area / q.surface_area - 1) < 1e-6;
}
