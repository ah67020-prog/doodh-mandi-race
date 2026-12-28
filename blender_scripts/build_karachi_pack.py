"""
Generates stylized, authentic Karachi Traffic & Roadside Props starter pack
in public/assets/models/traffic/ and public/assets/models/props/.
All traffic models face +Y in Blender (-Z forward in Three.js) and rest at Z = 0.
"""
import bpy
import os
import math

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TRAFFIC_DIR = os.path.join(ROOT, "public", "assets", "models", "traffic")
PROPS_DIR = os.path.join(ROOT, "public", "assets", "models", "props")
os.makedirs(TRAFFIC_DIR, exist_ok=True)
os.makedirs(PROPS_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_homefile(use_empty=True)


def make_mat(name, rgb, metallic=0.1, roughness=0.55, emission=None, em_str=0.0):
    m = bpy.data.materials.new(name=name)
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = em_str
    return m


def box(name, loc, scale, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    return o


def cyl(name, loc, r, d, mat, rot=(0, 0, 0), verts=14):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def sphere(name, loc, r, mat, scale=(1, 1, 1), segs=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=8, radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def wheel(name, x, y, r, w, mat_tire, mat_rim):
    cyl(name + "_Tire", (x, y, r), r, w, mat_tire, rot=(0, math.pi / 2, 0), verts=16)
    cyl(name + "_Rim",  (x, y, r), r * 0.56, w + 0.015, mat_rim, rot=(0, math.pi / 2, 0), verts=12)


def export_glb(path):
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    kb = os.path.getsize(path) / 1024.0
    print(f"  EXPORTED {os.path.relpath(path, ROOT)} ({kb:.1f} KB)")


# ==============================================================================
# TRAFFIC MODELS (Forward = +Y in Blender -> -Z in Three.js)
# ==============================================================================

# 1. bike_70cc.glb — Red Honda CD-70 + Rider in Shalwar Kameez (~2.0m long)
reset_scene()
m_tire = make_mat("Tire", (0.06, 0.06, 0.07), 0.02, 0.85)
m_chrome = make_mat("Chrome", (0.85, 0.87, 0.90), 0.9, 0.18)
m_red = make_mat("CD70_Red", (0.78, 0.08, 0.08), 0.35, 0.32)
m_black = make_mat("SeatBlack", (0.10, 0.10, 0.11), 0.05, 0.72)
m_shalwar = make_mat("ShalwarCream", (0.84, 0.80, 0.72), 0.02, 0.82)
m_skin = make_mat("Skin", (0.58, 0.40, 0.28), 0.02, 0.75)
m_head = make_mat("Headlight", (1.0, 0.95, 0.78), 0.1, 0.2, (1.0, 0.95, 0.75), 2.5)
m_tail = make_mat("Taillight", (0.95, 0.12, 0.10), 0.1, 0.2, (0.95, 0.12, 0.10), 1.8)

wheel("W_Front", 0.0, 0.66, 0.30, 0.09, m_tire, m_chrome)
wheel("W_Rear",  0.0, -0.66, 0.30, 0.10, m_tire, m_chrome)
box("Frame", (0.0, 0.0, 0.50), (0.20, 1.05, 0.28), m_black)
box("Tank",  (0.0, 0.24, 0.76), (0.28, 0.46, 0.22), m_red)
box("Seat",  (0.0, -0.34, 0.76), (0.26, 0.62, 0.12), m_black)
cyl("ForkL", (-0.09, 0.56, 0.64), 0.024, 0.68, m_chrome, rot=(math.radians(-18), 0, 0))
cyl("ForkR", (0.09, 0.56, 0.64), 0.024, 0.68, m_chrome, rot=(math.radians(-18), 0, 0))
cyl("Handlebar", (0.0, 0.48, 0.96), 0.02, 0.66, m_chrome, rot=(0, math.pi / 2, 0))
cyl("Exhaust", (0.14, -0.30, 0.32), 0.036, 0.86, m_chrome, rot=(math.pi / 2, 0, 0))
cyl("Headlamp", (0.0, 0.62, 0.84), 0.08, 0.09, m_head, rot=(math.pi / 2, 0, 0))
box("Taillamp", (0.0, -0.78, 0.72), (0.12, 0.06, 0.08), m_tail)
# Rider in Shalwar Kameez
box("Rider_Torso", (0.0, -0.18, 1.16), (0.34, 0.22, 0.54), m_shalwar, rot=(math.radians(-14), 0, 0))
sphere("Rider_Head", (0.0, -0.10, 1.54), 0.13, m_skin)
cyl("Rider_ArmL", (-0.20, 0.15, 1.12), 0.05, 0.56, m_shalwar, rot=(math.radians(72), 0, 0))
cyl("Rider_ArmR", (0.20, 0.15, 1.12), 0.05, 0.56, m_shalwar, rot=(math.radians(72), 0, 0))
cyl("Rider_LegL", (-0.17, -0.10, 0.62), 0.065, 0.54, m_shalwar, rot=(math.radians(15), 0, 0))
cyl("Rider_LegR", (0.17, -0.10, 0.62), 0.065, 0.54, m_shalwar, rot=(math.radians(15), 0, 0))
export_glb(os.path.join(TRAFFIC_DIR, "bike_70cc.glb"))

# 2. rickshaw_karachi.glb — Green/Yellow 3-Wheeler Auto-Rickshaw (~2.7m long)
reset_scene()
m_tire = make_mat("Tire", (0.06, 0.06, 0.07), 0.02, 0.85)
m_rim = make_mat("Rim", (0.72, 0.74, 0.76), 0.7, 0.3)
m_green = make_mat("RickGreen", (0.06, 0.44, 0.16), 0.28, 0.36)
m_yellow = make_mat("RickYellow", (0.94, 0.76, 0.08), 0.22, 0.38)
m_canopy = make_mat("Canopy", (0.14, 0.16, 0.18), 0.05, 0.84)
m_glass = make_mat("Glass", (0.18, 0.26, 0.32), 0.2, 0.15)
m_head = make_mat("Headlight", (1.0, 0.94, 0.72), 0.1, 0.2, (1.0, 0.94, 0.72), 2.5)
m_tail = make_mat("Taillight", (0.92, 0.10, 0.10), 0.1, 0.2, (0.92, 0.10, 0.10), 1.8)

wheel("W_F",  0.0,  0.96, 0.24, 0.12, m_tire, m_rim)
wheel("W_RL", -0.58, -0.82, 0.24, 0.12, m_tire, m_rim)
wheel("W_RR",  0.58, -0.82, 0.24, 0.12, m_tire, m_rim)
box("LowerBody", (0.0, -0.05, 0.52), (1.30, 2.30, 0.56), m_green)
box("YellowBand", (0.0, -0.05, 0.86), (1.32, 2.26, 0.16), m_yellow)
box("FrontNose", (0.0, 1.06, 0.68), (1.16, 0.34, 0.72), m_yellow, rot=(math.radians(-10), 0, 0))
box("Windshield", (0.0, 0.98, 1.24), (1.08, 0.08, 0.48), m_glass, rot=(math.radians(-16), 0, 0))
box("Roof", (0.0, -0.06, 1.66), (1.28, 2.10, 0.14), m_canopy)
box("RearBack", (0.0, -1.12, 1.18), (1.26, 0.12, 0.86), m_green)
for s in (-1, 1):
    cyl(f"PillarF_{s}", (s * 0.56, 0.84, 1.28), 0.025, 0.74, m_yellow)
    cyl(f"PillarR_{s}", (s * 0.56, -1.04, 1.28), 0.025, 0.74, m_yellow)
    box(f"Tail_{s}", (s * 0.46, -1.21, 0.56), (0.16, 0.04, 0.10), m_tail)
cyl("Headlamp", (0.0, 1.24, 0.66), 0.10, 0.06, m_head, rot=(math.pi / 2, 0, 0))
export_glb(os.path.join(TRAFFIC_DIR, "rickshaw_karachi.glb"))

# 3. car_mehran.glb — Classic Boxy White/Silver Suzuki Mehran Hatchback (~3.4m long)
reset_scene()
m_tire = make_mat("Tire", (0.06, 0.06, 0.07), 0.02, 0.85)
m_rim = make_mat("Rim", (0.76, 0.78, 0.80), 0.75, 0.25)
m_body = make_mat("MehranWhite", (0.88, 0.89, 0.90), 0.28, 0.30)
m_bumper = make_mat("BumperDark", (0.12, 0.13, 0.15), 0.08, 0.65)
m_glass = make_mat("Glass", (0.14, 0.20, 0.26), 0.25, 0.12)
m_head = make_mat("Headlight", (1.0, 0.95, 0.80), 0.1, 0.2, (1.0, 0.95, 0.80), 2.4)
m_tail = make_mat("Taillight", (0.92, 0.10, 0.10), 0.1, 0.2, (0.92, 0.10, 0.10), 2.0)

for sx in (-0.72, 0.72):
    wheel(f"WF_{sx}", sx,  1.06, 0.28, 0.16, m_tire, m_rim)
    wheel(f"WR_{sx}", sx, -1.06, 0.28, 0.16, m_tire, m_rim)
box("Chassis", (0.0, 0.0, 0.56), (1.48, 3.32, 0.56), m_body)
box("Cabin",   (0.0, -0.22, 1.08), (1.36, 1.92, 0.54), m_body)
box("WinFront", (0.0, 0.72, 1.06), (1.28, 0.08, 0.44), m_glass, rot=(math.radians(-22), 0, 0))
box("WinRear",  (0.0, -1.18, 1.06), (1.28, 0.08, 0.44), m_glass, rot=(math.radians(16), 0, 0))
box("WinSide",  (0.0, -0.22, 1.08), (1.39, 1.62, 0.38), m_glass)
box("BumperF",  (0.0, 1.68, 0.36), (1.50, 0.14, 0.20), m_bumper)
box("BumperR",  (0.0, -1.68, 0.36), (1.50, 0.14, 0.20), m_bumper)
box("Grille",   (0.0, 1.67, 0.62), (0.86, 0.04, 0.18), m_bumper)
for s in (-1, 1):
    box(f"Head_{s}", (s * 0.54, 1.67, 0.62), (0.24, 0.04, 0.16), m_head)
    box(f"Tail_{s}", (s * 0.56, -1.67, 0.60), (0.24, 0.04, 0.16), m_tail)
export_glb(os.path.join(TRAFFIC_DIR, "car_mehran.glb"))

# 4. bus_w11.glb — Colorful Karachi W-11 Mini-Bus with Roof Rack (~7.2m long)
reset_scene()
m_tire = make_mat("Tire", (0.06, 0.06, 0.07), 0.02, 0.85)
m_rim = make_mat("Rim", (0.78, 0.62, 0.18), 0.8, 0.25)
m_red = make_mat("W11_Red", (0.76, 0.10, 0.12), 0.3, 0.34)
m_silver = make_mat("W11_Silver", (0.82, 0.84, 0.86), 0.72, 0.24)
m_green = make_mat("W11_Green", (0.08, 0.52, 0.22), 0.3, 0.35)
m_gold = make_mat("W11_Gold", (0.94, 0.74, 0.14), 0.82, 0.22)
m_glass = make_mat("Glass", (0.14, 0.20, 0.28), 0.2, 0.14)
m_head = make_mat("Headlight", (1.0, 0.94, 0.74), 0.1, 0.2, (1.0, 0.94, 0.74), 2.8)
m_tail = make_mat("Taillight", (0.95, 0.10, 0.10), 0.1, 0.2, (0.95, 0.10, 0.10), 2.2)

for sx in (-1.04, 1.04):
    wheel(f"WF_{sx}", sx,  2.15, 0.44, 0.26, m_tire, m_rim)
    wheel(f"WR_{sx}", sx, -2.05, 0.44, 0.32, m_tire, m_rim)
box("LowerHull", (0.0, 0.0, 1.05), (2.26, 7.10, 1.12), m_red)
box("MidStripe", (0.0, 0.0, 1.22), (2.30, 7.12, 0.24), m_green)
box("GoldTrim",  (0.0, 0.0, 1.56), (2.31, 7.12, 0.12), m_gold)
box("UpperHull", (0.0, 0.0, 2.15), (2.22, 7.04, 1.08), m_silver)
box("WindowsSide", (0.0, -0.10, 2.08), (2.26, 6.20, 0.62), m_glass)
box("Windshield",  (0.0, 3.53, 2.05), (2.06, 0.08, 0.72), m_glass)
box("RoofCrown",   (0.0, 3.30, 2.84), (2.18, 0.42, 0.36), m_gold)
box("RoofRack",    (0.0, -0.35, 2.84), (2.05, 5.60, 0.24), m_silver)
box("BumperF",     (0.0, 3.60, 0.58), (2.32, 0.22, 0.26), m_gold)
for s in (-1, 1):
    box(f"Head_{s}", (s * 0.78, 3.56, 0.96), (0.34, 0.06, 0.20), m_head)
    box(f"Tail_{s}", (s * 0.84, -3.56, 0.92), (0.30, 0.06, 0.22), m_tail)
export_glb(os.path.join(TRAFFIC_DIR, "bus_w11.glb"))

# 5. truck_bedford.glb — Tall Ornate Pakistani Bedford Cargo Truck (~7.6m long)
reset_scene()
m_tire = make_mat("Tire", (0.06, 0.06, 0.07), 0.02, 0.85)
m_rim = make_mat("Rim", (0.86, 0.64, 0.14), 0.8, 0.25)
m_wood = make_mat("BedfordWood", (0.42, 0.20, 0.08), 0.1, 0.62)
m_gold = make_mat("BedfordGold", (0.92, 0.70, 0.14), 0.84, 0.22)
m_teal = make_mat("BedfordTeal", (0.06, 0.48, 0.44), 0.3, 0.36)
m_red = make_mat("BedfordRed", (0.78, 0.12, 0.12), 0.3, 0.36)
m_glass = make_mat("Glass", (0.14, 0.20, 0.26), 0.2, 0.14)
m_head = make_mat("Headlight", (1.0, 0.92, 0.68), 0.1, 0.2, (1.0, 0.92, 0.68), 2.8)

for sx in (-1.06, 1.06):
    wheel(f"WF_{sx}", sx,  2.30, 0.48, 0.28, m_tire, m_rim)
    wheel(f"WR_{sx}", sx, -1.90, 0.48, 0.38, m_tire, m_rim)
box("Chassis",   (0.0, 0.0, 0.76), (2.22, 7.20, 0.36), m_wood)
box("Cab",       (0.0, 2.45, 1.62), (2.20, 2.05, 1.48), m_teal)
box("HoodNose",  (0.0, 3.60, 1.28), (1.68, 0.65, 0.88), m_gold)
box("Windshield",(0.0, 3.48, 1.92), (1.96, 0.08, 0.56), m_glass)
box("TajCrown",  (0.0, 2.55, 2.74), (2.26, 1.85, 0.78), m_gold)
box("TajCrest",  (0.0, 3.44, 3.16), (1.90, 0.16, 0.42), m_red)
box("CargoBox",  (0.0, -1.15, 2.15), (2.34, 4.95, 2.45), m_wood)
box("CargoArt1", (0.0, -1.15, 2.25), (2.38, 4.70, 0.48), m_red)
box("CargoArt2", (0.0, -1.15, 1.45), (2.38, 4.70, 0.32), m_gold)
box("BumperF",   (0.0, 3.92, 0.62), (2.36, 0.24, 0.28), m_gold)
for s in (-1, 1):
    cyl(f"Head_{s}", (s * 0.68, 3.94, 1.10), 0.12, 0.06, m_head, rot=(math.pi / 2, 0, 0))
export_glb(os.path.join(TRAFFIC_DIR, "truck_bedford.glb"))

# ==============================================================================
# ROADSIDE ENVIRONMENT PROPS (Grounded at Z = 0)
# ==============================================================================

# 6. doodh_shop.glb — Karachi Roadside Milk Shop (Doodh Dahi)
reset_scene()
m_plaster = make_mat("Plaster", (0.76, 0.70, 0.60), 0.02, 0.88)
m_tile = make_mat("TileWhite", (0.88, 0.90, 0.92), 0.12, 0.36)
m_awning = make_mat("AwningGreen", (0.08, 0.46, 0.20), 0.05, 0.78)
m_sign = make_mat("SignYellow", (0.96, 0.78, 0.10), 0.1, 0.35, (0.96, 0.78, 0.10), 0.4)
m_steel = make_mat("Steel", (0.80, 0.82, 0.86), 0.88, 0.20)
m_milk = make_mat("MilkWarm", (0.98, 0.96, 0.88), 0.05, 0.18)

box("Building", (0.0, 0.0, 2.10), (6.20, 4.40, 4.20), m_plaster)
box("ShopFrontTile", (0.0, 2.22, 1.45), (5.60, 0.08, 2.90), m_tile)
box("Signboard", (0.0, 2.34, 3.45), (5.80, 0.20, 0.88), m_sign)
box("Awning", (0.0, 2.85, 2.75), (6.00, 1.50, 0.12), m_awning, rot=(math.radians(14), 0, 0))
box("Counter", (0.0, 2.55, 0.55), (4.60, 0.85, 1.10), m_steel)
# Boiling milk karhai
cyl("Karhai", (0.0, 2.55, 1.18), 0.48, 0.22, m_steel)
cyl("MilkSurface", (0.0, 2.55, 1.28), 0.44, 0.04, m_milk)
# Milk cans stacked out front
for i, cx in enumerate((-2.3, -1.9, 1.9, 2.3)):
    cyl(f"ShopCan_{i}", (cx, 2.65, 0.32), 0.16, 0.64, m_steel)
export_glb(os.path.join(PROPS_DIR, "doodh_shop.glb"))

# 7. dairy_tabela.glb — Rural Cattle Colony Buffalo Shed + Hay/Silage Bori Stacks
reset_scene()
m_mud = make_mat("MudBrick", (0.64, 0.50, 0.36), 0.02, 0.92)
m_tin = make_mat("CorrugatedTin", (0.50, 0.52, 0.54), 0.65, 0.48)
m_wood = make_mat("Timber", (0.34, 0.22, 0.12), 0.04, 0.84)
m_hay = make_mat("SilageBori", (0.76, 0.62, 0.28), 0.02, 0.90)
m_buff = make_mat("BuffaloDark", (0.14, 0.13, 0.14), 0.04, 0.78)

box("BackWall",  (0.0, -3.20, 1.45), (11.2, 0.35, 2.90), m_mud)
box("SideWallL", (-5.50, 0.0, 1.20), (0.35, 6.40, 2.40), m_mud)
box("SideWallR", (5.50,  0.0, 1.20), (0.35, 6.40, 2.40), m_mud)
box("TinRoof",   (0.0, 0.0, 3.35), (12.0, 7.20, 0.14), m_tin, rot=(math.radians(-6), 0, 0))
for x in (-4.8, -1.6, 1.6, 4.8):
    cyl(f"Post_{x}", (x, 3.10, 1.55), 0.12, 3.10, m_wood)
# Silage/Hay Bori Stacks
for i, (bx, by, bz) in enumerate([(-4.2, 3.8, 0.4), (-3.3, 3.9, 0.4), (-3.8, 3.8, 1.1), (4.1, 3.7, 0.4)]):
    box(f"Bori_{i}", (bx, by, bz), (0.95, 0.68, 0.72), m_hay, rot=(0, 0, i * 0.25))
# Resting buffaloes inside shed
for i, bx in enumerate((-2.8, 0.0, 2.6)):
    box(f"BuffBody_{i}", (bx, -0.6, 0.95), (0.85, 2.05, 0.90), m_buff)
    box(f"BuffHead_{i}", (bx, 0.60, 1.15), (0.48, 0.55, 0.48), m_buff)
export_glb(os.path.join(PROPS_DIR, "dairy_tabela.glb"))

# 8. tree_neem.glb — Dusty Broad-Canopy Karachi Neem Tree (~7.5m tall)
reset_scene()
m_bark = make_mat("NeemBark", (0.28, 0.21, 0.15), 0.02, 0.92)
m_leaf1 = make_mat("NeemLeafDark", (0.16, 0.32, 0.12), 0.02, 0.82)
m_leaf2 = make_mat("NeemLeafDust", (0.24, 0.38, 0.16), 0.02, 0.85)

cyl("Trunk", (0.0, 0.0, 1.85), 0.34, 3.70, m_bark, verts=10)
cyl("Branch1", (-0.65, 0.25, 3.65), 0.16, 2.10, m_bark, rot=(0.2, -0.55, 0), verts=8)
cyl("Branch2", (0.65, -0.20, 3.75), 0.16, 2.10, m_bark, rot=(-0.2, 0.52, 0), verts=8)
sphere("CanopyMain", (0.0, 0.0, 5.55), 2.55, m_leaf1, scale=(1.15, 1.10, 0.72))
sphere("CanopyL", (-1.55, 0.60, 4.95), 1.75, m_leaf2, scale=(1.10, 1.05, 0.70))
sphere("CanopyR", (1.60, -0.55, 5.05), 1.80, m_leaf1, scale=(1.10, 1.05, 0.72))
sphere("CanopyTop", (0.20, 0.35, 6.45), 1.55, m_leaf2, scale=(1.15, 1.05, 0.65))
export_glb(os.path.join(PROPS_DIR, "tree_neem.glb"))

# 9. electric_pole.glb — Concrete Karachi Utility Pole with Crossbars & Transformer (~9.0m tall)
reset_scene()
m_conc = make_mat("ConcretePole", (0.58, 0.57, 0.54), 0.04, 0.88)
m_rust = make_mat("RustSteel", (0.28, 0.24, 0.22), 0.65, 0.62)
m_ceram = make_mat("Insulator", (0.86, 0.88, 0.90), 0.1, 0.25)

cyl("PoleShaft", (0.0, 0.0, 4.50), 0.18, 9.00, m_conc, verts=8)
box("CrossbarTop", (0.0, 0.0, 8.45), (2.20, 0.12, 0.12), m_rust)
box("CrossbarMid", (0.0, 0.0, 7.65), (1.80, 0.12, 0.12), m_rust)
for x in (-0.95, 0.0, 0.95):
    cyl(f"InsTop_{x}", (x, 0.0, 8.62), 0.06, 0.22, m_ceram, verts=8)
for x in (-0.75, 0.75):
    cyl(f"InsMid_{x}", (x, 0.0, 7.82), 0.06, 0.22, m_ceram, verts=8)
box("Transformer", (0.48, 0.0, 5.85), (0.68, 0.58, 0.92), m_rust)
export_glb(os.path.join(PROPS_DIR, "electric_pole.glb"))

print("All 9 Karachi traffic & prop GLBs generated successfully!")
