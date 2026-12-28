import bpy
import os
import math
from mathutils import Vector

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
IN_PATH = os.path.join(ROOT_DIR, "raw_assets", "gujjar_milk_truck_max_textured_mesh.glb")
OUT_PATH = os.path.join(ROOT_DIR, "public", "assets", "models", "gujjar_mazda_opt.glb")
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)


def get_mesh_bounds(objs):
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for obj in objs:
        if obj.type != "MESH" or not obj.data or len(obj.data.vertices) == 0:
            continue
        for corner in obj.bound_box:
            w = obj.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, w.x)
            min_v.y = min(min_v.y, w.y)
            min_v.z = min(min_v.z, w.z)
            max_v.x = max(max_v.x, w.x)
            max_v.y = max(max_v.y, w.y)
            max_v.z = max(max_v.z, w.z)
    return min_v, max_v


def count_tris(obj):
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(deps)
    mesh = eval_obj.to_mesh()
    mesh.calc_loop_triangles()
    n = len(mesh.loop_triangles)
    eval_obj.to_mesh_clear()
    return n


# 1. Clean empty scene & import base GLB
bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath=IN_PATH)
bpy.context.view_layer.update()

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not meshes:
    raise RuntimeError(f"No meshes found in {IN_PATH}")

# Remove any imported cameras/lights
for o in list(bpy.context.scene.objects):
    if o.type in ("CAMERA", "LIGHT"):
        bpy.data.objects.remove(o, do_unlink=True)

# Join all meshes into a single clean truck mesh if multiple exist
bpy.ops.object.select_all(action="DESELECT")
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
truck = bpy.context.view_layer.objects.active
truck.name = "Gujjar_Mazda_T3500"

# Clear parent while keeping world transform, remove leftover empties
world_mat = truck.matrix_world.copy()
truck.parent = None
truck.matrix_world = world_mat
truck.rotation_mode = "XYZ"
for o in list(bpy.context.scene.objects):
    if o != truck:
        bpy.data.objects.remove(o, do_unlink=True)

bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.context.view_layer.update()

# 2. Inspect orientation & align nose to -Y in Blender (-Z forward in glTF/Three.js)
min_v, max_v = get_mesh_bounds([truck])
size = max_v - min_v
print(f"[RAW BOUNDS] X={size.x:.3f}, Y={size.y:.3f}, Z={size.z:.3f}")

# Ensure longest horizontal axis runs along Y
if size.x > size.y:
    truck.rotation_euler = (0.0, 0.0, math.radians(90.0))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    min_v, max_v = get_mesh_bounds([truck])
    size = max_v - min_v

# Distinguish front cab vs rear milk cage:
# Blender +Y exports to glTF/Three.js -Z (forward).
# Front cab nose has lower average Z at its extreme tip than the tall rear milk cage.
y_span = max_v.y - min_v.y
neg_z_vals = []
pos_z_vals = []
for v in truck.data.vertices:
    if v.co.y < min_v.y + y_span * 0.14:
        neg_z_vals.append(v.co.z)
    elif v.co.y > max_v.y - y_span * 0.14:
        pos_z_vals.append(v.co.z)

neg_avg_z = sum(neg_z_vals) / max(1, len(neg_z_vals))
pos_avg_z = sum(pos_z_vals) / max(1, len(pos_z_vals))
print(f"[ORIENT CHECK] negY_avgZ={neg_avg_z:.4f} (n={len(neg_z_vals)}), posY_avgZ={pos_avg_z:.4f} (n={len(pos_z_vals)})")

# We want the nose at +Y in Blender so glTF Y-up export places nose strictly at -Z (Three.js forward)
if neg_avg_z < pos_avg_z:
    truck.rotation_euler = (0.0, 0.0, math.radians(180.0))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    print("[ORIENT] Rotated 180 deg around Z so nose faces +Y in Blender (-Z forward in Three.js)")
else:
    print("[ORIENT] Nose already aligned toward +Y in Blender (-Z forward in Three.js)")

# 3. Scale to realistic Mazda T3500 dimensions (Width 2.1m, Length 5.4m, Height 2.8m)
min_v, max_v = get_mesh_bounds([truck])
size = max_v - min_v
sx = 2.1 / max(size.x, 1e-4)
sy = 5.4 / max(size.y, 1e-4)
sz = 2.8 / max(size.z, 1e-4)
truck.scale = (sx, sy, sz)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

# 4. Snap lowest tire point cleanly to Z = 0 and center X/Y at (0, 0)
min_v, max_v = get_mesh_bounds([truck])
cx = (min_v.x + max_v.x) * 0.5
cy = (min_v.y + max_v.y) * 0.5
truck.location = (-cx, -cy, -min_v.z)
bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

min_f, max_f = get_mesh_bounds([truck])
fsize = max_f - min_f
print(f"[SCALED BOUNDS] W(X)={fsize.x:.3f}m, L(Y)={fsize.y:.3f}m, H(Z)={fsize.z:.3f}m, Zmin={min_f.z:.4f}")

# 5. Decimate from 40,000 tris down to ~12,500 tris (Collapse, ratio 0.32)
before_tris = count_tris(truck)
dec = truck.modifiers.new(name="Decimate_Opt", type="DECIMATE")
dec.decimate_type = "COLLAPSE"
dec.ratio = 0.32
dec.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier=dec.name)
after_tris = count_tris(truck)
print(f"[DECIMATE] {before_tris} -> {after_tris} tris")

# Smooth shade with auto-normal preservation
for poly in truck.data.polygons:
    poly.use_smooth = True

# 6. Fix PBR Material (Roughness 0.48, Metallic 0.25) & Resize Embedded Texture to 1024x1024
for mat in bpy.data.materials:
    if not mat.node_tree:
        continue
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            if "Roughness" in node.inputs and not node.inputs["Roughness"].is_linked:
                node.inputs["Roughness"].default_value = 0.48
            if "Metallic" in node.inputs and not node.inputs["Metallic"].is_linked:
                node.inputs["Metallic"].default_value = 0.25
            if "Transmission Weight" in node.inputs:
                node.inputs["Transmission Weight"].default_value = 0.0

for img in bpy.data.images:
    if img.size[0] > 0 and img.size[1] > 0:
        if img.size[0] != 1024 or img.size[1] != 1024:
            print(f"[TEXTURE] Resizing {img.name} from {img.size[0]}x{img.size[1]} to 1024x1024")
            img.scale(1024, 1024)
        img.pack()

# 7. Create 12 Clean Empty Anchor Nodes (relative to 2.1m W x 5.4m L x 2.8m H, nose at +Y -> glTF -Z)
hw = fsize.x * 0.5   # ~1.05m
hl = fsize.y * 0.5   # ~2.70m

anchors = {
    "Anchor_FrontMod":    (0.0,           hl - 0.02,   0.62),
    "Anchor_HoodSign":    (0.0,           hl - 0.55,   2.18),
    "Anchor_LeftSign":    (-hw - 0.02,   -0.55,        1.55),
    "Anchor_RightSign":   (hw + 0.02,    -0.55,        1.55),
    "Anchor_RearSign":    (0.0,          -hl - 0.02,   1.18),
    "Anchor_Wheel_FL":    (-hw + 0.16,    hl - 1.12,   0.42),
    "Anchor_Wheel_FR":    (hw - 0.16,     hl - 1.12,   0.42),
    "Anchor_Wheel_RL":    (-hw + 0.16,   -hl + 1.32,   0.44),
    "Anchor_Wheel_RR":    (hw - 0.16,    -hl + 1.32,   0.44),
    "Anchor_Headlight_L": (-hw + 0.28,    hl - 0.06,   0.88),
    "Anchor_Headlight_R": (hw - 0.28,     hl - 0.06,   0.88),
    "Anchor_Exhaust":     (-hw + 0.25,   -hl + 0.35,   0.46),
}

for name, loc in anchors.items():
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "PLAIN_AXES"
    emp.empty_display_size = 0.25
    emp.location = loc
    emp.parent = truck
    bpy.context.collection.objects.link(emp)

# 8. Export Draco-compressed GLB with JPEG quality 85
bpy.ops.export_scene.gltf(
    filepath=OUT_PATH,
    export_format="GLB",
    export_yup=True,
    export_apply=False,
    export_materials="EXPORT",
    export_image_format="JPEG",
    export_image_quality=85,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=10,
    export_draco_texcoord_quantization=12,
)

kb = os.path.getsize(OUT_PATH) / 1024.0
print(f"[EXPORTED] {OUT_PATH} ({kb:.1f} KB, {after_tris} tris, {len(anchors)} anchors)")
