/**
 * cameras.json: this tool's own file of cameras, read back by --cameras. The file of cameras a
 * run writes has its cameras in the same form, with more beside them.
 *
 * World: the model's coordinates as they are, in its units. Each camera: position, target and up; the
 * camera to world matrix, 4 x 4 by rows, the camera looking down its -Z with +Y up; the
 * projection, vertical field of view in degrees, aspect (width over height), ortho_scale
 * (Blender's: the full extent along the longer side), clip distances, and the intrinsics in
 * pixels, the centre of the top left pixel at (0.5, 0.5).
 */
import { type Camera, cameraBasis, cameraProblem, type UpAxis } from '../core/camera.ts';
import type { Vec3 } from '../core/mesh.ts';
import { unitsOf } from '../io/common.ts';
import { Said, t } from '../text/index.ts';
import { type Exporter, type ExportInput, intrinsicsOf } from './pose.ts';

export const CAMERAS_FORMAT = 'view-coverage-planner/cameras/1';

/** How the numbers of a camera are meant, for the files that hold them. */
export function cameraConventions(up: UpAxis, units: 'm' | null): Record<string, string> {
  return {
    lengths: units === 'm' ? 'metres' : 'model units',
    handedness: 'right',
    up_axis: up,
    camera: 'looks along its -Z, +Y up, +X right (glTF, Blender, three.js)',
    camera_to_world: 'row-major 4x4, camera axes and position in world coordinates',
    angles: 'degrees; fov_y is the vertical field of view',
    ortho_scale: 'full extent of the view along its longer side, as in Blender',
    pixels: 'fx fy cx cy in pixels; the centre of the top left pixel is (0.5, 0.5)',
  };
}

/** A camera as the files of cameras hold it. */
export function cameraFields(camera: Camera, width: number, height: number) {
  const { forward, right, up } = cameraBasis(camera);
  const p = camera.position;
  const ortho = camera.orthoHalfHeight !== undefined;
  const { fx, fy, cx, cy } = intrinsicsOf(camera, width, height);
  return {
    position: [...p],
    target: [...camera.target],
    up: [...up],
    camera_to_world: [
      [right[0], up[0], -forward[0], p[0]],
      [right[1], up[1], -forward[1], p[1]],
      [right[2], up[2], -forward[2], p[2]],
      [0, 0, 0, 1],
    ],
    projection: ortho ? ('orthographic' as const) : ('perspective' as const),
    fov_y: camera.fovY,
    aspect: camera.aspect,
    ...(ortho
      ? { ortho_scale: 2 * (camera.orthoHalfHeight as number) * Math.max(1, camera.aspect) }
      : { fx, fy }),
    ...(camera.near === undefined ? {} : { clip_start: camera.near }),
    ...(camera.far === undefined ? {} : { clip_end: camera.far }),
    width,
    height,
    cx,
    cy,
  };
}

export const json: Exporter = {
  id: 'json',
  name: 'JSON',
  orthographic: true,
  oneShape: false,
  write(input: ExportInput) {
    const document = {
      format: CAMERAS_FORMAT,
      conventions: cameraConventions(input.up, unitsOf(input.format)),
      // What they are of, for telling another model from it.
      model: { center: [...input.sphere.center], radius: input.sphere.radius },
      cameras: input.views.map(({ name, camera }) => ({
        name,
        ...cameraFields(camera, input.width, input.height),
      })),
    };
    return [{ path: 'cameras.json', text: `${JSON.stringify(document, null, 2)}\n` }];
  },
};

/** What is wrong with a file of cameras. */
export class CamerasError extends Said {}

/**
 * Cameras from a file of them, parsed: the file this tool writes, or just its list of cameras.
 * Of each, `position` and `target` are needed; the rest falls back on `defaults`.
 */
export function parseCameras(json: unknown, defaults: Camera): Camera[] {
  const list = Array.isArray(json) ? json : (json as { cameras?: unknown } | null)?.cameras;
  if (!Array.isArray(list)) throw new CamerasError(() => t.cameras.noArray);
  if (list.length === 0) throw new CamerasError(() => t.cameras.emptyArray);
  return list.map((entry, i) => {
    const bad = (what: () => string) => new CamerasError(() => t.cameras.at(i + 1, what()));
    if (typeof entry !== 'object' || entry === null) throw bad(() => t.cameras.notAnObject);
    const vector = (name: string, fallback?: Vec3): Vec3 => {
      const value = (entry as Record<string, unknown>)[name];
      if (value === undefined && fallback) return fallback;
      if (!Array.isArray(value) || value.length !== 3 || !value.every((v) => typeof v === 'number'))
        throw bad(() => t.cameras.notThree(name));
      return value as Vec3;
    };
    const scalar = (name: string, fallback: number | undefined) => {
      const value = (entry as Record<string, unknown>)[name];
      if (value === undefined || value === null) return fallback;
      if (typeof value !== 'number') throw bad(() => t.cameras.notANumber(name));
      return value;
    };
    const aspect = scalar('aspect', defaults.aspect) as number;
    const orthoScale = scalar('ortho_scale', undefined);
    const projection = (entry as Record<string, unknown>).projection;
    if (projection !== undefined && projection !== 'perspective' && projection !== 'orthographic')
      throw bad(() => t.cameras.projection);
    // Without a word on it, a camera is of the kind its ortho_scale or the command line says.
    const ortho =
      projection === undefined
        ? orthoScale !== undefined || defaults.orthoHalfHeight !== undefined
        : projection === 'orthographic';
    // Blender's ortho scale is the full extent along the longer side of the picture.
    const halfHeight =
      orthoScale === undefined ? defaults.orthoHalfHeight : orthoScale / 2 / Math.max(1, aspect);
    if (ortho && halfHeight === undefined) throw bad(() => t.cameras.noScale);
    const near = scalar('clip_start', undefined);
    const far = scalar('clip_end', undefined);
    const camera: Camera = {
      position: vector('position'),
      target: vector('target'),
      up: vector('up', defaults.up),
      fovY: scalar('fov_y', defaults.fovY) as number,
      aspect,
      ...(ortho ? { orthoHalfHeight: halfHeight } : {}),
      ...(near === undefined ? {} : { near }),
      ...(far === undefined ? {} : { far }),
    };
    const problem = cameraProblem(camera);
    const word = PROBLEMS[problem as keyof typeof PROBLEMS];
    if (problem) throw bad(() => (word ? t.cameras[word] : problem));
    return camera;
  });
}

const PROBLEMS = {
  'not a finite number': 'notFinite',
  'position equals target': 'noDirection',
  'up vector is zero': 'noUp',
  'field of view outside (0, 180)': 'fieldOfView',
  'aspect ratio not positive': 'aspect',
  'ortho scale not positive': 'scale',
  'clip distances out of order': 'clips',
} as const;
