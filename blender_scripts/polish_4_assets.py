r"""
Final 4-asset precision polish:
1. Extract 3 clean individual Karachi vehicles from traffic_ai_vehicles_lowpoly.glb:
   - city_traffic_sedan.glb (brown sedan)
   - karachi_suv.glb (navy blue SUV)
   - karachi_van.glb (blue passenger HiAce van)
2. Fix classic_datsun_sedan.glb (strip stray floating vertices/plane, exact vertex-centered Z=0, silver paint)
3. Fix barra_farm.glb & custom_fastback_car.glb exact vertex-level Z=0
4. Flip pakistani_truck_classic.glb 180 deg back so cab mirrors face -Y forward
5. Update manifest.json and render audit_final_all.png!
"""
import bpy
import os
import json
import math
from mathutils import Vector

ROOT = r"E:\GAME MADE\doodh-mazda-race"
SRC_SF = r"E:\GAME MADE\3d sketch fab"
OUT_SF = os.path.join(ROOT, "public", "assets", "models", "sketchfab")
OUT_CAR = os.path.join(OUT_SF, "traffic_car")
OUT_HEAVY = os.path.join(OUT_SF, "traffic_heavy")
OUT_PROPS = os.path.join(ROOT, "public", "assets", "models", "props")
SCRATCH = r"C:\Users\Optimus\.gemini\antigravity\brain\2919f0ee-c208-46bf-8f13-0fe72d303808\scratch"


def vert_bounds(obj):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    mw = obj.matrix_world
    for v in obj.data.vertices:
        w = mw @ v.co
        mn.x, mn.y, mn.z = min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)
        mx.x, mx.y, mx.z = max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)
    return mn, mx


def join_bake_clean(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    valid = [o for o in objs if o.type == "MESH" and o.data and len(o.data.vertices) > 0]
    if not valid:
        return None
    # Bake world transforms into new clean mesh copies (eliminates any glTF parent matrix quirk!)
    deps = bpy.context.evaluated_depsgraph_get()
    baked = []
    for o in valid:
        ev = o.evaluated_get(deps)
        me = bpy.data.meshes.new_from_object(ev)
        if len(me.vertices) == 0:
            bpy.data.meshes.remove(me)
            continue
        me.transform(o.matrix_world)
        no = bpy.data.objects.new(o.name + "_C", me)
        bpy.context.collection.objects.link(no)
        baked.append(no)
    keep = set(baked)
    for o in list(bpy.context.scene.objects):
        if o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in baked:
        o.select_set(True)
    bpy.context.view_layer.objects.active = baked[0]
    if len(baked) > 1:
        bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = name
    res.location = (0, 0, 0)
    res.rotation_euler = (0, 0, 0)
    res.scale = (1, 1, 1)
    return res


def center_scale_export(obj, out_glb, target_length=None, target_height=None, rot_z_deg=0.0, max_tris=9500):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    if abs(rot_z_deg) > 0.01:
        obj.rotation_euler.z = math.radians(rot_z_deg)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    mn, mx = vert_bounds(obj)
    sz = mx - mn
    if target_length is not None and sz.x > sz.y * 1.15:
        obj.rotation_euler.z = math.pi * 0.5
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        mn, mx = vert_bounds(obj)
        sz = mx - mn

    if target_length is not None and sz.y > 1e-4:
        sc = target_length / sz.y
    elif target_height is not None and sz.z > 1e-4:
        sc = target_height / sz.z
    else:
        sc = 1.0

    # Directly scale & ground vertices at exact Z = 0, centered X/Y = 0!
    cx, cy, z0 = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5, mn.z
    for v in obj.data.vertices:
        v.co.x = (v.co.x - cx) * sc
        v.co.y = (v.co.y - cy) * sc
        v.co.z = (v.co.z - z0) * sc
    obj.data.update()

    obj.data.calc_loop_triangles()
    cur = len(obj.data.loop_triangles)
    if cur > max_tris:
        mod = obj.modifiers.new("Opt", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.05, float(max_tris) / float(cur))
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.data.calc_loop_triangles()
    tris = len(obj.data.loop_triangles)

    for img in bpy.data.images:
        if img.size[0] > 512 or img.size[1] > 512:
            try:
                img.scale(min(img.size[0], 512), min(img.size[1], 512))
                img.pack()
            except Exception:
                pass

    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_yup=True,
        export_animations=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=80,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    mn2, mx2 = vert_bounds(obj)
    sz2 = mx2 - mn2
    kb = os.path.getsize(out_glb) / 1024.0
    print(f"[POLISHED] {os.path.basename(out_glb)} | {kb:.1f} KB | {tris} tris | W={sz2.x:.2f} L={sz2.y:.2f} H={sz2.z:.2f} | zMin={mn2.z:.3f}")
    return round(sz2.x, 2), round(sz2.y, 2), round(sz2.z, 2), round(kb, 1), tris


# 1. EXTRACT 3 INDIVIDUAL KARACHI VEHICLES (Sedan, SUV, HiAce Van) from traffic_ai_vehicles_lowpoly.glb by X/Y cluster!
city_src = os.path.join(SRC_SF, "traffic_ai_vehicles_lowpoly.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=city_src)
bpy.context.view_layer.update()
# Cluster meshes by spatial proximity (grid spacing in pack is ~4m!)
mesh_info = []
for o in bpy.context.scene.objects:
    if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
        continue
    mn, mx = vert_bounds(o)
    c = (mn + mx) * 0.5
    mesh_info.append((o.name, c, mx - mn))
# Build greedy clusters within 2.4m XY distance
clusters = []
for name, c, sz in mesh_info:
    placed = False
    for cl in clusters:
        if math.hypot(c.x - cl["cx"], c.y - cl["cy"]) < 2.6:
            cl["names"].append(name)
            cl["cx"] = (cl["cx"] * (len(cl["names"]) - 1) + c.x) / len(cl["names"])
            cl["cy"] = (cl["cy"] * (len(cl["names"]) - 1) + c.y) / len(cl["names"])
            cl["maxH"] = max(cl["maxH"], sz.z)
            cl["maxL"] = max(cl["maxL"], sz.x, sz.y)
            placed = True
            break
    if not placed:
        clusters.append({"cx": c.x, "cy": c.y, "names": [name], "maxH": sz.z, "maxL": max(sz.x, sz.y)})
clusters.sort(key=lambda cl: (round(cl["cy"] / 3.0), cl["cx"]))
for idx, cl in enumerate(clusters):
    print(f"CLUSTER {idx}: n={len(cl['names'])} pos=({cl['cx']:.1f},{cl['cy']:.1f}) H={cl['maxH']:.2f} L={cl['maxL']:.2f} sample={cl['names'][:2]}")

# Pick up to 3 clean civilian passenger car/SUV/van clusters (exclude tall buses/ambulances/police by height/sample name!)
picked_specs = []
for cl in clusters:
    joined_names = " ".join(cl["names"]).lower()
    if any(b in joined_names for b in ("bus", "ambul", "police", "fire", "garbage", "tow", "truck")):
        continue
    if len(cl["names"]) >= 2:
        picked_specs.append(cl)

# Export first 3 clean civilian clusters as city_traffic_sedan.glb, karachi_suv.glb, karachi_van.glb
extra_manifest_entries = []
export_targets = [
    ("city_traffic_sedan.glb", 4.40),
    ("karachi_suv.glb", 4.65),
    ("karachi_van.glb", 4.85),
]
city_dims_map = {}
for idx, (fname, tlen) in enumerate(export_targets):
    if idx >= len(picked_specs):
        break
    cl_names = set(picked_specs[idx]["names"])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=city_src)
    bpy.context.view_layer.update()
    keep = [o for o in bpy.context.scene.objects if o.name in cl_names]
    out_p = os.path.join(OUT_CAR, fname)
    obj = join_bake_clean(keep, fname[:-4])
    dims = center_scale_export(obj, out_p, target_length=tlen, max_tris=6500)
    city_dims_map[fname] = dims

# 2. FIX CLASSIC DATSUN SEDAN (strip stray distant/floor objects, metallic pearl silver, exact Z=0!)
datsun_src = os.path.join(SRC_SF, "free_1972_datsun_240k_gt.glb")
datsun_out = os.path.join(OUT_CAR, "classic_datsun_sedan.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=datsun_src)
bpy.context.view_layer.update()
d_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.vertices) > 0]
# Keep only meshes close to the largest car body mesh (drops any stray distant wheel or studio floor!)
d_sizes = []
for o in d_meshes:
    mn, mx = vert_bounds(o)
    d_sizes.append((len(o.data.vertices), (mn + mx) * 0.5, mx - mn, o))
d_sizes.sort(key=lambda x: x[0], reverse=True)
body_center = d_sizes[0][1]
body_span = max(d_sizes[0][2])
d_keep = []
for nverts, c, sz, o in d_sizes:
    nl = o.name.lower()
    if any(k in nl for k in ("plane", "floor", "shadow", "ground")) and sz.z < 0.08 * max(sz.x, sz.y, 1e-4):
        continue
    if sz.z < 0.015 * max(sz.x, sz.y, 1e-4) and len(o.data.polygons) <= 16:
        continue
    if (c - body_center).length > body_span * 1.15:
        continue
    d_keep.append(o)
for m in bpy.data.materials:
    if m.node_tree:
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                bc = n.inputs["Base Color"].default_value
                if bc[0] > 0.45 and bc[2] > 0.45 and bc[1] < 0.55:
                    n.inputs["Base Color"].default_value = (0.78, 0.80, 0.83, 1.0)
                    n.inputs["Metallic"].default_value = 0.48
                    n.inputs["Roughness"].default_value = 0.24
dat_obj = join_bake_clean(d_keep, "classic_datsun_sedan")
datsun_dims = center_scale_export(dat_obj, datsun_out, target_length=4.40, max_tris=9000)

# 3. FIX MUSTANG FASTBACK exact vertex Z=0
mustang_out = os.path.join(OUT_CAR, "custom_fastback_car.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=mustang_out)
bpy.context.view_layer.update()
m_obj = join_bake_clean([o for o in bpy.context.scene.objects if o.type == "MESH"], "custom_fastback_car")
mustang_dims = center_scale_export(m_obj, mustang_out, target_length=4.55, max_tris=9500)

# 4. FIX BARRA FARM exact vertex Z=0 (removes floating 2.528m offset!)
barra_out = os.path.join(OUT_PROPS, "barra_farm.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=barra_out)
bpy.context.view_layer.update()
b_obj = join_bake_clean([o for o in bpy.context.scene.objects if o.type == "MESH"], "barra_farm_clean")
center_scale_export(b_obj, barra_out, target_height=4.8, max_tris=18000)

# 5. FLIP pakistani_truck_classic.glb 180 deg back so cab mirrors face -Y forward!
tr_cls_out = os.path.join(OUT_HEAVY, "pakistani_truck_classic.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=tr_cls_out)
bpy.context.view_layer.update()
tc_obj = join_bake_clean([o for o in bpy.context.scene.objects if o.type == "MESH"], "pakistani_truck_classic")
tr_cls_dims = center_scale_export(tc_obj, tr_cls_out, target_length=7.0, rot_z_deg=180.0, max_tris=8000)

# 6. UPDATE manifest.json cleanly!
manifest_path = os.path.join(OUT_SF, "manifest.json")
with open(manifest_path, "r", encoding="utf-8") as f:
    mdata = json.load(f)

updates = {
    "classic_datsun_sedan.glb": datsun_dims,
    "custom_fastback_car.glb": mustang_dims,
    "pakistani_truck_classic.glb": tr_cls_dims,
    **city_dims_map,
}
existing_files = set()
for a in mdata["assets"]:
    fn = a["file"]
    existing_files.add(fn)
    if fn in updates:
        w, l, h, kb, tris = updates[fn]
        a["width"], a["length"], a["height"] = w, l, h
        a["halfW"], a["halfL"] = round(w * 0.5, 2), round(l * 0.5, 2)
        a["optKB"], a["optTris"] = kb, tris

for extra_fn in ("karachi_suv.glb", "karachi_van.glb"):
    if extra_fn in city_dims_map and extra_fn not in existing_files:
        w, l, h, kb, tris = city_dims_map[extra_fn]
        mdata["assets"].append({
            "sourceFile": "traffic_ai_vehicles_lowpoly.glb",
            "file": extra_fn,
            "url": f"/assets/models/sketchfab/traffic_car/{extra_fn}",
            "category": "TRAFFIC_CAR",
            "optKB": kb,
            "optTris": tris,
            "width": w,
            "length": l,
            "height": h,
            "halfW": round(w * 0.5, 2),
            "halfL": round(l * 0.5, 2),
        })

with open(manifest_path, "w", encoding="utf-8") as f:
    json.dump(mdata, f, indent=2)

# 7. RENDER FINAL VERIFICATION CONTACT SHEET!
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "TEXTURE"
scene.render.resolution_x = 1600
scene.render.resolution_y = 900
scene.render.filepath = os.path.join(SCRATCH, "audit_final_all.png")

verify = [
    ("cng_rickshaw", os.path.join(OUT_SF, "traffic_rickshaw", "cng_auto_rickshaw.glb")),
    ("hilux_2026", os.path.join(OUT_CAR, "toyota_hilux_2026.glb")),
    ("datsun_silver", datsun_out),
    ("mustang_silver", mustang_out),
    ("karachi_sedan", os.path.join(OUT_CAR, "city_traffic_sedan.glb")),
    ("karachi_suv", os.path.join(OUT_CAR, "karachi_suv.glb")),
    ("karachi_van", os.path.join(OUT_CAR, "karachi_van.glb")),
    ("suzuki_ravi", os.path.join(ROOT, "public", "assets", "models", "traffic", "suzuki_ravi_milk.glb")),
    ("pak_bus", os.path.join(OUT_HEAVY, "pakistani_bus_decorative.glb")),
    ("pak_truck_cls", tr_cls_out),
    ("pak_truck_orn", os.path.join(OUT_HEAVY, "pakistani_truck_ornate.glb")),
    ("barra_farm", barra_out),
]
cols, spacing = 4, 11.0
for idx, (label, fpath) in enumerate(verify):
    if not os.path.exists(fpath):
        continue
    r, c = divmod(idx, cols)
    cx, cy = (c - (cols - 1) * 0.5) * spacing, -(r - 1.0) * spacing
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=fpath)
    added = [o for o in bpy.context.scene.objects if o not in before]
    root = bpy.data.objects.new(f"F_{idx}", None)
    bpy.context.collection.objects.link(root)
    for o in added:
        if o.parent is None:
            o.parent = root
    root.location = (cx, cy, 0)
    bpy.ops.mesh.primitive_cone_add(radius1=0.35, depth=1.2, location=(cx, cy - spacing * 0.38, 0.35), rotation=(math.pi / 2, 0, 0))
    bpy.ops.object.text_add(location=(cx - spacing * 0.40, cy + spacing * 0.34, 0.2))
    txt = bpy.context.active_object
    txt.data.body = f"{idx+1}. {label}"
    txt.scale = (1.1, 1.1, 1.1)

bpy.ops.object.camera_add(location=(0, -40, 29), rotation=(math.radians(54), 0, 0))
cam = bpy.context.active_object
cam.data.type = "ORTHO"
cam.data.ortho_scale = cols * spacing * 1.15
scene.camera = cam
bpy.ops.render.render(write_still=True)
print("=== POLISH COMPLETE ===")
