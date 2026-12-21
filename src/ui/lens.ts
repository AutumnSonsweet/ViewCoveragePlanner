/** A camera of a plan as three.js has it: the same picture as the files exported describe. */
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { type Camera, cameraBasis, scale } from '../core/camera.ts';
import { clipOf, type ExportInput } from '../export/pose.ts';

export type Lens = PerspectiveCamera | OrthographicCamera;

/** @param sphere that holds the model: clip distances for a camera that has none */
export function lensOf(camera: Camera, sphere: ExportInput['sphere']): Lens {
  const { near, far } = clipOf(camera, sphere);
  const { aspect, orthoHalfHeight: half } = camera;
  const lens =
    half === undefined
      ? new PerspectiveCamera(camera.fovY, aspect, near, far)
      : new OrthographicCamera(-half * aspect, half * aspect, half, -half, near, far);
  const { right, up, forward } = cameraBasis(camera);
  lens.matrixAutoUpdate = false;
  lens.matrix
    .makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...scale(forward, -1)))
    .setPosition(...camera.position);
  lens.updateMatrixWorld(true);
  return lens;
}
