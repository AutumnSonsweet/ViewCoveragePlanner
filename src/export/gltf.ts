/**
 * cameras.gltf: a glTF 2.0 scene of camera nodes only, to open beside the model or merge with it.
 *
 * World: Y up, as glTF has it. A glTF model's cameras are in its own coordinates; those of
 * other formats too, unless Z was up (--up z), when they are turned as Blender's glTF exporter
 * turns a Z-up scene: (x, y, z) to (x, z, -y). Each node has translation and rotation
 * (quaternion x, y, z, w) and no scale; the camera looks down its -Z with +Y up. Perspective:
 * yfov in radians, aspectRatio, znear, zfar. Orthographic: xmag and ymag, half the width and
 * height of the view.
 */
import { DEG } from '../core/camera.ts';
import {
  clipOf,
  type Exporter,
  type ExportInput,
  IDENTITY,
  type Matrix3,
  poseOf,
  quaternion,
  Z_UP_TO_Y_UP,
} from './pose.ts';

export function gltfAxes(input: ExportInput): Matrix3 {
  const ownAxes = input.format === 'glb' || input.format === 'gltf';
  return !ownAxes && input.up === 'z' ? Z_UP_TO_Y_UP : IDENTITY;
}

export const gltf: Exporter = {
  id: 'gltf',
  name: 'glTF',
  orthographic: true,
  oneShape: false,
  write(input: ExportInput) {
    const axes = gltfAxes(input);
    const cameras = input.views.map(({ camera }) => {
      const { near, far } = clipOf(camera, input.sphere);
      const half = camera.orthoHalfHeight;
      return half === undefined
        ? {
            type: 'perspective',
            perspective: {
              yfov: camera.fovY * DEG,
              aspectRatio: camera.aspect,
              znear: near,
              zfar: far,
            },
          }
        : {
            type: 'orthographic',
            orthographic: { xmag: half * camera.aspect, ymag: half, znear: near, zfar: far },
          };
    });
    const nodes = input.views.map(({ name, camera }, i) => {
      const pose = poseOf(camera, axes);
      const [w, x, y, z] = quaternion(pose.rotation);
      return {
        name: name.replace(/\.png$/, ''),
        camera: i,
        translation: pose.position,
        rotation: [x, y, z, w],
      };
    });
    const document = {
      asset: { version: '2.0', generator: 'view-coverage-planner' },
      ...(nodes.length > 0
        ? { scene: 0, scenes: [{ name: 'cameras', nodes: nodes.map((_, i) => i) }], nodes, cameras }
        : { scenes: [{ name: 'cameras' }] }),
    };
    return [{ path: 'cameras.gltf', text: `${JSON.stringify(document, null, 2)}\n` }];
  },
};
