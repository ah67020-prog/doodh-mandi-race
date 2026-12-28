import bpy
import os
import math

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(ROOT_DIR, "public", "assets", "models", "mods")
os.makedirs(OUT_DIR, exist_ok=True)


def make_mat(name, color, metallic=0.2, roughness=0.4, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(name, loc, scale, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    return obj


def add_cyl(name, loc, radius, depth, mat, rot=(0, 0, 0), verts=14):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def export_mod(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    kb = os.path.getsize(path) / 1024.0
    tris = sum(len(o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    print(f"[MOD EXPORTED] {filename}: {kb:.1f} KB, ~{tris} faces")


# Note: Truck nose faces +Y in Blender, which exports to -Z forward in glTF/Three.js.
# All mods have origin (0,0,0) at Anchor_FrontMod and protrude forward along +Y.

# ------------------------------------------------------------------
# 1. front_bullbar_chrome.glb — Heavy Pakistani chrome tube bullbar + fog lamps
# ------------------------------------------------------------------
bpy.ops.wm.read_homefile(use_empty=True)
m_chrome = make_mat("Chrome", (0.86, 0.88, 0.90), metallic=0.95, roughness=0.14)
m_dark = make_mat("SteelDark", (0.12, 0.13, 0.15), metallic=0.7, roughness=0.45)
m_amber = make_mat("AmberFog", (1.0, 0.72, 0.12), metallic=0.1, roughness=0.2, emission=(1.0, 0.72, 0.12), emission_strength=2.2)

add_cyl("Bar_Low",  (0.0, 0.18, -0.10), 0.045, 2.02, m_chrome, rot=(0, math.pi / 2, 0))
add_cyl("Bar_Mid",  (0.0, 0.22,  0.14), 0.042, 1.96, m_chrome, rot=(0, math.pi / 2, 0))
add_cyl("Bar_Top",  (0.0, 0.16,  0.42), 0.036, 1.48, m_chrome, rot=(0, math.pi / 2, 0))
for x in (-0.68, -0.34, 0.34, 0.68):
    add_cyl(f"Post_{x}", (x, 0.18, 0.16), 0.035, 0.60, m_chrome)
for s in (-1, 1):
    add_cyl(f"Wing_{s}", (s * 0.98, 0.06, 0.02), 0.035, 0.28, m_chrome, rot=(math.pi / 2, 0, 0))
    add_cyl(f"FogHouse_{s}", (s * 0.52, 0.19, 0.22), 0.095, 0.08, m_dark, rot=(math.pi / 2, 0, 0))
    add_cyl(f"FogLens_{s}",  (s * 0.52, 0.24, 0.22), 0.082, 0.02, m_amber, rot=(math.pi / 2, 0, 0))
export_mod("front_bullbar_chrome.glb")

# ------------------------------------------------------------------
# 2. front_crown_taj.glb — Ornate Bedford-style arched metal taj visor + chains
# ------------------------------------------------------------------
bpy.ops.wm.read_homefile(use_empty=True)
m_gold = make_mat("TajGold", (0.88, 0.64, 0.14), metallic=0.88, roughness=0.22)
m_red = make_mat("TajRed", (0.72, 0.09, 0.09), metallic=0.35, roughness=0.35)
m_green = make_mat("TajGreen", (0.08, 0.45, 0.18), metallic=0.35, roughness=0.35)
m_chain = make_mat("ChainChrome", (0.82, 0.84, 0.86), metallic=0.92, roughness=0.20)

# Upper roof taj crown arch tucked directly onto the cab brow (back -0.62m from front bumper, z +1.64m)
crown_y = -0.62
crown_z = 1.64
add_box("Taj_BaseBar", (0.0, crown_y, crown_z), (1.86, 0.14, 0.12), m_gold)
for i, (x, h, mat) in enumerate([
    (-0.68, 0.20, m_green), (-0.45, 0.28, m_red), (-0.22, 0.36, m_gold),
    (0.0,   0.46, m_gold),
    (0.22,  0.36, m_gold),  (0.45,  0.28, m_red), (0.68,  0.20, m_green),
]):
    add_box(f"Taj_Crest_{i}", (x, crown_y + 0.03, crown_z + h * 0.5), (0.19, 0.08, h), mat)
for x in (-0.84, 0.0, 0.84):
    add_cyl(f"Spire_{x}", (x, crown_y + 0.03, crown_z + 0.44), 0.028, 0.28, m_gold, verts=8)
# Lower decorative gold bumper bar + hanging chains
add_box("Taj_Bumper", (0.0, 0.15, -0.06), (2.06, 0.16, 0.16), m_gold)
for i in range(9):
    cx = -0.84 + i * 0.21
    add_cyl(f"Chain_{i}", (cx, 0.20, -0.28), 0.014, 0.32, m_chain, verts=6)
export_mod("front_crown_taj.glb")

# ------------------------------------------------------------------
# 3. front_classic_mazda.glb — Extended steel bumper + twin round yellow fog lights
# ------------------------------------------------------------------
bpy.ops.wm.read_homefile(use_empty=True)
m_steel = make_mat("ClassicSteel", (0.24, 0.26, 0.30), metallic=0.72, roughness=0.38)
m_white = make_mat("BumperWhite", (0.86, 0.86, 0.84), metallic=0.18, roughness=0.40)
m_yellow = make_mat("YellowFog", (1.0, 0.88, 0.18), metallic=0.1, roughness=0.18, emission=(1.0, 0.88, 0.18), emission_strength=2.5)
m_red2 = make_mat("TowHook", (0.8, 0.12, 0.12), metallic=0.5, roughness=0.4)

add_box("Bumper_Main", (0.0, 0.18, -0.04), (2.14, 0.24, 0.22), m_white)
add_box("Bumper_Trim", (0.0, 0.30, -0.04), (2.04, 0.04, 0.07), m_steel)
for s in (-1, 1):
    add_cyl(f"FogBody_{s}", (s * 0.56, 0.24, 0.16), 0.11, 0.09, m_steel, rot=(math.pi / 2, 0, 0))
    add_cyl(f"FogGlow_{s}", (s * 0.56, 0.29, 0.16), 0.095, 0.02, m_yellow, rot=(math.pi / 2, 0, 0))
    add_box(f"Hook_{s}", (s * 0.36, 0.26, -0.18), (0.07, 0.14, 0.10), m_red2)
export_mod("front_classic_mazda.glb")

# ------------------------------------------------------------------
# 4. front_heavy_chains.glb — Wide reinforced bumper + dense chain fringe + mudflaps
# ------------------------------------------------------------------
bpy.ops.wm.read_homefile(use_empty=True)
m_iron = make_mat("ReinforcedIron", (0.16, 0.18, 0.20), metallic=0.78, roughness=0.36)
m_chrome2 = make_mat("HeavyChain", (0.84, 0.86, 0.88), metallic=0.94, roughness=0.16)
m_flap = make_mat("RedMudflap", (0.76, 0.10, 0.10), metallic=0.05, roughness=0.75)
m_stripe = make_mat("ReflectYellow", (0.98, 0.82, 0.10), metallic=0.15, roughness=0.32)

add_box("Heavy_Bumper", (0.0, 0.20, -0.05), (2.22, 0.26, 0.26), m_iron)
for i in range(6):
    add_box(f"Stripe_{i}", (-0.82 + i * 0.33, 0.335, -0.05), (0.14, 0.015, 0.14), m_stripe)
for i in range(15):
    cx = -0.98 + i * 0.14
    sag = 0.05 * math.sin((i / 14.0) * math.pi)
    add_cyl(f"HeavyChain_{i}", (cx, 0.27, -0.30 - sag), 0.015, 0.34 + sag * 1.4, m_chrome2, verts=6)
for s in (-1, 1):
    add_box(f"Mudflap_{s}", (s * 0.92, 0.16, -0.30), (0.28, 0.03, 0.30), m_flap)
export_mod("front_heavy_chains.glb")
