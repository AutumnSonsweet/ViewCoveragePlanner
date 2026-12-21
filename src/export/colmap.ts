/**
 * COLMAP's text model: sparse/0/cameras.txt, images.txt and points3D.txt. The points are of the
 * surface the cameras see, for what starts from them (3D Gaussian splatting); they are grey, with
 * no error and no track: no picture has been taken. Image names are relative to the folder of pictures, images/ beside sparse/. RealityScan opens these
 * files too (Colmap Text Format).
 *
 * World: the model's coordinates as they are. images.txt holds world to camera,
 * X_camera = R X_world + t, R as the quaternion QW QX QY QZ; the camera looks down its +Z with
 * +Y down and +X right. Cameras are PINHOLE, fx fy cx cy in pixels, the centre of the top left
 * pixel at (0.5, 0.5); cameras of the same intrinsics share one entry.
 */
import {
  type Exporter,
  type ExportInput,
  intrinsicsOf,
  num,
  openCv,
  poseOf,
  quaternion,
  worldToCamera,
} from './pose.ts';

/** The lines of the points, to a millionth of the model's radius. */
function cloud({ points = [], sphere }: ExportInput): string[] {
  let places = 6;
  for (let r = sphere.radius; r >= 10 && places > 0; r /= 10) places--;
  for (let r = sphere.radius; r < 1 && places < 20; r *= 10) places++;
  const out: string[] = [];
  for (let i = 0; i < points.length; i += 3) {
    const at = [0, 1, 2].map((k) => points[i + k].toFixed(places));
    out.push(`${i / 3 + 1} ${at.join(' ')} 128 128 128 0`);
  }
  return out;
}

export const colmap: Exporter = {
  id: 'colmap',
  name: 'COLMAP',
  orthographic: false,
  oneShape: false,
  points: true,
  write(input: ExportInput) {
    const { width, height } = input;
    const cameras: string[] = [];
    const ids = new Map<string, number>();
    const images = input.views.map(({ name, camera }, i) => {
      const k = intrinsicsOf(camera, width, height);
      const params = `PINHOLE ${width} ${height} ${[k.fx, k.fy, k.cx, k.cy].map(num).join(' ')}`;
      let id = ids.get(params);
      if (id === undefined) {
        id = ids.size + 1;
        ids.set(params, id);
        cameras.push(`${id} ${params}`);
      }
      const toCamera = worldToCamera(poseOf(camera));
      const { R, t } = openCv(toCamera.R, toCamera.t);
      return `${i + 1} ${[...quaternion(R), ...t].map(num).join(' ')} ${id} ${name}`;
    });
    const points = cloud(input);
    return [
      {
        path: 'sparse/0/cameras.txt',
        text: [
          '# Camera list with one line of data per camera:',
          '#   CAMERA_ID, MODEL, WIDTH, HEIGHT, PARAMS[]',
          `# Number of cameras: ${cameras.length}`,
          ...cameras,
          '',
        ].join('\n'),
      },
      {
        path: 'sparse/0/images.txt',
        text: [
          '# Image list with two lines of data per image:',
          '#   IMAGE_ID, QW, QX, QY, QZ, TX, TY, TZ, CAMERA_ID, NAME',
          '#   POINTS2D[] as (X, Y, POINT3D_ID)',
          `# Number of images: ${images.length}, mean observations per image: 0`,
          // Each image is followed by its line of points, empty here, ended like any other.
          ...images.flatMap((line) => [line, '']),
          '',
        ].join('\n'),
      },
      {
        path: 'sparse/0/points3D.txt',
        text: [
          '# 3D point list with one line of data per point:',
          '#   POINT3D_ID, X, Y, Z, R, G, B, ERROR, TRACK[] as (IMAGE_ID, POINT2D_IDX)',
          `# Number of points: ${points.length}, mean track length: 0`,
          ...points,
          '',
        ].join('\n'),
      },
    ];
  },
};
