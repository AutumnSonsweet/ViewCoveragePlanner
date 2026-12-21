/**
 * cameras.py: a script for Blender that makes the cameras, binds each to a timeline marker at
 * frames 1, 2, ..., and sets the frame range, resolution and output path, so rendering the
 * animation renders every view.
 *
 * World: Blender's, Z up. The model's coordinates are turned as Blender's importers turn the
 * file with their default settings: glTF and OBJ (Y up) by (x, y, z) to (x, -z, y), STL and
 * PLY not at all. Each camera's matrix_world is camera to world, the camera looking down its -Z
 * with +Y up. The sensor is fitted vertically: perspective cameras by their vertical field of
 * view, orthographic ones by ortho_scale, the full height of the view.
 */

import { DEG } from '../core/camera.ts';
import { tan } from '../core/trig.ts';
import type { Format } from '../io/common.ts';
import {
  cameraToWorld,
  clipOf,
  type Exporter,
  type ExportInput,
  IDENTITY,
  type Matrix3,
  num,
  poseOf,
  Y_UP_TO_Z_UP,
} from './pose.ts';

/** How Blender's importer for a format turns its axes, with the default settings. */
export function blenderAxes(format: Format): Matrix3 {
  return format === 'stl' || format === 'ply' ? IDENTITY : Y_UP_TO_Z_UP;
}

/** Blender's default sensor, in millimetres; the focal length follows from it. */
const SENSOR_HEIGHT = 24;

export const blender: Exporter = {
  id: 'blender',
  name: 'Blender',
  orthographic: true,
  oneShape: true,
  write(input: ExportInput) {
    const axes = blenderAxes(input.format);
    const rows = input.views.map(({ name, camera }) => {
      const { near, far } = clipOf(camera, input.sphere);
      const half = camera.orthoHalfHeight;
      const kind = half === undefined ? 'PERSP' : 'ORTHO';
      // Perspective: the focal length in millimetres; orthographic: ortho_scale.
      const size = half === undefined ? SENSOR_HEIGHT / 2 / tan((camera.fovY * DEG) / 2) : 2 * half;
      const matrix = cameraToWorld(poseOf(camera, axes));
      const cells = [
        `"${name.replace(/\.png$/, '')}"`,
        `"${kind}"`,
        num(size),
        num(near),
        num(far),
        `[${matrix.map((row) => `[${row.map(num).join(', ')}]`).join(', ')}]`,
      ];
      return `    [${cells.join(', ')}],`;
    });
    const digits = Math.max(3, String(input.views.length).length);
    const turned =
      axes === IDENTITY
        ? `# The model's coordinates are used as they are, as Blender's ${input.format.toUpperCase()} importer
# reads them with its default settings (Forward Y, Up Z).`
        : `# The model's coordinates are turned from Y up to Blender's Z up, (x, y, z) to (x, -z, y),
# as Blender's ${input.format === 'obj' ? 'OBJ' : 'glTF'} importer does with its default settings${input.format === 'obj' ? ' (Forward -Z, Up Y)' : ''}.`;
    const text = `# Cameras planned by view-coverage-planner: ${input.views.length} views, ${input.width}x${input.height} pixels.
#
# Open the .blend with the model in it, then run this script (Scripting > Open > Run Script),
# or: blender model.blend --python cameras.py
# It makes one camera per view in the collection "vcp_cameras" (made anew each run), binds
# each to a timeline marker at frames 1 to ${input.views.length}, and sets the resolution, frame range and
# output path: Render > Render Animation writes images/${input.views[0]?.name ?? 'view_001.png'} and on.
#
${turned}

import bpy
from mathutils import Matrix

WIDTH = ${input.width}
HEIGHT = ${input.height}
SENSOR_HEIGHT = ${SENSOR_HEIGHT}
COLLECTION = "vcp_cameras"

# name, PERSP or ORTHO, focal length in mm (PERSP) or ortho_scale (ORTHO),
# clip_start, clip_end, camera to world matrix by rows
VIEWS = [
${rows.join('\n')}
]

scene = bpy.context.scene
collection = bpy.data.collections.get(COLLECTION)
if collection is None:
    collection = bpy.data.collections.new(COLLECTION)
if scene.collection.children.get(collection.name) is None:
    scene.collection.children.link(collection)
old = set(collection.objects)
for marker in list(scene.timeline_markers):
    if marker.camera in old:
        scene.timeline_markers.remove(marker)
for obj in old:
    data = obj.data
    bpy.data.objects.remove(obj)
    if data is not None and data.users == 0:
        bpy.data.cameras.remove(data)

cameras = []
for frame, (name, kind, size, clip_start, clip_end, matrix) in enumerate(VIEWS, start=1):
    data = bpy.data.cameras.new(name)
    data.type = kind
    data.sensor_fit = "VERTICAL"
    data.sensor_height = SENSOR_HEIGHT
    if kind == "PERSP":
        data.lens = size
        data.lens_unit = "FOV"
    else:
        data.ortho_scale = size
    data.shift_x = data.shift_y = 0
    data.clip_start = clip_start
    data.clip_end = clip_end
    obj = bpy.data.objects.new(name, data)
    obj.matrix_world = Matrix(matrix)
    collection.objects.link(obj)
    scene.timeline_markers.new(name, frame=frame).camera = obj
    cameras.append(obj)

render = scene.render
render.resolution_x = WIDTH
render.resolution_y = HEIGHT
render.resolution_percentage = 100
render.pixel_aspect_x = render.pixel_aspect_y = 1
render.filepath = "//images/view_${'#'.repeat(digits)}"
if cameras:
    scene.camera = cameras[0]
    scene.frame_start = 1
    scene.frame_end = len(cameras)
`;
    return [{ path: 'cameras.py', text }];
  },
};
