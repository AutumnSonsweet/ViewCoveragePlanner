/**
 * Bundler v0.3: bundle.out and list.txt, which Agisoft Metashape imports as cameras (no points
 * are written). RealityScan (formerly RealityCapture) opens Bundler files only when the pictures
 * are JPEGs named by number, as ours are not; it opens the COLMAP files instead.
 *
 * World: the model's coordinates as they are. Each camera: "f k1 k2", then R by rows, then t,
 * with X_camera = R X_world + t; the camera looks down its -Z with +Y up. A point projects to
 * f * (-x / z, -y / z) pixels from the centre of the picture, +x right and +y up. One focal
 * length, so pixels are square; no distortion. list.txt names the pictures in the same order.
 */
import {
  type Exporter,
  type ExportInput,
  intrinsicsOf,
  num,
  poseOf,
  worldToCamera,
} from './pose.ts';

export const bundler: Exporter = {
  id: 'bundler',
  name: 'Bundler',
  orthographic: false,
  oneShape: true,
  write(input: ExportInput) {
    const cameras = input.views.map(({ camera }) => {
      const { R, t } = worldToCamera(poseOf(camera));
      const { fy } = intrinsicsOf(camera, input.width, input.height);
      return [`${num(fy)} 0 0`, ...R.map((row) => row.map(num).join(' ')), t.map(num).join(' ')];
    });
    return [
      {
        path: 'bundle.out',
        text: ['# Bundle file v0.3', `${cameras.length} 0`, ...cameras.flat(), ''].join('\n'),
      },
      {
        path: 'list.txt',
        text: input.views.map(({ name }) => `images/${name}\n`).join(''),
      },
    ];
  },
};
