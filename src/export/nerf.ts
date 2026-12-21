/**
 * transforms.json, as instant-ngp and nerfstudio read it.
 *
 * World: Z up, as instant-ngp, nerfstudio and the original NeRF have it. The model's up axis
 * (--up) is turned to +Z whatever the file format: Y up by (x, y, z) to (x, -z, y), Z up not at
 * all. Each frame's transform_matrix is camera to world, 4 x 4 by rows, the camera looking down
 * its -Z with +Y up (OpenGL). Intrinsics in pixels, the centre of the top left pixel at
 * (0.5, 0.5); camera_angle_x and camera_angle_y are the fields of view in radians. Written once
 * for all frames when they share them, else on each frame.
 *
 * instant-ngp looks for the scene in the unit cube: it takes positions times `scale` plus
 * `offset`, in the axes of this file, and only then changes the axes for its own
 * (nerf_matrix_to_ngp in its nerf_loader.h). The two put the model's sphere in that cube,
 * whatever the model's units and origin; the other readers pass them over.
 */

import type { UpAxis } from '../core/camera.ts';
import { atan2 } from '../core/trig.ts';
import {
  apply,
  cameraToWorld,
  type Exporter,
  type ExportInput,
  IDENTITY,
  intrinsicsOf,
  type Matrix3,
  poseOf,
  Y_UP_TO_Z_UP,
} from './pose.ts';

/** Half the side of the unit cube: the radius the model's sphere gets. */
const SPHERE_IN_CUBE = 0.5;

/** Turns the model's up axis to +Z. */
export function nerfAxes(up: UpAxis): Matrix3 {
  return up === 'y' ? Y_UP_TO_Z_UP : IDENTITY;
}

export const nerf: Exporter = {
  id: 'nerf',
  name: 'transforms.json',
  orthographic: false,
  oneShape: false,
  write(input: ExportInput) {
    const { width: w, height: h } = input;
    const axes = nerfAxes(input.up);
    const lenses = input.views.map(({ camera }) => {
      const { fx, fy, cx, cy } = intrinsicsOf(camera, w, h);
      return {
        camera_angle_x: 2 * atan2(w, 2 * fx),
        camera_angle_y: 2 * atan2(h, 2 * fy),
        fl_x: fx,
        fl_y: fy,
        cx,
        cy,
        w,
        h,
      };
    });
    const scale = SPHERE_IN_CUBE / input.sphere.radius;
    const offset = apply(axes, input.sphere.center).map((c) => 0.5 - scale * c);
    const shared = lenses.every((lens) => JSON.stringify(lens) === JSON.stringify(lenses[0]));
    const document = {
      camera_model: 'OPENCV',
      ...(shared ? lenses[0] : {}),
      k1: 0,
      k2: 0,
      p1: 0,
      p2: 0,
      scale,
      offset,
      frames: input.views.map(({ name, camera }, i) => ({
        file_path: `images/${name}`,
        ...(shared ? {} : lenses[i]),
        transform_matrix: cameraToWorld(poseOf(camera, axes)),
      })),
    };
    return [{ path: 'transforms.json', text: `${JSON.stringify(document, null, 2)}\n` }];
  },
};
