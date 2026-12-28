import bpy
import os
import re
import math
from mathutils import Vector

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
IN_PATH = os.path.join(ROOT_DIR, "raw_assets", "gujjar_milk_truck_AAA_final.glb")
OUT_PATH = os.path.join(ROOT_DIR, "public", "assets", "models", "gujjar_mazda_aaa_opt.glb")
CAN_OUT_PATH = os.path.join(ROOT_DIR, "public", "assets", "models", "milk_can_projectile.glb")
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)


def get_bounds(objs):
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for obj in objs:
        if obj.type != "MESH" or not obj.data or len(obj.data.vertices) == 0:
            continue
        for c in obj.bound_box:
            w = obj.matrix_world @ Vector(c)
            min_v.x = min(min_v.x, w.x)
            min_v.y = min(min_v.y, w.y)
            min_v.z = min(min_v.z, w.z)
            max_v.x = max(max_v.x, w.x)
            max_v.y = max(max_v.y, w.y)
            max_v.z = max(max_v.z, w.z)
    return min_v, max_v


def join_group(objs, new_name, center_origin="center"):
    valid = [o for o in objs if o.type == "MESH" and o.data and len(o.data.vertices) > 0]
    if not valid:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in valid:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        if o.data.users > 1:
            o.data = o.data.copy()
        o.select_set(True)
    bpy.context.view_layer.objects.active = valid[0]
    if len(valid) > 1:
        bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = new_name
    res.rotation_mode = "XYZ"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    min_v, max_v = get_bounds([res])
    if center_origin == "center":
        pivot = (min_v + max_v) * 0.5
    elif center_origin == "bottom":
        pivot = Vector(((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z))
    else:
        pivot = Vector((0.0, 0.0, 0.0))

    bpy.context.scene.cursor.location = pivot
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    return res


def decimate_to_target(obj, target_tris):
    obj.data.calc_loop_triangles()
    tris = len(obj.data.loop_triangles)
    if tris <= target_tris:
        return tris
    ratio = max(0.08, min(0.95, target_tris / float(tris)))
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new("Decimate_AAA", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


# 1. Import AAA GLB
bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath=IN_PATH)
bpy.context.view_layer.update()

# Remove cameras, lights, oversized stray reference meshes (e.g. 52m UP_Ref_RadioAntenna), and microscopic bolt bloat
removed = 0
all_meshes = []
for o in list(bpy.context.scene.objects):
    if o.type in ("CAMERA", "LIGHT"):
        bpy.data.objects.remove(o, do_unlink=True)
        continue
    if o.type != "MESH":
        continue
    nl = o.name.lower()
    mn, mx = get_bounds([o])
    sz = mx - mn
    if (
        "radioantenna" in nl
        or max(sz.x, sz.y, sz.z) > 8.0
        or any(k in nl for k in ("microhexbolt", "domerivet", "minibeadstrand", "phillips_screws", "balanceweights", "valvecaps", "valvestems"))
    ):
        bpy.data.objects.remove(o, do_unlink=True)
        removed += 1
        continue
    all_meshes.append(o)

print(f"[AAA CLEAN] Kept {len(all_meshes)} meshes, removed {removed} stray/micro meshes")

# 2. Align & Normalize uniformly under a clean root
roots = [o for o in bpy.context.scene.objects if o.parent is None]
norm_root = bpy.data.objects.new("AAA_NormRoot", None)
norm_root.rotation_mode = "XYZ"
bpy.context.collection.objects.link(norm_root)
for r in roots:
    r.parent = norm_root
bpy.context.view_layer.update()

min_v, max_v = get_bounds(all_meshes)
size = max_v - min_v
print(f"[AAA TRUCK BOUNDS] W(X)={size.x:.2f}m, L(Y)={size.y:.2f}m, H(Z)={size.z:.2f}m")

# Cab nose is at -Y in the raw AAA file; rotate 180 deg so nose is +Y in Blender -> -Z forward in Three.js
cab_objs = [o for o in all_meshes if "cab_front" in o.name.lower() or "wheel_front" in o.name.lower()]
rear_objs = [o for o in all_meshes if "wheel_rear" in o.name.lower() or "rearbumper" in o.name.lower()]
cab_y = sum(((get_bounds([o])[0].y + get_bounds([o])[1].y) * 0.5 for o in cab_objs)) / max(1, len(cab_objs))
rear_y = sum(((get_bounds([o])[0].y + get_bounds([o])[1].y) * 0.5 for o in rear_objs)) / max(1, len(rear_objs))
if cab_y < rear_y:
    norm_root.rotation_euler = (0.0, 0.0, math.radians(180.0))
    bpy.context.view_layer.update()
    print("[AAA ORIENT] Rotated 180 deg -> nose at +Y (-Z forward in Three.js)")

# Uniform scale to 5.4m length, ground tires strictly to Z = 0, center X/Y at 0
min_v, max_v = get_bounds(all_meshes)
size = max_v - min_v
s = 5.4 / max(size.y, 1e-4)
norm_root.scale = (s, s, s)
bpy.context.view_layer.update()

min_v, max_v = get_bounds(all_meshes)
cx = (min_v.x + max_v.x) * 0.5
cy = (min_v.y + max_v.y) * 0.5
norm_root.location = (-cx, -cy, -min_v.z)
bpy.context.view_layer.update()

min_f, max_f = get_bounds(all_meshes)
fsize = max_f - min_f
print(f"[AAA FINAL BOUNDS] W={fsize.x:.2f}m, L={fsize.y:.2f}m, H={fsize.z:.2f}m, Zmin={min_f.z:.4f}")

# 3. Partition into Truck_Body, Gujjar_3D_Signage, 4 Separate Wheels (exact tires/rims/hubs only!), and 24 Individual Milk Cans + Lids
wheel_buckets = {"Wheel_FL": [], "Wheel_FR": [], "Wheel_RL": [], "Wheel_RR": []}
can_buckets = {}
lid_buckets = {}
signage_meshes = []
body_meshes = []

for obj in all_meshes:
    nl = obj.name.lower()

    m_can = re.search(r"milkcan_(\d+)", nl)
    if m_can:
        cid = m_can.group(1)
        if "lid" in nl or "gasket" in nl:
            lid_buckets.setdefault(cid, []).append(obj)
        else:
            can_buckets.setdefault(cid, []).append(obj)
        continue

    # Keep 3D GUJJAR MILK WHOLESALERS lettering separate so rival dairies can hide it & print their own name!
    if "brand_" in nl or "gujjar" in nl or "wholesalers" in nl or "milk_subtext" in nl:
        signage_meshes.append(obj)
        continue

    if nl.startswith("wheel_front_left_") and any(k in nl for k in ("tire", "rim", "hub", "brakedrum")):
        wheel_buckets["Wheel_FL"].append(obj)
        continue
    if nl.startswith("wheel_front_right_") and any(k in nl for k in ("tire", "rim", "hub", "brakedrum")):
        wheel_buckets["Wheel_FR"].append(obj)
        continue
    if nl.startswith("wheel_rear_left_") and any(k in nl for k in ("tire", "rim", "hub", "brakedrum")):
        wheel_buckets["Wheel_RL"].append(obj)
        continue
    if nl.startswith("wheel_rear_right_") and any(k in nl for k in ("tire", "rim", "hub", "brakedrum")):
        wheel_buckets["Wheel_RR"].append(obj)
        continue

    body_meshes.append(obj)

truck_root = bpy.data.objects.new("Gujjar_Mazda_AAA", None)
bpy.context.collection.objects.link(truck_root)

body_obj = join_group(body_meshes, "Truck_Body", center_origin="origin")
if body_obj:
    tb = decimate_to_target(body_obj, 28000)
    body_obj.parent = truck_root
    print(f"[PART] Truck_Body: {tb} tris")

sign_obj = join_group(signage_meshes, "Gujjar_3D_Signage", center_origin="origin")
if sign_obj:
    sign_obj.parent = truck_root
    print(f"[PART] Gujjar_3D_Signage: {len(sign_obj.data.polygons)} faces (toggleable for rivals!)")

# Add clean UV-mapped signboard planes flush on Front Hood, Left Side, and Right Side for rival dairy names!
def make_sign_plane(name, loc, scale_xy, rot_euler):
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=loc, rotation=rot_euler)
    pl = bpy.context.active_object
    pl.name = name
    pl.scale = (scale_xy[0], scale_xy[1], 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mat = bpy.data.materials.new(name=f"Mat_{name}")
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.35
    bsdf.inputs["Metallic"].default_value = 0.15
    pl.data.materials.append(mat)
    pl.parent = truck_root
    return pl

hw_s = fsize.x * 0.5
hl_s = fsize.y * 0.5
# Front hood signboard facing +Y (which exports to -Z forward in Three.js)
make_sign_plane("Sign_Front", (0.0, hl_s - 0.13, 1.16), (1.18, 0.36), (math.radians(-82.0), 0.0, math.pi))
# Left side signboard facing -X
make_sign_plane("Sign_Left",  (-hw_s + 0.02, -0.58, 1.56), (1.68, 0.50), (math.radians(90.0), 0.0, math.radians(-90.0)))
# Right side signboard facing +X
make_sign_plane("Sign_Right", (hw_s - 0.02,  -0.58, 1.56), (1.68, 0.50), (math.radians(90.0), 0.0, math.radians(90.0)))

wheel_objs = {}
for wname, wlist in wheel_buckets.items():
    wobj = join_group(wlist, wname, center_origin="center")
    if wobj:
        tw = decimate_to_target(wobj, 1600)
        wobj.parent = truck_root
        wheel_objs[wname] = wobj
        print(f"[PART] {wname}: {tw} tris @ ({wobj.location.x:.2f}, {wobj.location.y:.2f}, {wobj.location.z:.2f})")

first_can_obj = None
for cid in sorted(can_buckets.keys()):
    cobj = join_group(can_buckets[cid], f"MilkCan_{cid}", center_origin="bottom")
    if cobj:
        decimate_to_target(cobj, 360)
        cobj.parent = truck_root
        if first_can_obj is None:
            first_can_obj = cobj

for cid in sorted(lid_buckets.keys()):
    lobj = join_group(lid_buckets[cid], f"MilkCan_{cid}_Lid", center_origin="center")
    if lobj:
        decimate_to_target(lobj, 140)
        lobj.parent = truck_root

print(f"[PARTS] Wheels={len(wheel_objs)}, Cans={len(can_buckets)}, Lids={len(lid_buckets)}")

# Clean leftover empties
for o in list(bpy.context.scene.objects):
    if o.type == "EMPTY" and o != truck_root:
        bpy.data.objects.remove(o, do_unlink=True)

# 4. Sanitize PBR Materials for WebGL & ensure tires are rich dark commercial rubber
for mat in bpy.data.materials:
    if not mat.node_tree:
        continue
    ml = mat.name.lower()
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            if "Transmission Weight" in node.inputs:
                node.inputs["Transmission Weight"].default_value = 0.0
            if "tire" in ml or "rubber" in ml:
                node.inputs["Base Color"].default_value = (0.045, 0.047, 0.052, 1.0)
                node.inputs["Roughness"].default_value = 0.82
                node.inputs["Metallic"].default_value = 0.02
            elif "Roughness" in node.inputs and not node.inputs["Roughness"].is_linked:
                r = node.inputs["Roughness"].default_value
                node.inputs["Roughness"].default_value = max(0.14, min(0.92, r))

# 5. Attach all 12 Anchor Nodes cleanly to truck_root
hw = fsize.x * 0.5
hl = fsize.y * 0.5
anchors = {
    "Anchor_FrontMod":    (0.0,           hl - 0.02,   0.58),
    "Anchor_HoodSign":    (0.0,           hl - 0.55,   2.18),
    "Anchor_LeftSign":    (-hw - 0.02,   -0.55,        1.55),
    "Anchor_RightSign":   (hw + 0.02,    -0.55,        1.55),
    "Anchor_RearSign":    (0.0,          -hl - 0.02,   1.18),
    "Anchor_Wheel_FL":    tuple(wheel_objs["Wheel_FL"].location),
    "Anchor_Wheel_FR":    tuple(wheel_objs["Wheel_FR"].location),
    "Anchor_Wheel_RL":    tuple(wheel_objs["Wheel_RL"].location),
    "Anchor_Wheel_RR":    tuple(wheel_objs["Wheel_RR"].location),
    "Anchor_Headlight_L": (-hw + 0.28,    hl - 0.06,   0.88),
    "Anchor_Headlight_R": (hw - 0.28,     hl - 0.06,   0.88),
    "Anchor_Exhaust":     (-hw + 0.25,   -hl + 0.35,   0.46),
}
for name, loc in anchors.items():
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "PLAIN_AXES"
    emp.empty_display_size = 0.25
    emp.location = loc
    emp.parent = truck_root
    bpy.context.collection.objects.link(emp)

# 6. Export Draco-compressed AAA Truck GLB
bpy.ops.export_scene.gltf(
    filepath=OUT_PATH,
    export_format="GLB",
    export_yup=True,
    export_apply=False,
    export_materials="EXPORT",
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
)
kb = os.path.getsize(OUT_PATH) / 1024.0
print(f"[EXPORTED AAA] {OUT_PATH} ({kb:.1f} KB)")

# 7. Export standalone MilkCan_Projectile GLB
if first_can_obj:
    bpy.ops.object.select_all(action="DESELECT")
    can_dup = first_can_obj.copy()
    can_dup.data = first_can_obj.data.copy()
    can_dup.parent = None
    can_dup.location = (0.0, 0.0, 0.0)
    can_dup.name = "MilkCan_Projectile"
    bpy.context.collection.objects.link(can_dup)
    can_dup.select_set(True)
    bpy.context.view_layer.objects.active = can_dup
    bpy.ops.export_scene.gltf(
        filepath=CAN_OUT_PATH,
        export_format="GLB",
        export_yup=True,
        use_selection=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    ckb = os.path.getsize(CAN_OUT_PATH) / 1024.0
    print(f"[EXPORTED PROJECTILE] {CAN_OUT_PATH} ({ckb:.1f} KB)")
