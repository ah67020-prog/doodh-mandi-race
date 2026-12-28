r"""
STEP 1: Recursively scans EVERY .glb/.gltf inside E:\GAME MADE\3d sketch fab
using Blender 5.3 CLI, extracts exact mesh count, triangle count, raw bounding box,
embedded textures & material roughness/metalness, and categorizes 100% of assets.
Also inspects gujjar_mazda_aaa_opt.glb rear-right low meshes to pinpoint the hanging flap.
"""
import bpy
import os
import json
from mathutils import Vector

SRC_ROOT = r"E:\GAME MADE\3d sketch fab"
REPORT_JSON = r"E:\GAME MADE\doodh-mazda-race\scripts\sketchfab_inventory.json"
TRUCK_GLB = r"E:\GAME MADE\doodh-mazda-race\public\assets\models\gujjar_mazda_aaa_opt.glb"


def classify_asset(filename, sx, sy, sz):
    fl = filename.lower()
    if any(k in fl for k in ("mazda", "milk_truck", "gujjar", "dairy_truck")):
        return "RIVAL_OR_HERO", 5.4
    if any(k in fl for k in ("bike", "moto", "scooter", "honda", "cd70", "cd_70", "motorcycle", "vespa")):
        return "TRAFFIC_BIKE", 2.05
    if any(k in fl for k in ("rickshaw", "rikshaw", "tuktuk", "tuk_tuk", "tuk-tuk", "auto", "qingqi", "chingchi")):
        return "TRAFFIC_RICKSHAW", 2.75
    if any(k in fl for k in ("bus", "w11", "w-11", "coach", "bedford", "truck", "tanker", "lorry", "hino", "cargo", "tractor", "trolley")):
        return "TRAFFIC_HEAVY", 8.2
    if any(k in fl for k in ("car", "sedan", "hatch", "mehran", "suzuki", "corolla", "civic", "alto", "van", "pickup", "bolan", "hiace", "jeep", "suv", "taxi", "cab", "wagon", "vehicle", "ravi")):
        return "TRAFFIC_CAR", 4.25
    if any(k in fl for k in ("tree", "palm", "neem", "bush", "shrub", "grass", "plant", "foliage", "rock", "stone", "cactus", "fern")):
        return "PROP_NATURE", 8.2 if ("palm" in fl or "tree" in fl) else 1.8
    if any(k in fl for k in ("house", "building", "shop", "stall", "dhaba", "shed", "barn", "farm", "wall", "gate", "mosque", "masjid", "market", "bazaar", "kiosk", "tower", "hut", "shack", "bridge", "petrol", "pump", "station", "store", "home")):
        return "PROP_BUILDING_SHOP", 6.8
    if any(k in fl for k in ("cow", "buffalo", "bhains", "goat", "bull", "camel", "donkey", "dog", "animal", "pole", "lamp", "light", "barrier", "crate", "drum", "barrel", "can", "charpai", "bench", "trash", "bin", "sign", "fence", "cone", "tire", "tyre", "hay", "straw", "sack", "bag", "cart", "human", "person", "man", "farmer")):
        return "PROP_ROAD_DETAIL", 2.2
    # Geometry-proportion fallback so ZERO usable files go unused
    max_xy = max(sx, sy, 1e-4)
    if sz > max_xy * 1.45:
        return "PROP_NATURE", 7.5
    if max_xy > sz * 1.8:
        return "TRAFFIC_CAR", 4.2
    return "PROP_ROAD_DETAIL", 2.2


def inspect_glb(filepath):
    bpy.ops.wm.read_homefile(use_empty=True)
    ext = os.path.splitext(filepath)[1].lower()
    try:
        bpy.ops.import_scene.gltf(filepath=filepath)
    except Exception as e:
        return {"error": str(e)}

    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data]
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    total_tris = 0

    for o in meshes:
        o.data.calc_loop_triangles()
        total_tris += len(o.data.loop_triangles)
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn.x, mn.y, mn.z = min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)
            mx.x, mx.y, mx.z = max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)

    if not meshes:
        mn = Vector((0, 0, 0))
        mx = Vector((0, 0, 0))

    sz = mx - mn
    imgs = len(bpy.data.images)
    rough_vals = []
    metal_vals = []
    for m in bpy.data.materials:
        if not m.node_tree:
            continue
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                if "Roughness" in n.inputs:
                    rough_vals.append(round(float(n.inputs["Roughness"].default_value), 2))
                if "Metallic" in n.inputs:
                    metal_vals.append(round(float(n.inputs["Metallic"].default_value), 2))

    return {
        "meshes": len(meshes),
        "tris": total_tris,
        "size": [round(sz.x, 3), round(sz.y, 3), round(sz.z, 3)],
        "min": [round(mn.x, 3), round(mn.y, 3), round(mn.z, 3)],
        "max": [round(mx.x, 3), round(mx.y, 3), round(mx.z, 3)],
        "textures": imgs,
        "roughRange": [min(rough_vals), max(rough_vals)] if rough_vals else [0.5, 0.5],
        "metalRange": [min(metal_vals), max(metal_vals)] if metal_vals else [0.0, 0.0],
    }


files = []
for root, _, fnames in os.walk(SRC_ROOT):
    for f in sorted(fnames):
        if f.lower().endswith((".glb", ".gltf")):
            files.append(os.path.join(root, f))

print(f"=== FOUND {len(files)} SKETCHFAB 3D FILES IN {SRC_ROOT} ===")
results = []
for fp in files:
    rel = os.path.relpath(fp, SRC_ROOT)
    mb = round(os.path.getsize(fp) / (1024 * 1024), 2)
    info = inspect_glb(fp)
    if "error" in info:
        print(f"[ERR] {rel}: {info['error']}")
        results.append({"file": os.path.basename(fp), "rel": rel, "path": fp, "mb": mb, "error": info["error"]})
        continue
    sx, sy, sz = info["size"]
    cat, target_m = classify_asset(os.path.basename(fp), sx, sy, sz)
    entry = {
        "file": os.path.basename(fp),
        "rel": rel,
        "path": fp,
        "mb": mb,
        "category": cat,
        "targetSizeM": target_m,
        **info,
    }
    results.append(entry)
    print(f"[OK] {rel} | {mb} MB | {info['tris']} tris | {info['meshes']} meshes | dims=({sx}x{sy}x{sz}) | tex={info['textures']} | -> {cat} ({target_m}m)")

os.makedirs(os.path.dirname(REPORT_JSON), exist_ok=True)
with open(REPORT_JSON, "w", encoding="utf-8") as f:
    json.dump(results, f, indent=2)

# Also inspect rear-right low meshes on gujjar_mazda_aaa_opt.glb to identify the hanging right flap!
print("\n=== INSPECTING GUJJAR TRUCK REAR LOW MESHES (z_three > 1.5, y_three < 1.0) ===")
bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath=TRUCK_GLB)
bpy.context.view_layer.update()
for o in bpy.context.scene.objects:
    if o.type != "MESH" or not o.data:
        continue
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mn.x, mn.y, mn.z = min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)
        mx.x, mx.y, mx.z = max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)
    # In Blender: Y is Three -Z (so rear is -Y), Z is Three +Y
    if mn.y < -1.5 and mn.z < 0.7:
        print(f"  REAR-LOW MESH: {o.name} | X=[{mn.x:.2f},{mx.x:.2f}] Y=[{mn.y:.2f},{mx.y:.2f}] Z=[{mn.z:.2f},{mx.z:.2f}] | mats={[m.name for m in o.data.materials if m]}")
