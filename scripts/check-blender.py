# Run by check-blender.ts inside Blender:
#   blender -b --factory-startup --python check-blender.py -- spec.json out.json
# Imports the model with the importer's default settings, runs the exported cameras.py, then
# imports cameras.gltf into an empty scene; reports where Blender puts the given points in each
# camera's picture, and the model's bounds as imported.
import json
import runpy
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

spec_path, out_path = sys.argv[sys.argv.index("--") + 1 :][:2]
with open(spec_path, encoding="utf-8") as f:
    spec = json.load(f)
W, H = spec["width"], spec["height"]


def empty_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_model(path, fmt):
    if fmt in ("glb", "gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif fmt == "obj":
        bpy.ops.wm.obj_import(filepath=path)
    elif fmt == "stl":
        bpy.ops.wm.stl_import(filepath=path)
    elif fmt == "ply":
        bpy.ops.wm.ply_import(filepath=path)


def bounds():
    lo = [float("inf")] * 3
    hi = [float("-inf")] * 3
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        m = obj.matrix_world
        for v in obj.data.vertices:
            p = m @ v.co
            for a in range(3):
                lo[a] = min(lo[a], p[a])
                hi[a] = max(hi[a], p[a])
    return {"min": lo, "max": hi}


def pixels(key):
    scene = bpy.context.scene
    scene.render.resolution_x = W
    scene.render.resolution_y = H
    scene.render.resolution_percentage = 100
    out = []
    for view in spec["views"]:
        cam = bpy.data.objects.get(view["name"])
        if cam is None:
            out.append(None)
            continue
        row = []
        for p in view[key]:
            co = world_to_camera_view(scene, cam, Vector(p))
            row.append([co.x * W, (1 - co.y) * H, co.z])
        out.append(row)
    return out


result = {"version": bpy.app.version_string}

empty_scene()
import_model(spec["model"], spec["format"])
result["bounds"] = bounds()
runpy.run_path(spec["cameras_py"])
scene = bpy.context.scene
result["script"] = {
    "resolution": [scene.render.resolution_x, scene.render.resolution_y],
    "frames": [scene.frame_start, scene.frame_end],
    "markers": sorted([m.frame, m.name, m.camera.name if m.camera else None] for m in scene.timeline_markers),
    "filepath": scene.render.filepath,
    "camera": scene.camera.name if scene.camera else None,
}
result["script_pixels"] = pixels("blender_points")
# Run again: the cameras are made anew, not added to.
runpy.run_path(spec["cameras_py"])
result["cameras_after_rerun"] = len([o for o in bpy.data.objects if o.type == "CAMERA"])

empty_scene()
bpy.ops.import_scene.gltf(filepath=spec["cameras_gltf"])
result["gltf_pixels"] = pixels("gltf_points")

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(result, f)
