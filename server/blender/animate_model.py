"""Blender worker: import a model, run an animation script against the rig, export GLB.

Usage: blender -b --python animate_model.py -- <job.json>

job.json: { "source": "...", "codeFile": "...", "output": "...", "resultFile": "..." }
The animation script is exec'd after import with an `armature` binding and a few
small helpers (find_bone / set_key / key_rot / key_loc) available in its globals.
The script must only keyframe the rig; importing/exporting is handled here.
"""
import bpy
import json
import math
import os
import re
import sys
import traceback
from mathutils import Euler

job_path = sys.argv[sys.argv.index("--") + 1]
job = json.load(open(job_path, encoding="utf-8"))
source = job["source"]
code_file = job["codeFile"]
output = job["output"]
result_file = job["resultFile"]
ext = os.path.splitext(source)[1].lower()

result = {"ok": False}


def finish(code=0):
    os.makedirs(os.path.dirname(os.path.abspath(result_file)), exist_ok=True)
    with open(result_file, "w", encoding="utf-8") as fp:
        json.dump(result, fp)
    sys.exit(code)


try:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=os.path.abspath(source))
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=os.path.abspath(source))
    else:
        raise RuntimeError(f"Unsupported source format: {ext}")

    # Normalize orientation: some GLB imports arrive lying along +Y in Blender
    # world space; stand them up along +Z so the exported (Y-up) GLB is upright.
    _arms0 = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if _arms0:
        _arm0 = max(_arms0, key=lambda a: len(a.data.bones))
        _mw = _arm0.matrix_world

        def _find_bone_name(rx):
            for b in _arm0.data.bones:
                if re.search(rx, b.name, re.I):
                    return b
            return None

        _pelvis = _find_bone_name(r"^Bip001 Pelvis$|^Hips_|^Bone_Root$|Pelvis")
        _head = _find_bone_name(r"^Bip001 Head$|^Head_|Kur_Head")
        if _pelvis and _head:
            _up = (_mw @ _head.head_local) - (_mw @ _pelvis.head_local)
            if abs(_up.y) > abs(_up.z) and _up.y > 0:
                from mathutils import Matrix

                _rot = Matrix.Rotation(math.radians(90.0), 4, "X")
                for _obj in bpy.data.objects:
                    if _obj.parent is None:
                        _obj.matrix_world = _rot @ _obj.matrix_world
                bpy.context.view_layer.update()

    # The rips contain duplicate meshes per extra UV set (Body_1_UV1, ...). The
    # web renderer ignores them and they only bloat the exported GLB.
    for obj in list(bpy.data.objects):
        if obj.type == "MESH" and re.search(r"_UV\d+$", obj.name, re.I):
            bpy.data.objects.remove(obj, do_unlink=True)

    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not armatures:
        raise RuntimeError("No armature found in source model.")
    # Primary rig = the one with the most bones (ignores weapon companion rigs).
    armature = max(armatures, key=lambda a: len(a.data.bones))

    scene = bpy.context.scene
    scene.render.fps = 30
    scene.render.fps_base = 1.0

    # Rest orientation of the armature object, so root (world-space) deltas composed
    # with key_root_rot keep the imported axis conversion instead of replacing it.
    if armature.rotation_mode == "QUATERNION":
        base_arm_quat = armature.rotation_quaternion.copy()
    else:
        base_arm_quat = armature.rotation_euler.to_quaternion()
    base_arm_loc = armature.location.copy()

    # Reset any imported animation state so the script starts from rest pose.
    for obj in bpy.data.objects:
        if obj.animation_data:
            obj.animation_data_clear()
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)
    for pb in armature.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    def find_bone(*names):
        """Find a pose bone by exact name, or by regex, or by case-insensitive substring."""
        if not names:
            return None
        for n in names:
            if n in armature.pose.bones:
                return armature.pose.bones[n]
        for n in names:
            try:
                rx = re.compile(n, re.I)
            except re.error:
                continue
            for pb in armature.pose.bones:
                if rx.search(pb.name):
                    return pb
        low = [str(n).lower() for n in names]
        for pb in armature.pose.bones:
            if any(x in pb.name.lower() for x in low):
                return pb
        return None

    def key_rot(pb, frame, rot_deg=(0.0, 0.0, 0.0)):
        """Set local XYZ euler rotation (degrees) on a pose bone and insert a keyframe."""
        if pb is None:
            return
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = tuple(math.radians(v) for v in rot_deg)
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)

    def key_loc(pb, frame, loc=(0.0, 0.0, 0.0)):
        if pb is None:
            return
        pb.location = loc
        pb.keyframe_insert(data_path="location", frame=frame)

    def key_scale(pb, frame, scl=(1.0, 1.0, 1.0)):
        if pb is None:
            return
        pb.scale = scl
        pb.keyframe_insert(data_path="scale", frame=frame)

    def key_root_rot(frame, rot_deg=(0.0, 0.0, 0.0)):
        """Euler delta (degrees) on the armature object, composed with its import transform."""
        delta = Euler(tuple(math.radians(v) for v in rot_deg), "XYZ").to_quaternion()
        armature.rotation_mode = "QUATERNION"
        armature.rotation_quaternion = delta @ base_arm_quat
        armature.keyframe_insert(data_path="rotation_quaternion", frame=frame)

    def key_root_loc(frame, loc=(0.0, 0.0, 0.0)):
        armature.location = base_arm_loc + __import__("mathutils").Vector(loc)
        armature.keyframe_insert(data_path="location", frame=frame)

    ns = {
        "__name__": "__main__",
        "__builtins__": __builtins__,
        "bpy": bpy,
        "math": math,
        "armature": armature,
        "scene": scene,
        "find_bone": find_bone,
        "key_rot": key_rot,
        "key_loc": key_loc,
        "key_scale": key_scale,
        "key_root_rot": key_root_rot,
        "key_root_loc": key_root_loc,
        "RAD": math.radians,
        "DEG": math.degrees,
    }

    code = open(code_file, encoding="utf-8").read()
    exec(compile(code, "generated_animation.py", "exec"), ns)
    result["code"] = code

    # ---- Collect the animation that the script produced ---------------------
    action = None
    action_holder = None
    for obj in bpy.data.objects:
        ad = obj.animation_data
        if ad and ad.action:
            action = ad.action
            action_holder = obj
            break
    if action is None:
        # Fall back to the newest action created in this session.
        if bpy.data.actions:
            action = bpy.data.actions[-1]
            armature.animation_data_create()
            armature.animation_data.action = action
            action_holder = armature
        else:
            raise RuntimeError("The script did not create any animation (no keyframes on the rig).")

    # Slotted actions (Blender 4.4+): make sure the assigned slot is valid.
    if hasattr(action, "slots") and action_holder is not None:
        try:
            ad = action_holder.animation_data
            if ad is not None and getattr(ad, "action_slot", None) is None and len(action.slots):
                ad.action_slot = action.slots[0]
        except Exception:
            pass

    fr = action.frame_range
    start = int(math.floor(min(fr[0], fr[1])))
    end = int(math.ceil(max(fr[0], fr[1])))
    if end <= start:
        end = start + 1
    scene.frame_start = start
    scene.frame_end = end
    scene.frame_set(start)

    # detach any other actions so only our clip is exported
    for act in list(bpy.data.actions):
        if act is not action:
            bpy.data.actions.remove(act)
    for obj in bpy.data.objects:
        ad = obj.animation_data
        if ad and ad.action and ad.action is not action:
            ad.action = None

    os.makedirs(os.path.dirname(os.path.abspath(output)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(output),
        export_format="GLB",
        export_materials="EXPORT",
        export_image_format="NONE",
        export_animations=True,
        export_animation_mode="ACTIVE_ACTIONS",
        export_force_sampling=True,
        export_frame_range=True,
        export_bake_animation=True,
        export_optimize_animation_size=False,
        export_morph=False,
        export_yup=True,
    )

    result.update(
        {
            "ok": True,
            "action": action.name,
            "frameStart": start,
            "frameEnd": end,
            "fps": 30,
            "duration": round((end - start) / 30.0, 4),
            "output": output,
        }
    )
    finish(0)
except Exception as exc:  # noqa: BLE001
    result["error"] = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
    print(result["error"])
    finish(1)
