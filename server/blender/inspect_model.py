"""Blender worker: import a source model and dump rig/mesh metadata as JSON.

Usage: blender -b --python inspect_model.py -- <source> <out.json>
"""
import bpy
import json
import math
import os
import re
import sys
from mathutils import Matrix

argv = sys.argv[sys.argv.index("--") + 1 :]
source, out_path = argv[0], argv[1]
ext = os.path.splitext(source)[1].lower()

bpy.ops.wm.read_factory_settings(use_empty=True)
if ext == ".fbx":
    bpy.ops.import_scene.fbx(filepath=os.path.abspath(source))
elif ext in (".glb", ".gltf"):
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(source))
else:
    raise SystemExit(f"Unsupported source format: {ext}")


def normalize_orientation():
    """Make sure the character stands along world +Z (glTF files sometimes import lying along Y)."""
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not arms:
        return
    arm = max(arms, key=lambda a: len(a.data.bones))
    mw = arm.matrix_world

    def find(rx):
        for b in arm.data.bones:
            if re.search(rx, b.name, re.I):
                return b
        return None

    pelvis = find(r"^Bip001 Pelvis$|^Hips_|^Bone_Root$|Pelvis")
    head = find(r"^Bip001 Head$|^Head_|Kur_Head")
    if not pelvis or not head:
        return
    up = (mw @ head.head_local) - (mw @ pelvis.head_local)
    if abs(up.y) > abs(up.z) and up.y > 0:
        rot = Matrix.Rotation(math.radians(90.0), 4, "X")
        for obj in bpy.data.objects:
            if obj.parent is None:
                obj.matrix_world = rot @ obj.matrix_world
        bpy.context.view_layer.update()


normalize_orientation()

scene = bpy.context.scene
result = {
    "source": source,
    "fps": scene.render.fps,
    "armatures": [],
    "meshes": [],
}

for arm in [o for o in bpy.data.objects if o.type == "ARMATURE"]:
    arm_data = {"name": arm.name, "bones": [], "matrix_world": [list(r) for r in arm.matrix_world]}
    mw = arm.matrix_world
    for b in arm.data.bones:
        head_w = mw @ b.head_local
        tail_w = mw @ b.tail_local
        ml = b.matrix_local.to_3x3()
        arm_data["bones"].append(
            {
                "name": b.name,
                "parent": b.parent.name if b.parent else None,
                "children": [c.name for c in b.children],
                "head": [round(v, 4) for v in b.head_local],
                "tail": [round(v, 4) for v in b.tail_local],
                "length": round(b.length, 4),
                "head_world": [round(v, 4) for v in head_w],
                "tail_world": [round(v, 4) for v in tail_w],
                "local_x": [round(v, 3) for v in (ml.col[0].normalized())],
                "local_y": [round(v, 3) for v in (ml.col[1].normalized())],
                "local_z": [round(v, 3) for v in (ml.col[2].normalized())],
                "deform": bool(b.use_deform),
                "rotation_mode": arm.pose.bones[b.name].rotation_mode if b.name in arm.pose.bones else "QUATERNION",
            }
        )
    result["armatures"].append(arm_data)

for m in [o for o in bpy.data.objects if o.type == "MESH"]:
    me = m.data
    result["meshes"].append(
        {
            "name": m.name,
            "vertices": len(me.vertices),
            "polygons": len(me.polygons),
            "materials": [s.material.name if s.material else None for s in m.material_slots],
            "shape_keys": len(me.shape_keys.key_blocks) if me.shape_keys else 0,
        }
    )

result["actions"] = [a.name for a in bpy.data.actions]
os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
with open(out_path, "w", encoding="utf-8") as fp:
    json.dump(result, fp)
print("INSPECT_OK", out_path)
