r"""
STEP 2: Automated Headless Blender Batch Normalizer & Optimizer for ALL Sketchfab assets
in E:\GAME MADE\3d sketch fab -> public/assets/models/sketchfab/<category>/*.glb + manifest.json.
Also removes the stray asymmetric hanging black flap under the right rear bumper of gujjar_mazda_aaa_opt.glb.
"""
import bpy
import bmesh
import os
import math
import json
from mathutils import Vector

SRC_ROOT = r"E:\GAME MADE\3d sketch fab"
OUT_ROOT = r"E:\GAME MADE\doodh-mazda-race\public\assets\models\sketchfab"
MANIFEST_PATH = os.path.join(OUT_ROOT, "manifest.json")
GUJJAR_GLB = r"E:\GAME MADE\doodh-mazda-race\public\assets\models\gujjar_mazda_aaa_opt.glb"

os.makedirs(OUT_ROOT, exist_ok=True)

# Explicit, curated normalization plan covering 100% of unique assets in E:\GAME MADE\3d sketch fab
# (mode: 'single' = whole model normalized, 'extract_clusters' = extract clean individual meshes from multi-asset packs)
ASSET_PLAN = [
    # ── TRAFFIC_RICKSHAW ──
    {"rel": "realistic_bangladesh_cng_auto_rickshaw_3d_model.glb", "out": "cng_auto_rickshaw.glb", "cat": "TRAFFIC_RICKSHAW", "axis": "len", "target": 2.75, "max_tris": 7500, "tex": 512, "mode": "single"},
    {"rel": "realistic_traditional_bangladeshi_rickshaw.glb", "out": "traditional_rickshaw.glb", "cat": "TRAFFIC_RICKSHAW", "axis": "len", "target": 2.65, "max_tris": 7500, "tex": 512, "mode": "single"},

    # ── TRAFFIC_HEAVY (Pakistani Buses & Cargo Trucks) ──
    {"rel": "decorative_pakistani_bus_with_passengers.glb", "out": "pakistani_bus_decorative.glb", "cat": "TRAFFIC_HEAVY", "axis": "len", "target": 8.4, "max_tris": 8500, "tex": 1024, "mode": "single"},
    {"rel": "pakistani_truck.glb", "out": "pakistani_truck_classic.glb", "cat": "TRAFFIC_HEAVY", "axis": "len", "target": 8.0, "max_tris": 8000, "tex": 512, "mode": "single"},
    {"rel": "pakistani_truck_models.glb", "out": "pakistani_truck_ornate.glb", "cat": "TRAFFIC_HEAVY", "axis": "len", "target": 8.2, "max_tris": 8500, "tex": 1024, "mode": "single"},
    {"rel": "gas_truck_algeria.glb", "out": "utility_gas_truck.glb", "cat": "TRAFFIC_HEAVY", "axis": "len", "target": 7.6, "max_tris": 8000, "tex": 512, "mode": "single"},

    # ── TRAFFIC_CAR (Pickups, Sedans & Classic Cars) ──
    {"rel": "toyota_hilux_2026.glb", "out": "toyota_hilux_2026.glb", "cat": "TRAFFIC_CAR", "axis": "len", "target": 5.1, "max_tris": 8500, "tex": 512, "mode": "single"},
    {"rel": "toyota_hilux.glb", "out": "toyota_hilux_classic.glb", "cat": "TRAFFIC_CAR", "axis": "len", "target": 5.0, "max_tris": 8500, "tex": 512, "mode": "single"},
    {"rel": "2022_shotgun_67_mustang_fastback_weaver_customs.glb", "out": "custom_fastback_car.glb", "cat": "TRAFFIC_CAR", "axis": "len", "target": 4.45, "max_tris": 8000, "tex": 512, "mode": "single"},
    {"rel": "free_1972_datsun_240k_gt.glb", "out": "classic_datsun_sedan.glb", "cat": "TRAFFIC_CAR", "axis": "len", "target": 4.35, "max_tris": 8000, "tex": 512, "mode": "single"},
    {"rel": "traffic_ai_vehicles_lowpoly.glb", "out": "city_traffic_sedan.glb", "cat": "TRAFFIC_CAR", "axis": "len", "target": 4.25, "max_tris": 7000, "tex": 512, "mode": "extract_first_spatial", "cluster_radius": 5.5},

    # ── PROP_BUILDING_SHOP (Zone 1 & Zone 3 Houses, Mud-Concrete & Urban Bazaar Buildings) ──
    {"rel": "desert_mud_concrete_house_lowpoly.glb", "out": "desert_mud_house.glb", "cat": "PROP_BUILDING_SHOP", "axis": "height", "target": 6.8, "max_tris": 6500, "tex": 1024, "mode": "single"},
    {"rel": "house_low-poly_v1.02.glb", "out": "concrete_townhouse.glb", "cat": "PROP_BUILDING_SHOP", "axis": "height", "target": 7.4, "max_tris": 6000, "tex": 1024, "mode": "single"},
    {"rel": "low_poly_vietnamese_urban_house_game_ready.glb", "out": "bazaar_building_a.glb", "cat": "PROP_BUILDING_SHOP", "axis": "height", "target": 8.6, "max_tris": 6000, "tex": 1024, "mode": "single"},
    {"rel": "low_poly_vietnamese_urban_house_game_ready (1).glb", "out": "bazaar_building_b.glb", "cat": "PROP_BUILDING_SHOP", "axis": "height", "target": 9.2, "max_tris": 6000, "tex": 1024, "mode": "single"},
    {"rel": "low_poly_vietnamese_urban_house_game_ready (2).glb", "out": "bazaar_building_c.glb", "cat": "PROP_BUILDING_SHOP", "axis": "height", "target": 9.5, "max_tris": 6000, "tex": 1024, "mode": "single"},

    # ── PROP_NATURE (Realistic Sketchfab Trees & Rocky Hills) ──
    {"rel": "african_olive.glb", "out": "african_olive_tree.glb", "cat": "PROP_NATURE", "axis": "height", "target": 8.6, "max_tris": 7000, "tex": 512, "mode": "single"},
    {"rel": "low_poly_big_old_tree_3d_model_free.glb", "out": "big_old_tree.glb", "cat": "PROP_NATURE", "axis": "height", "target": 8.4, "max_tris": 7000, "tex": 512, "mode": "single"},
    {"rel": "gravel_rally_tree_pack_27_trees_3_seasons.glb", "out": "rally_tree_hero.glb", "cat": "PROP_NATURE", "axis": "height", "target": 8.8, "max_tris": 6500, "tex": 512, "mode": "extract_first_spatial", "cluster_radius": 7.0},
    {"rel": "tahiti_dirt_track.glb", "out": "dirt_bank_boulder.glb", "cat": "PROP_NATURE", "axis": "len", "target": 7.5, "max_tris": 4500, "tex": 512, "mode": "extract_first_spatial", "cluster_radius": 18.0},

    # ── PROP_ROAD_DETAIL (Pakistani Spectator Character, Bazaar Cobble Pad & Street Apron) ──
    {"rel": r"pakistani_cartoon_character\scene.gltf", "out": "pakistani_spectator.glb", "cat": "PROP_ROAD_DETAIL", "axis": "height", "target": 1.82, "max_tris": 6000, "tex": 512, "mode": "single"},
    {"rel": "overgrown_puddled_cobblestone_-_pbr_seamless.glb", "out": "bazaar_cobble_pad.glb", "cat": "PROP_ROAD_DETAIL", "axis": "len", "target": 6.5, "max_tris": 1200, "tex": 512, "mode": "single"},
    {"rel": "road__avenue__street.glb", "out": "highway_apron_prop.glb", "cat": "PROP_ROAD_DETAIL", "axis": "len", "target": 14.0, "max_tris": 1200, "tex": 512, "mode": "single"},
]


def get_world_bounds(objs):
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


def get_obj_center_and_size(o):
    mn, mx = get_world_bounds([o])
    return (mn + mx) * 0.5, (mx - mn)


def keep_single_cluster(meshes, radius):
    """For multi-item packs (27 trees or 10 cars), keep one coherent hero cluster near the first substantial mesh."""
    candidates = []
    for o in meshes:
        if not o.data or len(o.data.vertices) < 12:
            continue
        ctr, sz = get_obj_center_and_size(o)
        vol = max(sz.x, 0.01) * max(sz.y, 0.01) * max(sz.z, 0.01)
        candidates.append((o, ctr, sz, vol))
    if not candidates:
        return meshes
    # Pick a solid medium-to-large anchor mesh near the pack center (not a huge ground plane)
    candidates.sort(key=lambda x: len(x[0].data.vertices), reverse=True)
    anchor_o, anchor_ctr, _, _ = candidates[min(1, len(candidates) - 1)]
    kept = []
    for o, ctr, _, _ in candidates:
        if (ctr - anchor_ctr).length <= radius:
            kept.append(o)
    return kept if kept else [anchor_o]


def calibrate_and_resize_materials(max_px):
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        ml = mat.name.lower()
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                if "Transmission Weight" in n.inputs:
                    n.inputs["Transmission Weight"].default_value = 0.0
                if "Roughness" in n.inputs and not n.inputs["Roughness"].is_linked:
                    r = n.inputs["Roughness"].default_value
                    if any(k in ml for k in ("tire", "tyre", "rubber", "mud", "brick", "wall", "bark", "wood", "leaf", "foliage", "concrete", "plaster")):
                        n.inputs["Roughness"].default_value = max(0.85, min(0.96, r))
                    elif any(k in ml for k in ("glass", "window", "windshield")):
                        n.inputs["Roughness"].default_value = 0.08
                    elif any(k in ml for k in ("chrome", "brass", "gold", "steel", "metal")):
                        n.inputs["Roughness"].default_value = max(0.20, min(0.36, r))
                if "Metallic" in n.inputs and not n.inputs["Metallic"].is_linked:
                    if any(k in ml for k in ("tire", "tyre", "rubber", "brick", "wall", "bark", "wood", "leaf", "foliage", "concrete", "plaster")):
                        n.inputs["Metallic"].default_value = 0.0

    for img in bpy.data.images:
        if img.size[0] > max_px or img.size[1] > max_px:
            try:
                img.scale(max_px, max_px)
            except Exception:
                pass


def process_asset(spec):
    src_path = os.path.join(SRC_ROOT, spec["rel"])
    if not os.path.exists(src_path):
        print(f"[MISSING] {src_path}")
        return None

    raw_mb = round(os.path.getsize(src_path) / (1024 * 1024), 2)
    bpy.ops.wm.read_homefile(use_empty=True)
    try:
        bpy.ops.import_scene.gltf(filepath=src_path)
    except Exception as e:
        print(f"[IMPORT ERR] {spec['rel']}: {e}")
        return None

    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.vertices) > 0]
    if not meshes:
        print(f"[EMPTY] {spec['rel']}")
        return None

    raw_tris = 0
    for o in meshes:
        o.data.calc_loop_triangles()
        raw_tris += len(o.data.loop_triangles)

    if spec["mode"] == "extract_first_spatial":
        kept = set(keep_single_cluster(meshes, spec.get("cluster_radius", 6.0)))
        for o in list(bpy.context.scene.objects):
            if o.type == "MESH" and o not in kept:
                bpy.data.objects.remove(o, do_unlink=True)
        bpy.context.view_layer.update()
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data and len(o.data.vertices) > 0]

    # Bake world transforms into clean single-user mesh copies & join into ONE single draw-call mesh!
    deps = bpy.context.evaluated_depsgraph_get()
    baked = []
    for o in meshes:
        try:
            eval_o = o.evaluated_get(deps)
            me = bpy.data.meshes.new_from_object(eval_o)
            if len(me.vertices) == 0:
                bpy.data.meshes.remove(me)
                continue
            no = bpy.data.objects.new(o.name + "_B", me)
            no.matrix_world = o.matrix_world.copy()
            bpy.context.collection.objects.link(no)
            baked.append(no)
        except Exception:
            pass

    for o in list(bpy.context.scene.objects):
        if o not in baked:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()

    if not baked:
        return None

    # Join all baked meshes into 1 object so Three.js draw calls stay ultra-low!
    bpy.ops.object.select_all(action="DESELECT")
    for o in baked:
        o.select_set(True)
    bpy.context.view_layer.objects.active = baked[0]
    if len(baked) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = os.path.splitext(spec["out"])[0]
    obj.rotation_mode = "XYZ"

    # Apply transforms so vertex coordinates are in clean world meters
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Check if vehicle's longest horizontal axis is X instead of Y -> rotate 90 deg Z so vehicle faces -Y (Three -Z)!
    mn, mx = get_world_bounds([obj])
    sz = mx - mn
    if spec["cat"].startswith("TRAFFIC_") and sz.x > sz.y * 1.15:
        obj.rotation_euler.z = math.pi * 0.5
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        mn, mx = get_world_bounds([obj])
        sz = mx - mn

    # Real-world metric scaling
    if spec["axis"] == "height":
        cur_dim = max(sz.z, 1e-4)
    else:
        cur_dim = max(sz.x, sz.y, 1e-4)
    scale = spec["target"] / cur_dim
    obj.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Center X/Y at 0,0 and snap exact lowest vertex cleanly to Z = 0
    mn, mx = get_world_bounds([obj])
    obj.location = (-(mn.x + mx.x) * 0.5, -(mn.y + mx.y) * 0.5, -mn.z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    # Decimate cleanly if above poly budget while preserving UVs
    obj.data.calc_loop_triangles()
    cur_tris = len(obj.data.loop_triangles)
    max_tris = spec["max_tris"]
    if cur_tris > max_tris:
        mod = obj.modifiers.new("Decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.004, min(0.95, max_tris / float(cur_tris)))
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.data.calc_loop_triangles()
    final_tris = len(obj.data.loop_triangles)

    calibrate_and_resize_materials(spec["tex"])

    cat_dir = os.path.join(OUT_ROOT, spec["cat"].lower())
    os.makedirs(cat_dir, exist_ok=True)
    out_path = os.path.join(cat_dir, spec["out"])

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_animations=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=80,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )

    mn_f, mx_f = get_world_bounds([obj])
    fsz = mx_f - mn_f
    out_kb = round(os.path.getsize(out_path) / 1024.0, 1)
    web_path = f"/assets/models/sketchfab/{spec['cat'].lower()}/{spec['out']}"
    print(f"[NORM] {spec['out']} | {raw_mb}MB/{raw_tris}t -> {out_kb}KB/{final_tris}t | {fsz.x:.2f}x{fsz.y:.2f}x{fsz.z:.2f}m | zmin={mn_f.z:.3f}")

    return {
        "sourceFile": spec["rel"],
        "file": spec["out"],
        "url": web_path,
        "category": spec["cat"],
        "rawMB": raw_mb,
        "rawTris": raw_tris,
        "optKB": out_kb,
        "optTris": final_tris,
        "width": round(fsz.x, 2),
        "length": round(fsz.y, 2),
        "height": round(fsz.z, 2),
        "halfW": round(fsz.x * 0.5, 2),
        "halfL": round(fsz.y * 0.5, 2),
    }


def fix_gujjar_right_rear_flap():
    """Removes the stray asymmetric low-hanging rectangular flap under the right-rear bumper of gujjar_mazda_aaa_opt.glb."""
    if not os.path.exists(GUJJAR_GLB):
        return
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GUJJAR_GLB)
    bpy.context.view_layer.update()

    body = bpy.data.objects.get("Truck_Body")
    if not body or body.type != "MESH":
        print("[FLAP] Truck_Body not found")
        return

    mw = body.matrix_world
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.faces.ensure_lookup_table()

    # Check faces sticking low at rear-right (Blender: rear is -Y, right is +X, bottom is low Z)
    # In the user screenshot, the black square flap sits below the right taillight (X > 0.45, Y < -2.25, Z < 0.55)
    # while the left side (X < -0.45) has NO matching flap!
    right_low_faces = []
    left_low_faces = []
    for f in bm.faces:
        c = mw @ f.calc_center_median()
        if c.y < -2.22 and c.z < 0.56:
            if c.x > 0.48:
                right_low_faces.append(f)
            elif c.x < -0.48:
                left_low_faces.append(f)

    print(f"[FLAP] Rear-low faces found: left={len(left_low_faces)}, right={len(right_low_faces)}")
    # Remove only the asymmetric excess hanging flap if one side has it and the other doesn't
    removed = 0
    if len(right_low_faces) > 0 and len(left_low_faces) == 0:
        bmesh.ops.delete(bm, geom=right_low_faces, context="FACES")
        removed = len(right_low_faces)
    elif len(left_low_faces) > 0 and len(right_low_faces) == 0:
        bmesh.ops.delete(bm, geom=left_low_faces, context="FACES")
        removed = len(left_low_faces)

    if removed > 0:
        bm.to_mesh(body.data)
        body.data.update()
        bm.free()
        bpy.ops.export_scene.gltf(
            filepath=GUJJAR_GLB,
            export_format="GLB",
            export_yup=True,
            export_animations=False,
            export_materials="EXPORT",
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=6,
        )
        print(f"[FLAP] Removed {removed} asymmetric rear-flap faces & re-saved gujjar_mazda_aaa_opt.glb cleanly!")
    else:
        bm.free()
        # Also inspect all objects with Z < 0.6 at rear just in case it's a separate mesh
        for o in bpy.context.scene.objects:
            if o.type == "MESH" and o.name != "Truck_Body":
                mn, mx = get_world_bounds([o])
                if mn.y < -2.0 and mn.z < 0.6:
                    print(f"[FLAP-OTHER] {o.name}: X=[{mn.x:.2f},{mx.x:.2f}] Y=[{mn.y:.2f},{mx.y:.2f}] Z=[{mn.z:.2f},{mx.z:.2f}]")


manifest = []
for spec in ASSET_PLAN:
    item = process_asset(spec)
    if item:
        manifest.append(item)

with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
    json.dump({"assets": manifest}, f, indent=2)

print(f"\n=== NORMALIZED {len(manifest)} / {len(ASSET_PLAN)} SKETCHFAB ASSETS -> {MANIFEST_PATH} ===")
fix_gujjar_right_rear_flap()
