r"""
Extracts 3 optimized, Draco-compressed, grounded GLBs directly from F:\Blender\barra_farm.blend:
  1. public/assets/models/props/barra_farm.glb   (Full authentic Pakistani Barra farm compound)
  2. public/assets/models/props/real_buffalo.glb (Standalone textured water buffalo, 2.45m)
  3. public/assets/models/props/real_cow.glb     (Standalone textured dairy cow, 2.25m)
"""
import bpy
import os
from mathutils import Vector

SRC_BLEND = r"F:\Blender\barra_farm.blend"
OUT_DIR = r"E:\GAME MADE\doodh-mazda-race\public\assets\models\props"
os.makedirs(OUT_DIR, exist_ok=True)


def get_bounds(objs):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn.x, mn.y, mn.z = min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)
            mx.x, mx.y, mx.z = max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)
    return mn, mx


def sanitize_and_resize_textures(max_px=512):
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        ml = mat.name.lower()
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                if "Transmission Weight" in node.inputs:
                    node.inputs["Transmission Weight"].default_value = 0.0
                if "Roughness" in node.inputs and not node.inputs["Roughness"].is_linked:
                    r = node.inputs["Roughness"].default_value
                    if any(k in ml for k in ("wall", "mud", "brick", "yard", "floor", "toori", "fodder", "bag", "khurli")):
                        node.inputs["Roughness"].default_value = max(0.90, min(0.97, r))
                    else:
                        node.inputs["Roughness"].default_value = max(0.55, min(0.95, r))
                if "Metallic" in node.inputs and not node.inputs["Metallic"].is_linked:
                    node.inputs["Metallic"].default_value = min(0.25, node.inputs["Metallic"].default_value)

    for img in bpy.data.images:
        if img.size[0] > max_px or img.size[1] > max_px:
            try:
                img.scale(max_px, max_px)
            except Exception:
                pass


def collect_descendants(root_obj):
    out = []
    stack = [root_obj]
    while stack:
        cur = stack.pop()
        out.append(cur)
        stack.extend(cur.children)
    return out


def export_subset(keep_prefixes, out_name, target_xy_m, tex_px=512, max_tris=3200):
    bpy.ops.wm.open_mainfile(filepath=SRC_BLEND)
    bpy.context.view_layer.update()

    # Remove cameras/lights
    for o in list(bpy.context.scene.objects):
        if o.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(o, do_unlink=True)

    if keep_prefixes is not None:
        keep_set = set()
        for o in bpy.context.scene.objects:
            if any(o.name.lower().startswith(p.lower()) for p in keep_prefixes):
                for d in collect_descendants(o):
                    keep_set.add(d)
        for o in list(bpy.context.scene.objects):
            if o not in keep_set:
                bpy.data.objects.remove(o, do_unlink=True)
        bpy.context.view_layer.update()

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and not o.hide_viewport]
    if not meshes:
        print(f"SKIP {out_name}: no visible meshes found")
        return

    # Bake posed mesh geometry into static world-space meshes
    deps = bpy.context.evaluated_depsgraph_get()
    baked_objs = []
    for o in meshes:
        eval_o = o.evaluated_get(deps)
        new_mesh = bpy.data.meshes.new_from_object(eval_o)
        if len(new_mesh.vertices) == 0:
            bpy.data.meshes.remove(new_mesh)
            continue
        new_obj = bpy.data.objects.new(o.name + "_Baked", new_mesh)
        new_obj.matrix_world = o.matrix_world.copy()
        bpy.context.collection.objects.link(new_obj)
        baked_objs.append(new_obj)

    for o in list(bpy.context.scene.objects):
        if o not in baked_objs:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()

    mn, mx = get_bounds(baked_objs)
    sz = mx - mn
    cur_xy = max(sz.x, sz.y, 1e-4)
    scale = target_xy_m / cur_xy

    root = bpy.data.objects.new("Root_" + out_name, None)
    bpy.context.collection.objects.link(root)
    for o in baked_objs:
        o.parent = root
    root.scale = (scale, scale, scale)
    bpy.context.view_layer.update()

    mn2, mx2 = get_bounds(baked_objs)
    root.location = (-(mn2.x + mx2.x) * 0.5, -(mn2.y + mx2.y) * 0.5, -mn2.z)
    bpy.context.view_layer.update()

    total_tris = 0
    for o in baked_objs:
        o.data.calc_loop_triangles()
        t = len(o.data.loop_triangles)
        if t > max_tris:
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            mod = o.modifiers.new("Dec", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = max(0.004, min(0.95, max_tris / float(t)))
            bpy.ops.object.modifier_apply(modifier=mod.name)
            o.data.calc_loop_triangles()
        total_tris += len(o.data.loop_triangles)

    sanitize_and_resize_textures(tex_px)

    out_path = os.path.join(OUT_DIR, out_name)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_animations=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=78,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    mn_f, mx_f = get_bounds(baked_objs)
    fsz = mx_f - mn_f
    kb = os.path.getsize(out_path) / 1024.0
    print(f"[EXPORTED] {out_name}: {fsz.x:.2f}x{fsz.y:.2f}x{fsz.z:.2f}m, zmin={mn_f.z:.3f}, {total_tris} tris, {kb:.1f} KB")


export_subset(None, "barra_farm.glb", target_xy_m=18.5, tex_px=512, max_tris=1800)
if not os.path.exists(os.path.join(OUT_DIR, "real_buffalo.glb")):
    export_subset(["Buffalo_1"], "real_buffalo.glb", target_xy_m=2.45, tex_px=512, max_tris=4000)
if not os.path.exists(os.path.join(OUT_DIR, "real_cow.glb")):
    export_subset(["Cow_1"], "real_cow.glb", target_xy_m=2.25, tex_px=512, max_tris=4000)
