r"""
Exports F:\3D WORK\arif_langriyal_truck\arif_langriyal_truck.blend directly to
E:\GAME MADE\doodh-mazda-race\public\assets\models\arif_langriyal_opt.glb
matching arif_langriyal_hero_render.png 1:1 (Midnight Black, Chrome, Ruby Crimson,
crisp bright silver ARIF LANGRIYAL lettering on front/sides/rear, gleaming silver milk cans,
gloss-black rims & un-decimated round tires, native -Z forward).
"""
import bpy
import os
import math
from mathutils import Vector

BLEND_PATH = r"F:\3D WORK\arif_langriyal_truck\arif_langriyal_truck.blend"
OUT_GLB = r"E:\GAME MADE\doodh-mazda-race\public\assets\models\arif_langriyal_opt.glb"

SKIP_COLL_KEYWORDS = ("camera", "environment", "ortho", "reference", "backdrop", "studio", "debris", "background", "tree")
SKIP_OBJ_KEYWORDS = (
    "asphalt", "road", "ground", "floor", "studio", "backdrop", "camera", "light", "sun",
    "ortho", "reference", "radioantenna", "env_", "reardust", "tree", "bg_", "pebble", "mustard"
)


def is_skipped_object(obj):
    if obj.type != "MESH" or not obj.data or len(obj.data.vertices) == 0:
        return True
    if obj.hide_viewport or obj.hide_render:
        return True
    nl = obj.name.lower()
    if any(k in nl for k in SKIP_OBJ_KEYWORDS):
        return True
    for c in obj.users_collection:
        cl = c.name.lower()
        if any(k in cl for k in SKIP_COLL_KEYWORDS):
            return True
    if max(obj.dimensions) > 8.0:
        return True
    return False


def wheel_bucket(name):
    nl = name.lower()
    if "wheel" not in nl and "tire" not in nl and "rim" not in nl and "brakedrum" not in nl and "brake_drum" not in nl and "valvestem" not in nl:
        return None
    if "wheelarch" in nl or "wheel_arch" in nl or "wheelhouse" in nl or "steering" in nl or "spare" in nl:
        return None
    is_front = "front" in nl or "_fl" in nl or "_fr" in nl
    is_rear = "rear" in nl or "_rl" in nl or "_rr" in nl
    is_left = "left" in nl or "_fl" in nl or "_rl" in nl
    is_right = "right" in nl or "_fr" in nl or "_rr" in nl
    if is_front and is_left:
        return "FL"
    if is_front and is_right:
        return "FR"
    if is_rear and is_left:
        return "RL"
    if is_rear and is_right:
        return "RR"
    return None


def get_bounds(objs):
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


def join_objects(objs, new_name):
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = new_name
    return res


def unlink_input(inp):
    if inp and inp.is_linked:
        nt = inp.node.id_data
        for l in list(inp.links):
            nt.links.remove(l)


def calibrate_arif_materials():
    """Calibrates Arif Langriyal's procedural Cycles shaders cleanly into crisp glTF 2.0 PBR!"""
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        mname = mat.name
        ml = mname.lower()
        for n in mat.node_tree.nodes:
            if n.type != "BSDF_PRINCIPLED":
                continue

            bc = n.inputs.get("Base Color")
            met = n.inputs.get("Metallic")
            rgh = n.inputs.get("Roughness")
            alp = n.inputs.get("Alpha")
            trm = n.inputs.get("Transmission Weight")
            emi = n.inputs.get("Emission Color")
            ems = n.inputs.get("Emission Strength")

            # 1. Tires & Rubber -> unlink Cycles noise, deep matte black rubber
            if "tire" in ml or ml in ("mat_rubber_trim", "up_rubber"):
                unlink_input(bc)
                unlink_input(rgh)
                unlink_input(met)
                bc.default_value = (0.028, 0.030, 0.034, 1.0)
                met.default_value = 0.0
                rgh.default_value = 0.88

            # 2. Milk Cans -> bright gleaming brushed stainless aluminum (unlink Cycles noise!)
            elif "milkcan" in ml:
                unlink_input(bc)
                unlink_input(rgh)
                unlink_input(met)
                bc.default_value = (0.85, 0.88, 0.92, 1.0)
                met.default_value = 0.82
                rgh.default_value = 0.24

            # 3. ARIF LANGRIYAL Lettering & Chrome Trim -> readable bright silver-chrome even in rear shadow!
            elif mname in ("MAT_Sign_Text_Gold", "MAT_Chrome_Mirror", "MAT_Chrome_Steel", "UP_Chrome"):
                unlink_input(bc)
                unlink_input(rgh)
                unlink_input(met)
                bc.default_value = (0.94, 0.96, 1.0, 1.0)
                met.default_value = 0.72
                rgh.default_value = 0.20

            # 4. Midnight Black Gloss Cab, Gloss Black Rims & Ornate Black-Steel Arches
            elif mname == "MAT_Cab_White":
                unlink_input(bc)
                unlink_input(rgh)
                unlink_input(met)
                bc.default_value = (0.045, 0.048, 0.056, 1.0)
                met.default_value = 0.45
                rgh.default_value = 0.18
            elif mname in ("MAT_Rim_Gold", "MAT_Ornate_Gold", "UP_GoldTrim"):
                unlink_input(bc)
                unlink_input(rgh)
                unlink_input(met)
                bc.default_value = (0.035, 0.038, 0.045, 1.0)
                met.default_value = 0.65
                rgh.default_value = 0.26
            elif mname == "MAT_Gold_Chrome":
                unlink_input(bc)
                unlink_input(rgh)
                unlink_input(met)
                bc.default_value = (0.72, 0.76, 0.82, 1.0)
                met.default_value = 0.82
                rgh.default_value = 0.24

            # 5. Steel / Chassis / Cargo Deck / Can Rack -> dark brushed steel instead of 0.8 fallback grey
            elif mname in ("MAT_Chassis_Steel", "MAT_Cast_Iron", "MAT_Spring_Steel", "MAT_Exhaust_Steel", "MAT_CanRack_Steel", "MAT_Cargo_Deck"):
                unlink_input(bc)
                unlink_input(rgh)
                unlink_input(met)
                bc.default_value = (0.14, 0.15, 0.17, 1.0)
                met.default_value = 0.68
                rgh.default_value = 0.44

            # 6. Smoked Transparent Cabin Glass
            elif "glass" in ml or "clear_lens" in ml:
                if "frit" not in ml and "emerald" not in ml:
                    unlink_input(bc)
                    unlink_input(rgh)
                    if trm:
                        trm.default_value = 0.0
                    bc.default_value = (0.18, 0.22, 0.26, 1.0)
                    rgh.default_value = 0.06
                    if alp:
                        alp.default_value = 0.28
                    if hasattr(mat, "blend_method"):
                        mat.blend_method = "BLEND"

            # 7. Crisp Emissive Lights (Headlight Xenon Halos, Demon Ruby Eyes, Red/Amber Taillights!)
            elif mname == "MAT_AL_Halo_Xenon":
                if emi and ems:
                    emi.default_value = (0.85, 0.95, 1.0, 1.0)
                    ems.default_value = 2.4
            elif mname in ("MAT_AL_Demon_Ruby", "MAT_Tail_Red", "UP_RedLED"):
                if emi and ems:
                    emi.default_value = (1.0, 0.06, 0.04, 1.0)
                    ems.default_value = 2.2
            elif mname in ("MAT_Tail_Amber", "MAT_Amber_Lens", "UP_AmberLED"):
                if emi and ems:
                    emi.default_value = (1.0, 0.45, 0.02, 1.0)
                    ems.default_value = 1.8


bpy.ops.wm.open_mainfile(filepath=BLEND_PATH)
bpy.context.view_layer.update()

keep_meshes = [o for o in bpy.context.scene.objects if not is_skipped_object(o)]
for o in keep_meshes:
    for mod in list(o.modifiers):
        if "flatten" in mod.name.lower():
            o.modifiers.remove(mod)

deps = bpy.context.evaluated_depsgraph_get()
wheel_groups = {"FL": [], "FR": [], "RL": [], "RR": []}
body_objs = []

for o in keep_meshes:
    wb = wheel_bucket(o.name)
    try:
        eval_o = o.evaluated_get(deps)
        me = bpy.data.meshes.new_from_object(eval_o)
        if len(me.vertices) == 0:
            bpy.data.meshes.remove(me)
            continue
        no = bpy.data.objects.new(o.name + "_B", me)
        no.matrix_world = o.matrix_world.copy()
        bpy.context.collection.objects.link(no)
        if wb:
            wheel_groups[wb].append(no)
        else:
            body_objs.append(no)
    except Exception:
        pass

keep_set = set(body_objs)
for wl in wheel_groups.values():
    keep_set.update(wl)
for o in list(bpy.context.scene.objects):
    if o not in keep_set:
        bpy.data.objects.remove(o, do_unlink=True)
bpy.context.view_layer.update()

body_mesh = join_objects(body_objs, "Truck_Body")
wheel_meshes = {}
for k, objs in wheel_groups.items():
    if objs:
        wheel_meshes[k] = join_objects(objs, f"Mesh_Wheel_{k}")

all_parts = [p for p in [body_mesh, *wheel_meshes.values()] if p]
for p in all_parts:
    p.rotation_mode = "XYZ"

need_flip_z = False
if "FL" in wheel_meshes and "RL" in wheel_meshes:
    fl_c = sum(get_bounds([wheel_meshes["FL"]]), Vector()) * 0.5
    rl_c = sum(get_bounds([wheel_meshes["RL"]]), Vector()) * 0.5
    if fl_c.y < rl_c.y:
        need_flip_z = True

root = bpy.data.objects.new("Arif_Master_Root", None)
bpy.context.collection.objects.link(root)
for p in all_parts:
    p.parent = root

if need_flip_z:
    root.rotation_euler.z = math.pi
    bpy.context.view_layer.update()

mn, mx = get_bounds(all_parts)
sz = mx - mn
scale = 5.45 / max(sz.y, 1e-4)
root.scale = (scale, scale, scale)
bpy.context.view_layer.update()

mn2, mx2 = get_bounds(all_parts)
root.location = (-(mn2.x + mx2.x) * 0.5, -(mn2.y + mx2.y) * 0.5, -mn2.z)
bpy.context.view_layer.update()

bpy.ops.object.select_all(action="DESELECT")
for p in all_parts:
    mw = p.matrix_world.copy()
    p.parent = None
    p.matrix_world = mw
bpy.data.objects.remove(root, do_unlink=True)

if body_mesh:
    bpy.ops.object.select_all(action="DESELECT")
    body_mesh.select_set(True)
    bpy.context.view_layer.objects.active = body_mesh
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    body_mesh.data.calc_loop_triangles()
    bt = len(body_mesh.data.loop_triangles)
    if bt > 180000:
        mod = body_mesh.modifiers.new("GentleOpt", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.32, 180000.0 / float(bt))
        bpy.ops.object.modifier_apply(modifier=mod.name)
        body_mesh.data.calc_loop_triangles()

for k, wm in wheel_meshes.items():
    bpy.ops.object.select_all(action="DESELECT")
    wm.select_set(True)
    bpy.context.view_layer.objects.active = wm
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    wmn, wmx = get_bounds([wm])
    hub = (wmn + wmx) * 0.5
    for v in wm.data.vertices:
        v.co -= hub
    wm.data.update()
    anc = bpy.data.objects.new(f"Anchor_Wheel_{k}", None)
    anc.location = hub
    bpy.context.collection.objects.link(anc)
    wm.location = (0, 0, 0)
    wm.parent = anc

fmn, fmx = get_bounds(all_parts)
def add_anchor(name, loc):
    a = bpy.data.objects.new(name, None)
    a.location = loc
    bpy.context.collection.objects.link(a)

add_anchor("Anchor_Headlight_L", (-0.72, fmx.y - 0.10, 0.84))
add_anchor("Anchor_Headlight_R", ( 0.72, fmx.y - 0.10, 0.84))
add_anchor("Anchor_Taillight_L", (-0.68, fmn.y + 0.06, 0.68))
add_anchor("Anchor_Taillight_R", ( 0.68, fmn.y + 0.06, 0.68))
add_anchor("Anchor_Exhaust_L",   (-0.46, fmn.y + 0.05, 0.36))
add_anchor("Anchor_RoofTurret",  ( 0.0,  fmx.y - 1.15, fmx.z - 0.10))
add_anchor("Anchor_Tailgate",    ( 0.0,  fmn.y + 0.15, 1.35))
add_anchor("Anchor_FrontMod",    ( 0.0,  fmx.y,        0.55))

calibrate_arif_materials()

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format="GLB",
    export_yup=True,
    export_animations=False,
    export_materials="EXPORT",
    export_image_format="JPEG",
    export_image_quality=85,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
)

total_tris = 0
for p in all_parts:
    p.data.calc_loop_triangles()
    total_tris += len(p.data.loop_triangles)
kb = os.path.getsize(OUT_GLB) / 1024.0
print(f"[ARIF MASTER EXPORT] {os.path.basename(OUT_GLB)} | {kb:.1f} KB | {total_tris} tris | dims={(fmx.x-fmn.x):.2f}x{(fmx.y-fmn.y):.2f}x{(fmx.z-fmn.z):.2f}m | zmin={fmn.z:.3f} | flipped={need_flip_z}")
