"""
Reusable Blender CLI batch-prep script for Pinokio (Hunyuan3D-2) or CC0 GLB assets.

Usage:
  blender --background --python blender_scripts/prep_asset.py -- \
    --input raw_assets/incoming/rickshaw.glb \
    --output public/assets/models/traffic/rickshaw_karachi.glb \
    --length 2.8 \
    --tris 4500
"""
import bpy
import os
import sys
import math
import argparse
from mathutils import Vector


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser(description="Normalize, decimate, and Draco-compress a GLB for Doodh Mazda Race")
    p.add_argument("--input", required=True, help="Path to input .glb/.gltf")
    p.add_argument("--output", required=True, help="Path to output Draco .glb")
    p.add_argument("--length", type=float, default=3.0, help="Target longest horizontal length in meters")
    p.add_argument("--tris", type=int, default=4500, help="Target triangle count")
    p.add_argument("--tex-size", type=int, default=512, help="Max texture size in pixels (default 512)")
    p.add_argument("--flip-180", action="store_true", help="Rotate 180 degrees around Z if nose points backwards")
    return p.parse_args(argv)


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


def main():
    args = parse_args()
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)

    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.input)
    bpy.context.view_layer.update()

    for o in list(bpy.context.scene.objects):
        if o.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(o, do_unlink=True)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes in {args.input}")

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        mw = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = mw
        if m.data.users > 1:
            m.data = m.data.copy()
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()

    obj = bpy.context.view_layer.objects.active
    obj.rotation_mode = "XYZ"
    for o in list(bpy.context.scene.objects):
        if o != obj:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Align longest horizontal axis to Y (Blender +Y -> glTF -Z forward)
    mn, mx = get_bounds([obj])
    sz = mx - mn
    if sz.x > sz.y:
        obj.rotation_euler = (0.0, 0.0, math.radians(90.0))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        mn, mx = get_bounds([obj])
        sz = mx - mn

    if args.flip_180:
        obj.rotation_euler = (0.0, 0.0, math.radians(180.0))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Scale uniformly to target length & snap bottom to Z = 0
    mn, mx = get_bounds([obj])
    sz = mx - mn
    scale = args.length / max(sz.y, 1e-4)
    obj.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    mn, mx = get_bounds([obj])
    obj.location = (-(mn.x + mx.x) * 0.5, -(mn.y + mx.y) * 0.5, -mn.z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    # Decimate to target triangle count
    obj.data.calc_loop_triangles()
    cur_tris = len(obj.data.loop_triangles)
    if cur_tris > args.tris:
        mod = obj.modifiers.new("Decimate_Prep", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.05, min(0.95, args.tris / float(cur_tris)))
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.calc_loop_triangles()
    final_tris = len(obj.data.loop_triangles)

    # Sanitize PBR & resize textures to max 512px
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                if "Transmission Weight" in node.inputs:
                    node.inputs["Transmission Weight"].default_value = 0.0
                if "Roughness" in node.inputs and not node.inputs["Roughness"].is_linked:
                    node.inputs["Roughness"].default_value = max(0.25, min(0.90, node.inputs["Roughness"].default_value))

    for img in bpy.data.images:
        if img.size[0] > args.tex_size or img.size[1] > args.tex_size:
            img.scale(args.tex_size, args.tex_size)
        img.pack()

    bpy.ops.export_scene.gltf(
        filepath=args.output,
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=82,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    kb = os.path.getsize(args.output) / 1024.0
    print(f"[PREP DONE] {args.output}: {kb:.1f} KB, {final_tris} tris (was {cur_tris})")


if __name__ == "__main__":
    main()
