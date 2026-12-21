/**
 * What every format of cameras is written from: each camera's pose and intrinsics in one
 * convention, and the turns between the worlds of the tools.
 */

import { type Camera, cameraBasis, DEG, type UpAxis } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';
import { norm, tan } from '../core/trig.ts';
import type { Format } from '../io/common.ts';

/** The cameras to write, and what they are of. */
export interface ExportInput {
  /** Each camera with the file name its picture is to have. */
  views: { name: string; camera: Camera }[];
  /** The size of the pictures, in pixels. */
  width: number;
  height: number;
  /** The format of the model file: some tools turn its axes as they read it. */
  format: Format;
  /** Which axis of the model is up, as the run was told. */
  up: UpAxis;
  /** The sphere that holds the model: clip distances for cameras that have none. */
  sphere: { center: Vec3; radius: number };
  /** xyz of points of the surface that the cameras see, for formats that hold a cloud of them. */
  points?: ArrayLike<number>;
}

/** A text file, at a path relative to the folder the cameras are exported to. */
export interface ExportFile {
  path: string;
  text: string;
}

export interface Exporter {
  id: string;
  /** The format's name, for messages. */
  name: string;
  /** Whether it has orthographic cameras. */
  orthographic: boolean;
  /** Whether every camera's picture must be of the one size given (one sensor, square pixels). */
  oneShape: boolean;
  /** Whether it holds `points`. */
  points?: boolean;
  write(input: ExportInput): ExportFile[];
}

/** Picture file names: view_001.png on, as many digits as the count needs and at least three. */
export function viewNames(count: number): string[] {
  const digits = Math.max(3, String(count).length);
  return Array.from({ length: count }, (_, i) => `view_${String(i + 1).padStart(digits, '0')}.png`);
}

/** A 3 x 3 matrix, by rows. */
export type Matrix3 = [Vec3, Vec3, Vec3];

export const IDENTITY: Matrix3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
/** Y up to Z up, as Blender's glTF and OBJ importers turn a file: (x, y, z) to (x, -z, y). */
export const Y_UP_TO_Z_UP: Matrix3 = [
  [1, 0, 0],
  [0, 0, -1],
  [0, 1, 0],
];
/** Z up to Y up, the other way round: (x, y, z) to (x, z, -y), as Blender's glTF exporter does. */
export const Z_UP_TO_Y_UP: Matrix3 = [
  [1, 0, 0],
  [0, 0, 1],
  [0, -1, 0],
];

export function apply(m: Matrix3, v: ArrayLike<number>): Vec3 {
  return [0, 1, 2].map((r) => m[r][0] * v[0] + m[r][1] * v[1] + m[r][2] * v[2]) as Vec3;
}

/**
 * A camera in a world, the OpenGL way (as glTF, Blender and three.js have it): it looks down
 * its -Z with +Y up and +X right. `rotation` is camera to world, by rows: its columns are the
 * camera's X, Y and Z axes in the world.
 */
export interface Pose {
  position: Vec3;
  rotation: Matrix3;
}

/** The pose of a camera, in the world `axes` turns the model's coordinates into. */
export function poseOf(camera: Camera, axes: Matrix3 = IDENTITY): Pose {
  const { forward, right, up } = cameraBasis(camera);
  const x = apply(axes, right);
  const y = apply(axes, up);
  const z = apply(
    axes,
    forward.map((v) => -v),
  );
  return {
    position: apply(axes, camera.position),
    rotation: [
      [x[0], y[0], z[0]],
      [x[1], y[1], z[1]],
      [x[2], y[2], z[2]],
    ],
  };
}

export function transpose(m: Matrix3): Matrix3 {
  return [0, 1, 2].map((r) => [m[0][r], m[1][r], m[2][r]]) as Matrix3;
}

/** World to camera, X_camera = R X_world + t, from a pose: R is the transposed rotation. */
export function worldToCamera(pose: Pose): { R: Matrix3; t: Vec3 } {
  const R = transpose(pose.rotation);
  const t = apply(R, pose.position).map((v) => -v) as Vec3;
  return { R, t };
}

/** The OpenCV camera (looks down +Z, +Y down) from the OpenGL one: Y and Z turned over. */
export function openCv(R: Matrix3, t: Vec3): { R: Matrix3; t: Vec3 } {
  return {
    R: [R[0], R[1].map((v) => -v) as Vec3, R[2].map((v) => -v) as Vec3],
    t: [t[0], -t[1], -t[2]],
  };
}

/** The 4 x 4 camera to world matrix, by rows. */
export function cameraToWorld(pose: Pose): number[][] {
  const { rotation: r, position: p } = pose;
  return [
    [...r[0], p[0]],
    [...r[1], p[1]],
    [...r[2], p[2]],
    [0, 0, 0, 1],
  ];
}

/**
 * The unit quaternion of a rotation matrix, as [w, x, y, z] (Hamilton's convention, as COLMAP
 * and glTF use). Of the two that give the same rotation, the one with w > 0, or failing that
 * the first non-zero part positive, so the same matrix always gives the same four numbers.
 */
export function quaternion(m: Matrix3): [number, number, number, number] {
  const trace = m[0][0] + m[1][1] + m[2][2];
  let q: [number, number, number, number];
  if (trace > 0) {
    const s = 2 * Math.sqrt(1 + trace);
    q = [s / 4, (m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s];
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    const s = 2 * Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]);
    q = [(m[2][1] - m[1][2]) / s, s / 4, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s];
  } else if (m[1][1] > m[2][2]) {
    const s = 2 * Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]);
    q = [(m[0][2] - m[2][0]) / s, (m[0][1] + m[1][0]) / s, s / 4, (m[1][2] + m[2][1]) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]);
    q = [(m[1][0] - m[0][1]) / s, (m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4];
  }
  const length = Math.sqrt(q.reduce((sum, v) => sum + v * v, 0));
  const lead = q.find((v) => v !== 0) ?? 1;
  const sign = lead < 0 ? -1 : 1;
  return q.map((v) => (sign * v) / length) as [number, number, number, number];
}

/** Focal lengths and principal point in pixels; the centre of the top left pixel is (0.5, 0.5). */
export interface Intrinsics {
  fx: number;
  fy: number;
  cx: number;
  cy: number;
}

/** Pixels of a perspective camera on a picture of this size. */
export function intrinsicsOf(camera: Camera, width: number, height: number): Intrinsics {
  const fy = height / 2 / tan((camera.fovY * DEG) / 2);
  // As wide as high per pixel, unless the camera's shape is not the picture's.
  return { fx: (fy * (width / height)) / camera.aspect, fy, cx: width / 2, cy: height / 2 };
}

/** Clip distances: the camera's own, or those that hold the model's sphere. */
export function clipOf(
  camera: Camera,
  sphere: ExportInput['sphere'],
): { near: number; far: number } {
  const distance = norm(
    camera.position[0] - sphere.center[0],
    camera.position[1] - sphere.center[1],
    camera.position[2] - sphere.center[2],
  );
  const near = camera.near ?? Math.max((distance - sphere.radius) * 0.5, distance * 1e-3);
  const far = camera.far ?? distance + sphere.radius * 2;
  return { near: near > 0 ? near : far * 1e-6, far };
}

/** A number as text that reads back to the same number, in every language the files are for. */
export function num(value: number): string {
  return Object.is(value, -0) ? '0' : String(value);
}
