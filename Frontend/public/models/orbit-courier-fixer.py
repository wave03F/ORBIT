import bpy
from mathutils import Vector

# ============================================================
# ORBIT COURIER — BONE + MESH + ANIMATION FIXER
# ------------------------------------------------------------
# Makes an arbitrary rigged courier GLB match EXACTLY what the
# ORBIT frontend code requires. Verified against:
#   courier.tsx           -> run clip (duration > 0.3), Hips/Spine02/neck
#   courier-greeting.ts   -> RightArm / RightForeArm / RightHand (throws if missing)
#   bag-suspension.ts     -> bone "CourierBag" (throws if missing)
#   scene-optimization.ts -> mesh name starts with "Delivery_Bag", skinned
#                            rigidly (100%) to a single bone
#
# Run inside Blender's Scripting tab with the imported courier selected.
# ============================================================

# ---- 1. Bone name map (hard-coded in the ORBIT codebase) ----
BONE_RENAME_MAP = {
    "mixamorig:Hips": "Hips",
    "mixamorig:Spine2": "Spine02",
    "mixamorig:Neck": "neck",
    "mixamorig:RightArm": "RightArm",
    "mixamorig:RightForeArm": "RightForeArm",
    "mixamorig:RightHand": "RightHand",
    # no-prefix fallbacks (identity or near-identity)
    "Spine2": "Spine02",
    "Neck": "neck",
    # Already-correct names are intentionally omitted so we never rename
    # a bone onto a name that already exists.
}

REQUIRED_BONES = [
    "Hips", "Spine02", "neck",
    "RightArm", "RightForeArm", "RightHand", "CourierBag",
]
BAG_MESH_PREFIX = "Delivery_Bag"
MIN_RUN_DURATION = 0.3  # seconds; courier.tsx filters clips by this


def find_armature():
    arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    if not arms:
        raise RuntimeError("No Armature found in the scene.")
    if len(arms) > 1:
        print(f"WARNING: {len(arms)} armatures found; using '{arms[0].name}'.")
    return arms[0]


def rename_bones(armature):
    bpy.context.view_layer.objects.active = armature
    armature.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    renamed = {}
    for old, new in BONE_RENAME_MAP.items():
        eb = armature.data.edit_bones.get(old)
        if eb and old != new:
            # Don't clobber an existing target bone.
            if armature.data.edit_bones.get(new):
                print(f"SKIP rename {old} -> {new} (target exists)")
                continue
            print(f"Rename bone: {old} -> {new}")
            eb.name = new
            renamed[old] = new
    bpy.ops.object.mode_set(mode="OBJECT")
    return renamed


def rename_vertex_groups(armature, renamed):
    """Skinned meshes reference bones by vertex-group name — rename those too,
    or the mesh deforms off the wrong (now-missing) group."""
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        # Only meshes skinned to this armature.
        if not any(m.type == "ARMATURE" and m.object == armature
                   for m in obj.modifiers):
            continue
        for old, new in renamed.items():
            vg = obj.vertex_groups.get(old)
            if vg and not obj.vertex_groups.get(new):
                print(f"Rename vertex group on {obj.name}: {old} -> {new}")
                vg.name = new


def rename_animation_channels(armature, renamed):
    """Rename fcurve data paths so existing actions keep driving the renamed
    bones. Without this, the run/idle animation targets vanished bone names."""
    ad = armature.animation_data
    actions = set()
    if ad and ad.action:
        actions.add(ad.action)
    for a in bpy.data.actions:
        actions.add(a)
    for action in actions:
        for fcurve in action.fcurves:
            dp = fcurve.data_path  # e.g. pose.bones["mixamorig:Hips"].rotation_quaternion
            for old, new in renamed.items():
                token = f'pose.bones["{old}"]'
                if token in dp:
                    fcurve.data_path = dp.replace(token, f'pose.bones["{new}"]')
                    print(f"Rename anim channel: {old} -> {new} ({action.name})")
                    break


def ensure_courier_bag_bone(armature):
    """CourierBag is a hang point on the TORSO (bag-suspension.ts applies
    gravity/pelvis-yaw sway relative to the body), so parent it to Spine02/
    Hips — never the hand (that would make it swing with the greeting wave)."""
    if armature.data.bones.get("CourierBag"):
        print("CourierBag bone already exists.")
        return
    bpy.ops.object.mode_set(mode="EDIT")
    ebs = armature.data.edit_bones
    anchor = ebs.get("Spine02") or ebs.get("Hips")
    if not anchor:
        bpy.ops.object.mode_set(mode="OBJECT")
        print("ERROR: no Spine02/Hips to anchor CourierBag.")
        return
    bag = ebs.new("CourierBag")
    # Place slightly to the character's left-back of the spine anchor, a
    # believable sling/messenger-bag mount. Adjust in Blender if needed.
    bag.head = anchor.head.copy()
    bag.tail = anchor.head + Vector((0.0, -0.08, 0.0))
    bag.parent = anchor
    bpy.ops.object.mode_set(mode="OBJECT")
    print("Created CourierBag bone parented to", anchor.name)


def ensure_delivery_bag_mesh(armature):
    """scene-optimization.ts converts a mesh whose name starts with
    'Delivery_Bag' and is skinned 100% to one bone into a static mesh. Create
    one if absent so the bag actually renders and the optimization applies."""
    existing = [o for o in bpy.context.scene.objects
                if o.type == "MESH" and o.name.startswith(BAG_MESH_PREFIX)]
    if existing:
        bag = existing[0]
        print(f"Delivery_Bag mesh already present: {bag.name}")
    else:
        # Build a small placeholder box at the CourierBag bone position.
        bpy.ops.object.mode_set(mode="OBJECT")
        bone = armature.data.bones.get("CourierBag")
        loc = (armature.matrix_world @ bone.head_local) if bone else armature.location
        bpy.ops.mesh.primitive_cube_add(size=0.18, location=loc)
        bag = bpy.context.active_object
        bag.name = "Delivery_Bag"
        print("Created placeholder Delivery_Bag mesh (replace with real art).")

    # Rigidly skin the whole bag to CourierBag at weight 1.0.
    for vg in list(bag.vertex_groups):
        bag.vertex_groups.remove(vg)
    grp = bag.vertex_groups.new(name="CourierBag")
    grp.add(range(len(bag.data.vertices)), 1.0, "REPLACE")
    if not any(m.type == "ARMATURE" for m in bag.modifiers):
        mod = bag.modifiers.new("Armature", "ARMATURE")
        mod.object = armature
    else:
        for m in bag.modifiers:
            if m.type == "ARMATURE":
                m.object = armature
    if bag.parent != armature:
        bag.parent = armature
    print("Delivery_Bag rigidly skinned to CourierBag (weight 1.0).")


def check_run_animation():
    """courier.tsx throws if no animation clip has duration > 0.3s."""
    longest = 0.0
    for action in bpy.data.actions:
        if action.frame_range:
            start, end = action.frame_range
            fps = bpy.context.scene.render.fps or 24
            dur = (end - start) / fps
            longest = max(longest, dur)
    if longest > MIN_RUN_DURATION:
        print(f"✓ Run animation OK (longest clip ~{longest:.2f}s).")
        return True
    print(f"✗ NO run clip > {MIN_RUN_DURATION}s (longest ~{longest:.2f}s). "
          "Import/author a run cycle before exporting.")
    return False


def validate(armature):
    print("\n========== ORBIT COURIER VALIDATION ==========")
    missing = []
    for name in REQUIRED_BONES:
        if armature.data.bones.get(name):
            print(f"✓ bone {name}")
        else:
            print(f"✗ MISSING bone {name}")
            missing.append(name)

    bag_mesh = [o for o in bpy.context.scene.objects
                if o.type == "MESH" and o.name.startswith(BAG_MESH_PREFIX)]
    if bag_mesh:
        print(f"✓ mesh {bag_mesh[0].name} (starts with {BAG_MESH_PREFIX})")
    else:
        print(f"✗ MISSING mesh starting with {BAG_MESH_PREFIX}")
        missing.append(BAG_MESH_PREFIX)

    run_ok = check_run_animation()
    print("==============================================")
    if not missing and run_ok:
        print("SUCCESS: model matches the ORBIT contract.")
        print("Export: GLB, +Y up, Draco compression ON.")
    else:
        print("INCOMPLETE — fix the ✗ items above before exporting.")


def main():
    arm = find_armature()
    print(f"Using Armature: {arm.name}")
    renamed = rename_bones(arm)
    rename_vertex_groups(arm, renamed)
    rename_animation_channels(arm, renamed)
    ensure_courier_bag_bone(arm)
    ensure_delivery_bag_mesh(arm)
    validate(arm)
    print("Done.")


main()
