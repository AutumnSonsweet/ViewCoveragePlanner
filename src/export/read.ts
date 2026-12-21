/**
 * Cameras read back from the files this tool and others write: cameras.json and the file of a
 * plan (json.ts), transforms.json (nerf.ts) and COLMAP's text model (colmap.ts), each by the
 * conventions written down where it is written.
 */
import { type Camera, cameraProblem, DEG, dot, sub, type UpAxis } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';
import { atan2, norm, tan } from '../core/trig.ts';
import { t } from '../text/index.ts';
import { CamerasError, parseCameras } from './json.ts';
import { nerfAxes } from './nerf.ts';
import { apply, type Matrix3, transpose } from './pose.ts';

/** A text file by its name. */
export interface CameraText {
  name: string;
  text: string;
}

export interface CamerasRead {
  cameras: Camera[];
  /** What of the cameras in the file is left out of account, ready to print. */
  remarks: string[];
  /** The model they were made for, where the file says. */
  model: { file?: string; center: Vec3; radius: number } | null;
}

/** What a file leaves out: `target` is the middle of the model, for cameras with a direction only. */
export interface CameraDefaults extends Camera {
  upAxis: UpAxis;
}

/** @throws CamerasError */
export function readCameraTexts(files: CameraText[], defaults: CameraDefaults): CamerasRead {
  const named = (name: string) => files.find((file) => file.name.toLowerCase().endsWith(name));
  const [cameras, images] = [named('cameras.txt'), named('images.txt')];
  if (cameras && images) return readColmap(cameras.text, images.text, defaults);
  if (cameras || images)
    throw new CamerasError(() => t.cameras.needsBoth(cameras ? 'images.txt' : 'cameras.txt'));
  if (files.some(({ name }) => /\.bin$/i.test(name)))
    throw new CamerasError(() => t.cameras.binary);
  if (files.length !== 1) throw new CamerasError(() => t.cameras.oneFile);
  let json: unknown;
  try {
    json = JSON.parse(files[0].text);
  } catch {
    throw new CamerasError(() => t.cameras.notJson);
  }
  if (Array.isArray((json as { frames?: unknown } | null)?.frames))
    return readTransforms(json as Transforms, defaults);
  return { cameras: parseCameras(json, defaults), remarks: [], model: modelOf(json) };
}

function modelOf(json: unknown): CamerasRead['model'] {
  const { file, center, radius } = (json as { model?: Record<string, unknown> }).model ?? {};
  const whole = Array.isArray(center) && center.length === 3 && center.every(Number.isFinite);
  if (!whole || typeof radius !== 'number' || !(radius > 0)) return null;
  return { file: typeof file === 'string' ? file : undefined, center: center as Vec3, radius };
}

/** A camera as both formats have it: where it stands, its axes in the world, and its pixels. */
interface Posed {
  position: Vec3;
  forward: Vec3;
  up: Vec3;
  lens: Lens;
}
interface Lens {
  width: number;
  height: number;
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  distorted: boolean;
}

const atCamera = (index: number, what: () => string) =>
  new CamerasError(() => t.cameras.at(index + 1, what()));
const atLine = (file: string, index: number, what: () => string) =>
  new CamerasError(() => t.cameras.atLine(file, index + 1, what()));

/** Further off the middle than this share of the picture, a principal point is told of. */
const OFF_CENTRE = 0.01;

function finished(posed: Posed[], { target }: Camera): CamerasRead {
  if (posed.length === 0) throw new CamerasError(() => t.cameras.none);
  const cameras = posed.map(({ position, forward, up, lens }, i) => {
    // The point looked at is as far ahead as the middle of the model.
    const ahead = dot(sub(target, position), forward);
    const far = ahead > 0 ? ahead : norm(...sub(target, position)) || 1;
    const camera: Camera = {
      position,
      target: position.map((v, k) => v + far * forward[k]) as Vec3,
      up,
      fovY: (2 * atan2(lens.height, 2 * lens.fy)) / DEG,
      aspect: (lens.width * lens.fy) / (lens.height * lens.fx),
    };
    if (cameraProblem(camera)) throw atCamera(i, () => t.cameras.badNumbers);
    return camera;
  });
  const off = ({ lens: { width, height, cx, cy } }: Posed) =>
    Math.abs(cx / width - 0.5) > OFF_CENTRE || Math.abs(cy / height - 0.5) > OFF_CENTRE;
  return {
    cameras,
    model: null,
    remarks: [
      ...(posed.some(({ lens }) => lens.distorted) ? [t.cameras.distorted] : []),
      ...(posed.some(off) ? [t.cameras.offCentre] : []),
    ],
  };
}

interface Intrinsics {
  w?: number;
  h?: number;
  fl_x?: number;
  fl_y?: number;
  cx?: number;
  cy?: number;
  camera_angle_x?: number;
  camera_angle_y?: number;
  k1?: number;
  k2?: number;
  k3?: number;
  p1?: number;
  p2?: number;
}
interface Transforms extends Intrinsics {
  camera_model?: string;
  frames: (Intrinsics & { transform_matrix?: unknown })[];
}

function readTransforms(json: Transforms, defaults: CameraDefaults): CamerasRead {
  if (/FISHEYE|EQUIRECTANGULAR/i.test(String(json.camera_model ?? '')))
    throw new CamerasError(() => t.cameras.unsupported(String(json.camera_model)));
  const toModel = transpose(nerfAxes(defaults.upAxis));
  const posed = json.frames.map((frame, i): Posed => {
    const m = frame?.transform_matrix;
    const rows = Array.isArray(m) && m.length >= 3 ? m.slice(0, 3) : [];
    const whole = (row: unknown) =>
      Array.isArray(row) && row.length === 4 && row.every((v) => typeof v === 'number');
    if (rows.length !== 3 || !rows.every(whole)) throw atCamera(i, () => t.cameras.notAMatrix);
    const column = (k: number) =>
      apply(
        toModel,
        rows.map((row) => row[k]),
      );
    const lens = lensOf({ ...json, ...frame }, defaults.aspect);
    if (!lens) throw atCamera(i, () => t.cameras.noFocal);
    return {
      position: column(3),
      forward: unit(column(2).map((v) => -v) as Vec3),
      up: unit(column(1)),
      lens,
    };
  });
  return finished(posed, defaults);
}

/** Focal lengths go before angles, and pixels are taken for square where only one is given. */
function lensOf(k: Intrinsics, aspect: number): Lens | null {
  const height = k.h ?? 1000;
  const width = k.w ?? height * aspect;
  const from = (angle: number | undefined, size: number) =>
    angle === undefined ? undefined : size / 2 / tan(angle / 2);
  const x = k.fl_x ?? from(k.camera_angle_x, width);
  const y = k.fl_y ?? from(k.camera_angle_y, height);
  const [fx, fy] = [x ?? y, y ?? x];
  if (fx === undefined || fy === undefined) return null;
  const distorted = [k.k1, k.k2, k.k3, k.p1, k.p2].some((v) => v !== undefined && v !== 0);
  return { width, height, fx, fy, cx: k.cx ?? width / 2, cy: k.cy ?? height / 2, distorted };
}

/** COLMAP's camera models that a pinhole comes near: how many focal lengths each has. */
const MODELS: Record<string, 1 | 2> = {
  SIMPLE_PINHOLE: 1,
  PINHOLE: 2,
  SIMPLE_RADIAL: 1,
  RADIAL: 1,
  OPENCV: 2,
  FULL_OPENCV: 2,
};

function readColmap(cameras: string, images: string, defaults: Camera): CamerasRead {
  const lenses = new Map<string, Lens>();
  cameras.split('\n').forEach((line, i) => {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === '' || parts[0].startsWith('#')) return;
    const [id, model, ...rest] = parts;
    const focal = MODELS[model];
    if (!focal) throw atLine('cameras.txt', i, () => t.cameras.unsupported(model));
    const [width, height, ...params] = rest.map(Number);
    const [fx, fy] = focal === 1 ? [params[0], params[0]] : params;
    const [cx, cy, ...distortion] = params.slice(focal);
    if (![width, height, fx, fy, cx, cy].every(Number.isFinite))
      throw atLine('cameras.txt', i, () => t.cameras.incomplete);
    const distorted = distortion.some((v) => v !== 0);
    lenses.set(id, { width, height, fx, fy, cx, cy, distorted });
  });
  const posed: Posed[] = [];
  const lines = images.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].trim().split(/\s+/);
    if (parts[0] === '' || parts[0].startsWith('#')) continue;
    const bad = (what: () => string) => atLine('images.txt', i, what);
    const numbers = parts.slice(1, 8).map(Number);
    if (numbers.length !== 7 || !numbers.every(Number.isFinite))
      throw bad(() => t.cameras.notAPose);
    const id = parts[8];
    const lens = lenses.get(id);
    if (!lens) throw bad(() => t.cameras.noCamera(id));
    const [w, x, y, z, ...shift] = numbers;
    const R = rotation(w, x, y, z);
    if (!R) throw bad(() => t.cameras.zeroQuaternion);
    posed.push({
      position: apply(transpose(R), shift).map((v) => -v) as Vec3,
      forward: R[2],
      up: R[1].map((v) => -v) as Vec3,
      lens,
    });
    // The line of the points seen in it, which may be empty.
    i++;
  }
  return finished(posed, defaults);
}

/** The rotation of a quaternion, by rows; `null` for none. */
function rotation(w: number, x: number, y: number, z: number): Matrix3 | null {
  const s = w * w + x * x + y * y + z * z;
  if (!(s > 0)) return null;
  const k = 2 / s;
  return [
    [1 - k * (y * y + z * z), k * (x * y - w * z), k * (x * z + w * y)],
    [k * (x * y + w * z), 1 - k * (x * x + z * z), k * (y * z - w * x)],
    [k * (x * z - w * y), k * (y * z + w * x), 1 - k * (x * x + y * y)],
  ];
}

function unit(v: Vec3): Vec3 {
  const length = norm(...v) || 1;
  return v.map((c) => c / length) as Vec3;
}
