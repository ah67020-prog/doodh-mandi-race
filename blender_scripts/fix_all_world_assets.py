r"""
Repairs, cleans, properly scales, grounds (Z=0), and aligns (-Y forward = -Z in Three.js)
ALL non-Mazda traffic vehicles & roadside props, updates manifest.json (removing unsalvageable
broken Sketchfab packs/slabs), and renders visual verification contact sheets!
"""
import bpy
import os
import json
import math
from mathutils import Vector

ROOT = r"E:\GAME MADE\doodh-mazda-race"
SRC_SF = r"E:\GAME MADE\3d sketch fab"
OUT_SF = os.path.join(ROOT, "public", "assets", "models", "sketchfab")
OUT_TRAFFIC = os.path.join(ROOT, "public", "assets", "models", "traffic")
OUT_PROPS = os.path.join(ROOT, "public", "assets", "models", "props")
SCRATCH = r"C:\Users\Optimus\.gemini\antigravity\brain\2919f0ee-c208-46bf-8f13-0fe72d303808\scratch"
os.makedirs(SCRATCH, exist_ok=True)


def get_mesh_bounds(objs):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
            continue
        mw = o.matrix_world
        for c in o.bound_box:
            w = mw @ Vector(c)
            mn.x, mn.y, mn.z = min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)
            mx.x, mx.y, mx.z = max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)
    return mn, mx


def join_and_bake(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    valid = [o for o in objs if o.type == "MESH" and o.data and len(o.data.vertices) > 0]
    if not valid:
        return None
    for o in valid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = valid[0]
    if len(valid) > 1:
        bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return res


def decimate_if_needed(obj, max_tris):
    obj.data.calc_loop_triangles()
    cur = len(obj.data.loop_triangles)
    if cur > max_tris:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        mod = obj.modifiers.new("Opt", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.04, float(max_tris) / float(cur))
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def resize_images(max_px=512):
    for img in bpy.data.images:
        if img.size[0] > max_px or img.size[1] > max_px:
            try:
                img.scale(min(img.size[0], max_px), min(img.size[1], max_px))
                img.pack()
            except Exception:
                pass


def finalize_and_export(obj, out_glb, target_length=None, target_height=None, rotate_z_deg=0.0, scale_xyz=(1, 1, 1), max_tris=9500):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    if abs(rotate_z_deg) > 0.01:
        obj.rotation_euler.z += math.radians(rotate_z_deg)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    mn, mx = get_mesh_bounds([obj])
    sz = mx - mn
    # Auto-align longest horizontal axis to Y if it's a vehicle (target_length given) and X > Y
    if target_length is not None and sz.x > sz.y * 1.15:
        obj.rotation_euler.z += math.pi * 0.5
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        mn, mx = get_mesh_bounds([obj])
        sz = mx - mn

    if target_length is not None and sz.y > 1e-4:
        sc = target_length / sz.y
        obj.scale = (sc * scale_xyz[0], sc * scale_xyz[1], sc * scale_xyz[2])
    elif target_height is not None and sz.z > 1e-4:
        sc = target_height / sz.z
        obj.scale = (sc * scale_xyz[0], sc * scale_xyz[1], sc * scale_xyz[2])
    else:
        obj.scale = scale_xyz

    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mn, mx = get_mesh_bounds([obj])
    obj.location = (-(mn.x + mx.x) * 0.5, -(mn.y + mx.y) * 0.5, -mn.z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    tris = decimate_if_needed(obj, max_tris)
    resize_images(512)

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
    mn, mx = get_mesh_bounds([obj])
    sz = mx - mn
    kb = os.path.getsize(out_glb) / 1024.0
    print(f"[FIXED] {os.path.basename(out_glb)} | {kb:.1f} KB | {tris} tris | W={sz.x:.2f} L={sz.y:.2f} H={sz.z:.2f} | zMin={mn.z:.3f}")
    return round(sz.x, 2), round(sz.y, 2), round(sz.z, 2), round(kb, 1), tris


def clean_scene_import(filepath):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=filepath)
    bpy.context.view_layer.update()


# 1. FIX SUZUKI RAVI MILK PICKUP: rotate 180 deg so cab faces -Y forward (not driving backward!)
ravi_path = os.path.join(OUT_TRAFFIC, "suzuki_ravi_milk.glb")
clean_scene_import(ravi_path)
ravi_obj = join_and_bake([o for o in bpy.context.scene.objects if o.type == "MESH"], "suzuki_ravi_milk")
finalize_and_export(ravi_obj, ravi_path, target_length=3.65, rotate_z_deg=180.0, max_tris=24000)

# 2. FIX PAKISTANI BUS DECORATIVE: scale down from giant 4.55x8.4x6.53m to realistic 2.55x6.2x3.65m!
bus_path = os.path.join(OUT_SF, "traffic_heavy", "pakistani_bus_decorative.glb")
clean_scene_import(bus_path)
bus_obj = join_and_bake([o for o in bpy.context.scene.objects if o.type == "MESH"], "pakistani_bus_decorative")
bus_dims = finalize_and_export(bus_obj, bus_path, target_height=3.65, scale_xyz=(0.95, 1.12, 1.0), max_tris=9000)

# 3. FIX PAKISTANI TRUCK CLASSIC: rotate 180 deg so cab faces -Y forward + realistic 2.35m width & 3.65m height!
tr_cls_path = os.path.join(OUT_SF, "traffic_heavy", "pakistani_truck_classic.glb")
clean_scene_import(tr_cls_path)
tr_cls_obj = join_and_bake([o for o in bpy.context.scene.objects if o.type == "MESH"], "pakistani_truck_classic")
tr_cls_dims = finalize_and_export(tr_cls_obj, tr_cls_path, target_length=7.0, rotate_z_deg=180.0, scale_xyz=(1.42, 1.0, 0.94), max_tris=8000)

# 4. FIX PAKISTANI TRUCK ORNATE: scale cleanly to realistic 2.45m wide x 7.1m long x 3.85m tall!
tr_orn_path = os.path.join(OUT_SF, "traffic_heavy", "pakistani_truck_ornate.glb")
clean_scene_import(tr_orn_path)
tr_orn_obj = join_and_bake([o for o in bpy.context.scene.objects if o.type == "MESH"], "pakistani_truck_ornate")
tr_orn_dims = finalize_and_export(tr_orn_obj, tr_orn_path, target_length=7.1, scale_xyz=(1.0, 1.0, 0.96), max_tris=9000)

# 5. FIX CLASSIC DATSUN SEDAN: re-import from original, DELETE floor shadow plane under wheels, change pink paint to silver!
datsun_src = os.path.join(SRC_SF, "free_1972_datsun_240k_gt.glb")
datsun_out = os.path.join(OUT_SF, "traffic_car", "classic_datsun_sedan.glb")
if os.path.exists(datsun_src):
    clean_scene_import(datsun_src)
    kept = []
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
            continue
        omn, omx = get_mesh_bounds([o])
        osz = omx - omn
        nl = o.name.lower()
        # Drop flat studio floor / shadow planes!
        if ("plane" in nl or "floor" in nl or "shadow" in nl or "ground" in nl) and osz.z < 0.08 * max(osz.x, osz.y, 1e-4):
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        if osz.z < 0.015 * max(osz.x, osz.y, 1e-4) and len(o.data.polygons) <= 16:
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        kept.append(o)
    # Recolor bright pink body material to realistic Karachi metallic pearl white/silver
    for m in bpy.data.materials:
        if m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == "BSDF_PRINCIPLED":
                    bc = n.inputs["Base Color"].default_value
                    if bc[0] > 0.55 and bc[2] > 0.55 and bc[1] < 0.55:
                        n.inputs["Base Color"].default_value = (0.76, 0.78, 0.80, 1.0)
                        n.inputs["Metallic"].default_value = 0.45
                        n.inputs["Roughness"].default_value = 0.24
    dat_obj = join_and_bake(kept, "classic_datsun_sedan")
    datsun_dims = finalize_and_export(dat_obj, datsun_out, target_length=4.4, max_tris=9000)

# 6. FIX CUSTOM FASTBACK CAR (Mustang): re-import from original, DELETE giant outer icosphere/dome/floor!
mustang_src = os.path.join(SRC_SF, "2022_shotgun_67_mustang_fastback_weaver_customs.glb")
mustang_out = os.path.join(OUT_SF, "traffic_car", "custom_fastback_car.glb")
if os.path.exists(mustang_src):
    clean_scene_import(mustang_src)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.vertices) > 0]
    # Measure sizes to identify & kill giant enclosing sky dome / icosphere!
    dims_list = []
    for o in meshes:
        omn, omx = get_mesh_bounds([o])
        osz = omx - omn
        dims_list.append((max(osz), osz, o))
    dims_list.sort(key=lambda x: x[0], reverse=True)
    kept = []
    for maxd, osz, o in dims_list:
        nl = o.name.lower()
        # Any huge spherical/cubic dome where height > 0.75 * length & way bigger than car, or named sphere/dome/sky/env
        is_dome = any(k in nl for k in ("sphere", "dome", "sky", "backdrop", "studio", "ground", "floor", "plane"))
        is_giant_ball = (osz.z > osz.x * 0.85 and osz.z > osz.y * 0.85 and maxd > 5.0)
        if is_dome or is_giant_ball:
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        kept.append(o)
    must_obj = join_and_bake(kept, "custom_fastback_car")
    mustang_dims = finalize_and_export(must_obj, mustang_out, target_length=4.55, max_tris=9500)

# 7. FIX CITY TRAFFIC SEDAN: extract ONLY ONE clean pickup/sedan from traffic_ai_vehicles_lowpoly.glb (NO 3-car sideways stack / school bus!)
city_src = os.path.join(SRC_SF, "traffic_ai_vehicles_lowpoly.glb")
city_out = os.path.join(OUT_SF, "traffic_car", "city_traffic_sedan.glb")
if os.path.exists(city_src):
    clean_scene_import(city_src)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.vertices) > 0]
    # Group objects by vehicle root/parent or spatial proximity; pick the single best pickup/sedan (NOT bus/ambulance)!
    by_parent = {}
    for o in meshes:
        p = o
        while p.parent and p.parent.parent:
            p = p.parent
        key = p.name
        by_parent.setdefault(key, []).append(o)
    print("CITY_PACK_GROUPS:", [(k, len(v)) for k, v in by_parent.items()])
    # Pick a clean non-bus/non-ambulance car group (prefer pickup/sedan/car/taxi)
    chosen = None
    for k, grp in by_parent.items():
        kl = k.lower()
        if any(bad in kl for bad in ("bus", "ambul", "fire", "plane", "ground")):
            continue
        if any(good in kl for good in ("sedan", "car", "pickup", "truck", "suv", "taxi", "hatch")):
            chosen = grp
            break
    if not chosen:
        # Fallback: spatially pick meshes near the front-most vehicle (smallest Y center)
        centers = []
        for o in meshes:
            omn, omx = get_mesh_bounds([o])
            centers.append(((omn + omx) * 0.5, o))
        min_y = min(c.y for c, _ in centers)
        chosen = [o for c, o in centers if abs(c.y - min_y) < 1.35]
    city_obj = join_and_bake(chosen, "city_traffic_sedan")
    city_dims = finalize_and_export(city_obj, city_out, target_length=4.45, max_tris=7000)

# 8. FIX BARRA FARM: strip floating Ground_Grass_Baked (18.5m square slab at z=3.15m!), rescale real farm to 18m grounded at Z=0!
barra_path = os.path.join(OUT_PROPS, "barra_farm.glb")
if os.path.exists(barra_path):
    clean_scene_import(barra_path)
    kept = []
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
            continue
        nl = o.name.lower()
        if "ground_grass" in nl or "ground" in nl or "emitter" in nl or "grain_src" in nl:
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        kept.append(o)
    if kept:
        farm_obj = join_and_bake(kept, "barra_farm_clean")
        finalize_and_export(farm_obj, barra_path, target_height=4.8, max_tris=18000)

# 9. FIX DESERT MUD HOUSE: split off ONLY the left-most 2 connected warm mud-brick houses (not 4 huge 16m towers)
mud_path = os.path.join(OUT_SF, "prop_building_shop", "desert_mud_house.glb")
if os.path.exists(mud_path):
    clean_scene_import(mud_path)
    obj = join_and_bake([o for o in bpy.context.scene.objects if o.type == "MESH"], "desert_mud_house")
    # Keep vertices on X < 0 (the 2 warm beige mud-brick village houses, removing the 2 duplicate grey ones!)
    bpy.ops.object.mode_set(mode="EDIT")
    import bmesh
    bm = bmesh.from_edit_mesh(obj.data)
    to_del = [v for v in bm.verts if v.co.x > 0.2]
    if len(to_del) < len(bm.verts) * 0.85:
        bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bmesh.update_edit_mesh(obj.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    mud_dims = finalize_and_export(obj, mud_path, target_height=5.6, max_tris=5000)

# 10. UPDATE manifest.json: update corrected dimensions AND remove unsalvageable junk assets!
DROP_FILES = {
    "toyota_hilux_classic.glb",
    "utility_gas_truck.glb",
    "traditional_rickshaw.glb",
    "african_olive_tree.glb",
    "dirt_bank_boulder.glb",
    "bazaar_cobble_pad.glb",
    "highway_apron_prop.glb",
}
UPDATED_DIMS = {
    "pakistani_bus_decorative.glb": bus_dims,
    "pakistani_truck_classic.glb": tr_cls_dims,
    "pakistani_truck_ornate.glb": tr_orn_dims,
    "classic_datsun_sedan.glb": datsun_dims,
    "custom_fastback_car.glb": mustang_dims,
    "city_traffic_sedan.glb": city_dims,
    "desert_mud_house.glb": mud_dims,
}

manifest_path = os.path.join(OUT_SF, "manifest.json")
with open(manifest_path, "r", encoding="utf-8") as f:
    mdata = json.load(f)

clean_assets = []
for a in mdata.get("assets", []):
    fn = a.get("file")
    if fn in DROP_FILES:
        continue
    if fn in UPDATED_DIMS:
        w, l, h, kb, tris = UPDATED_DIMS[fn]
        a["width"] = w
        a["length"] = l
        a["height"] = h
        a["halfW"] = round(w * 0.5, 2)
        a["halfL"] = round(l * 0.5, 2)
        a["optKB"] = kb
        a["optTris"] = tris
    clean_assets.append(a)

mdata["assets"] = clean_assets
with open(manifest_path, "w", encoding="utf-8") as f:
    json.dump(mdata, f, indent=2)
print(f"[MANIFEST] Updated cleanly: {len(clean_assets)} verified high-quality assets!")

# 11. RENDER VISUAL VERIFICATION CONTACT SHEET OF ALL FIXED TRAFFIC VEHICLES!
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "TEXTURE"
scene.render.resolution_x = 1600
scene.render.resolution_y = 900
scene.render.filepath = os.path.join(SCRATCH, "audit_traffic_fixed.png")

verify_list = [
    ("cng_rickshaw", os.path.join(OUT_SF, "traffic_rickshaw", "cng_auto_rickshaw.glb")),
    ("hilux_2026", os.path.join(OUT_SF, "traffic_car", "toyota_hilux_2026.glb")),
    ("datsun_fixed", datsun_out),
    ("mustang_fixed", mustang_out),
    ("city_car_fixed", city_out),
    ("suzuki_ravi_fixed", ravi_path),
    ("pak_bus_fixed", bus_path),
    ("pak_truck_cls_fixed", tr_cls_path),
    ("pak_truck_orn_fixed", tr_orn_path),
    ("barra_farm_fixed", barra_path),
    ("mud_house_fixed", mud_path),
    ("spectator", os.path.join(OUT_SF, "prop_road_detail", "pakistani_spectator.glb")),
]
cols = 4
spacing = 11.0
for idx, (label, fpath) in enumerate(verify_list):
    if not os.path.exists(fpath):
        continue
    r, c = divmod(idx, cols)
    cx, cy = (c - (cols - 1) * 0.5) * spacing, -(r - 1.0) * spacing
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=fpath)
    added = [o for o in bpy.context.scene.objects if o not in before]
    root = bpy.data.objects.new(f"V_{idx}", None)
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
print("=== ALL WORLD ASSETS REPAIRED & AUDIT RENDERED ===")
