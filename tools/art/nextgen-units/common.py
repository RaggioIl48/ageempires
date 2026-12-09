"""Shared Blender 5.2 isometric rendering, lighting, PBR materials, and mesh helpers
for Classroom Empires Next-Generation Units (T3): Viking Huscarl & Mongol Horse Archer.

Projection parity with client/src/view.ts, tools/art/raster.mjs, and tools/art/roman-revamp/common.py:
  px = (u - v) * 32
  py = (u + v) * 16 - h * HEIGHT_PX
  HEIGHT_PX = 32 * sqrt(2) * cos(30 deg) ~= 39.1918358845
"""

import json
import math
import os
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

TILE_W = 64.0
TILE_H = 32.0
HEIGHT_PX = 32.0 * math.sqrt(2.0) * math.cos(math.pi / 6.0)
ROOT_PX_PER_UNIT = 32.0 * math.sqrt(2.0)

# OGA8 direction order used by Classroom Empires (model front faces -Y in local space)
OGA8_DIRS = ["S", "SE", "E", "NE", "N", "NW", "W", "SW"]


def reset_scene():
    """Clear all objects, meshes, materials, cameras, lights, and collections."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_isometric_render(
    res_x: int,
    res_y: int,
    px_scale: float,
    target_z: float = 0.0,
    samples: int = 28,
):
    """Configure Cycles CPU, Standard view transform, exact 2:1 ortho camera, and consistent RTS lighting."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 0
    scene.cycles.transparent_max_bounces = 4

    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"

    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0

    # World azure-sky fill matching Roman pilot lighting
    world = bpy.data.worlds.new("EmpireDaylight")
    scene.world = world
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.52, 0.68, 0.90, 1.0)
        bg.inputs["Strength"].default_value = 0.46

    cam_data = bpy.data.cameras.new("IsoCam")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.ortho_scale = res_x / (ROOT_PX_PER_UNIT * px_scale)
    cam_data.clip_start = 0.1
    cam_data.clip_end = 100.0

    cam_obj = bpy.data.objects.new("IsoCam", cam_data)
    scene.collection.objects.link(cam_obj)
    dist = 25.0
    elev = math.radians(30.0)
    azim = math.radians(45.0)
    cam_dir_to_cam = Vector((
        math.cos(elev) * math.sin(azim),
        -math.cos(elev) * math.cos(azim),
        math.sin(elev),
    ))
    cam_obj.location = Vector((0.0, 0.0, target_z)) + cam_dir_to_cam * dist
    cam_obj.rotation_euler = Euler((math.radians(60.0), 0.0, math.radians(45.0)), "XYZ")
    scene.camera = cam_obj

    # Key Sun: upper-left in isometric screen space (aligned with raster.mjs LIGHT & Roman pilot)
    key_data = bpy.data.lights.new("KeySun", type="SUN")
    key_data.energy = 2.60
    key_data.color = (1.0, 0.93, 0.83)
    key_data.angle = math.radians(3.5)
    key_obj = bpy.data.objects.new("KeySun", key_data)
    scene.collection.objects.link(key_obj)
    key_vec = Vector((-0.35, -0.55, 0.90)).normalized()
    key_obj.rotation_euler = key_vec.to_track_quat("Z", "Y").to_euler()

    # Back-right warm rim light for crisp 1x RTS silhouette separation
    rim_data = bpy.data.lights.new("RimSun", type="SUN")
    rim_data.energy = 0.72
    rim_data.color = (1.0, 0.94, 0.86)
    rim_data.angle = math.radians(10.0)
    rim_obj = bpy.data.objects.new("RimSun", rim_data)
    scene.collection.objects.link(rim_obj)
    rim_vec = Vector((0.55, 0.48, 0.55)).normalized()
    rim_obj.rotation_euler = rim_vec.to_track_quat("Z", "Y").to_euler()

    ox = res_x / 2.0
    oy = res_y / 2.0 + target_z * HEIGHT_PX * px_scale
    return {
        "scene": scene,
        "camera": cam_obj,
        "ox": ox,
        "oy": oy,
        "px_scale": px_scale,
    }


def _new_pbr_mat(
    name: str,
    base_color,
    metallic: float = 0.0,
    roughness: float = 0.5,
    noise_scale: float = 0.0,
    noise_strength: float = 0.0,
    bump_strength: float = 0.0,
    use_voronoi_bump: bool = False,
    voronoi_scale: float = 40.0,
    is_team: bool = False,
):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    c1 = (base_color[0], base_color[1], base_color[2], 1.0)

    if use_voronoi_bump:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        vor = nt.nodes.new("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = voronoi_scale
        vor.feature = "F1"
        nt.links.new(tex_coord.outputs["Object"], vor.inputs["Vector"])

        c2 = (
            max(0.0, base_color[0] * (1.0 - max(0.15, noise_strength))),
            max(0.0, base_color[1] * (1.0 - max(0.15, noise_strength))),
            max(0.0, base_color[2] * (1.0 - max(0.15, noise_strength))),
            1.0,
        )
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.inputs["A"].default_value = c1
        mix.inputs["B"].default_value = c2
        nt.links.new(vor.outputs["Distance"], mix.inputs["Factor"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength if bump_strength > 0.0 else 0.25
        bump.inputs["Distance"].default_value = 0.02
        nt.links.new(vor.outputs["Distance"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    elif noise_scale > 0.0 and (noise_strength > 0.0 or bump_strength > 0.0):
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = noise_scale
        noise.inputs["Detail"].default_value = 6.0
        noise.inputs["Roughness"].default_value = 0.6
        nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

        if noise_strength > 0.0:
            c2 = (
                max(0.0, base_color[0] * (1.0 - noise_strength)),
                max(0.0, base_color[1] * (1.0 - noise_strength)),
                max(0.0, base_color[2] * (1.0 - noise_strength)),
                1.0,
            )
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.inputs["A"].default_value = c1
            mix.inputs["B"].default_value = c2
            nt.links.new(noise.outputs["Fac"], mix.inputs["Factor"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = c1

        if bump_strength > 0.0:
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = bump_strength
            bump.inputs["Distance"].default_value = 0.03
            nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    else:
        bsdf.inputs["Base Color"].default_value = c1

    if is_team:
        mat["is_team"] = True
    return mat


def create_viking_materials():
    """Create procedural PBR material palette for late-Viking Norse infantry (Huscarl)."""
    return {
        "iron_forged": _new_pbr_mat(
            "VikingIronForged", (0.46, 0.49, 0.54),
            metallic=0.82, roughness=0.38, noise_scale=22.0, noise_strength=0.14, bump_strength=0.06
        ),
        "steel_blade": _new_pbr_mat(
            "VikingSteelBlade", (0.78, 0.81, 0.85),
            metallic=0.88, roughness=0.26, noise_scale=18.0, noise_strength=0.08, bump_strength=0.02
        ),
        "chainmail": _new_pbr_mat(
            "VikingChainmail", (0.52, 0.54, 0.58),
            metallic=0.78, roughness=0.42, noise_strength=0.32, bump_strength=0.28,
            use_voronoi_bump=True, voronoi_scale=52.0
        ),
        "bronze_fittings": _new_pbr_mat(
            "VikingBronzeTrim", (0.72, 0.54, 0.24),
            metallic=0.78, roughness=0.36
        ),
        "wood_ash": _new_pbr_mat(
            "VikingAshWood", (0.42, 0.27, 0.14),
            roughness=0.66, noise_scale=16.0, noise_strength=0.22, bump_strength=0.10
        ),
        "wood_shield": _new_pbr_mat(
            "VikingShieldOak", (0.48, 0.34, 0.19),
            roughness=0.72, noise_scale=14.0, noise_strength=0.18, bump_strength=0.12
        ),
        "leather_dark": _new_pbr_mat(
            "VikingLeatherDark", (0.22, 0.13, 0.08),
            roughness=0.58, noise_scale=16.0, noise_strength=0.15, bump_strength=0.08
        ),
        "leather_strap": _new_pbr_mat(
            "VikingLeatherStrap", (0.34, 0.20, 0.11),
            roughness=0.54
        ),
        "wool_dark": _new_pbr_mat(
            "VikingWoolTrousers", (0.24, 0.21, 0.18),
            roughness=0.88, noise_scale=24.0, noise_strength=0.16, bump_strength=0.08
        ),
        "wool_wrap": _new_pbr_mat(
            "VikingWiningas", (0.56, 0.50, 0.40),
            roughness=0.86, noise_scale=22.0, noise_strength=0.14
        ),
        "fur_wolf": _new_pbr_mat(
            "VikingFurTrim", (0.31, 0.25, 0.20),
            roughness=0.92, noise_scale=30.0, noise_strength=0.28, bump_strength=0.22
        ),
        "skin": _new_pbr_mat(
            "VikingSkin", (0.82, 0.62, 0.48),
            roughness=0.58
        ),
        "beard_norse": _new_pbr_mat(
            "VikingBeard", (0.54, 0.31, 0.14),
            roughness=0.82, noise_scale=28.0, noise_strength=0.22, bump_strength=0.14
        ),
        "team_fabric": _new_pbr_mat(
            "VikingTeamFabric", (0.85, 0.85, 0.85),
            roughness=0.78, is_team=True
        ),
        "team_shield": _new_pbr_mat(
            "VikingTeamShield", (0.88, 0.88, 0.88),
            roughness=0.60, is_team=True
        ),
    }


def create_mongol_materials():
    """Create procedural PBR material palette for 12th-13th c. Mongol Horse Archer."""
    return {
        "steel_mongol": _new_pbr_mat(
            "MongolSteelHelmet", (0.58, 0.61, 0.65),
            metallic=0.84, roughness=0.34, noise_scale=20.0, noise_strength=0.10, bump_strength=0.04
        ),
        "lamellar_dark": _new_pbr_mat(
            "MongolLamellar", (0.28, 0.24, 0.21),
            metallic=0.52, roughness=0.40, noise_strength=0.28, bump_strength=0.24,
            use_voronoi_bump=True, voronoi_scale=44.0
        ),
        "lamellar_iron": _new_pbr_mat(
            "MongolLamellarIron", (0.44, 0.46, 0.50),
            metallic=0.78, roughness=0.38, noise_strength=0.22, bump_strength=0.20,
            use_voronoi_bump=True, voronoi_scale=46.0
        ),
        "bronze_trim": _new_pbr_mat(
            "MongolBronzeTrim", (0.78, 0.58, 0.24),
            metallic=0.80, roughness=0.34
        ),
        "horse_bay": _new_pbr_mat(
            "MongolHorseBay", (0.46, 0.23, 0.11),
            roughness=0.56, noise_scale=12.0, noise_strength=0.14, bump_strength=0.04
        ),
        "horse_muzzle": _new_pbr_mat(
            "MongolHorseMuzzle", (0.24, 0.14, 0.09),
            roughness=0.64
        ),
        "horse_mane": _new_pbr_mat(
            "MongolHorseMane", (0.11, 0.08, 0.06),
            roughness=0.84, noise_scale=26.0, noise_strength=0.20, bump_strength=0.14
        ),
        "horse_hoof": _new_pbr_mat(
            "MongolHorseHoof", (0.15, 0.13, 0.11),
            roughness=0.44
        ),
        "leather_steppe": _new_pbr_mat(
            "MongolLeather", (0.30, 0.17, 0.09),
            roughness=0.56, noise_scale=16.0, noise_strength=0.16, bump_strength=0.08
        ),
        "quiver_birch": _new_pbr_mat(
            "MongolQuiverBirch", (0.62, 0.48, 0.30),
            roughness=0.64, noise_scale=18.0, noise_strength=0.20, bump_strength=0.08
        ),
        "bow_horn": _new_pbr_mat(
            "MongolCompositeBow", (0.24, 0.14, 0.08),
            roughness=0.42
        ),
        "bow_wood": _new_pbr_mat(
            "MongolBowTip", (0.64, 0.46, 0.24),
            roughness=0.52
        ),
        "bow_string": _new_pbr_mat(
            "MongolBowString", (0.86, 0.82, 0.72),
            roughness=0.65
        ),
        "fletching": _new_pbr_mat(
            "MongolFletching", (0.92, 0.90, 0.86),
            roughness=0.72
        ),
        "fur_steppe": _new_pbr_mat(
            "MongolFurTrim", (0.38, 0.28, 0.19),
            roughness=0.90, noise_scale=28.0, noise_strength=0.24, bump_strength=0.18
        ),
        "skin_steppe": _new_pbr_mat(
            "MongolSkin", (0.78, 0.57, 0.41),
            roughness=0.58
        ),
        "hair_dark": _new_pbr_mat(
            "MongolHairDark", (0.12, 0.09, 0.07),
            roughness=0.78
        ),
        "deel_trim": _new_pbr_mat(
            "MongolDeelTrim", (0.76, 0.62, 0.28),
            roughness=0.66
        ),
        "team_fabric": _new_pbr_mat(
            "MongolTeamFabric", (0.86, 0.86, 0.86),
            roughness=0.76, is_team=True
        ),
        "team_saddle": _new_pbr_mat(
            "MongolTeamSaddle", (0.88, 0.88, 0.88),
            roughness=0.68, is_team=True
        ),
    }


def _get_or_make_holdout_mat():
    m = bpy.data.materials.get("_HoldoutMat")
    if m:
        return m
    m = bpy.data.materials.new("_HoldoutMat")
    nt = m.node_tree
    nt.nodes.clear()
    hold = nt.nodes.new("ShaderNodeHoldout")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(hold.outputs[0], out.inputs["Surface"])
    return m


def _get_or_make_team_white_mat():
    m = bpy.data.materials.get("_TeamWhiteMat")
    if m:
        return m
    m = bpy.data.materials.new("_TeamWhiteMat")
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.94, 0.94, 0.94, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.82
    bsdf.inputs["Metallic"].default_value = 0.0
    return m


def render_beauty_and_mask(scene, beauty_path: str, mask_path: str, mask_samples: int = 8):
    """Render beauty PNG, then Holdout-occluded grayscale team-mask PNG, restoring materials."""
    scene.render.filepath = beauty_path
    bpy.ops.render.render(write_still=True)

    hold_mat = _get_or_make_holdout_mat()
    team_mat = _get_or_make_team_white_mat()

    saved = []
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        slots = [s.material for s in obj.material_slots]
        saved.append((obj, slots))
        for idx, mat in enumerate(slots):
            if mat and mat.get("is_team"):
                obj.material_slots[idx].material = team_mat
            else:
                obj.material_slots[idx].material = hold_mat

    orig_samples = scene.cycles.samples
    scene.cycles.samples = mask_samples
    scene.render.filepath = mask_path
    bpy.ops.render.render(write_still=True)

    scene.cycles.samples = orig_samples
    for obj, slots in saved:
        for idx, mat in enumerate(slots):
            obj.material_slots[idx].material = mat


def save_blend(path_out: str):
    os.makedirs(os.path.dirname(path_out), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=path_out)


def save_json(path_out: str, data):
    os.makedirs(os.path.dirname(path_out), exist_ok=True)
    with open(path_out, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


# ---------------------------------------------------------------------------
# Clean BMesh geometry builders
# ---------------------------------------------------------------------------

def _link_obj(name: str, mesh, mat, parent=None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    obj.location = loc
    obj.rotation_euler = rot
    return obj


def _finalize_bm(bm, name: str, mat, parent=None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), smooth=False):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    return _link_obj(name, mesh, mat, parent=parent, loc=loc, rot=rot)


def add_box(name: str, size, loc, mat, parent=None, rot=(0.0, 0.0, 0.0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES")
    return _finalize_bm(bm, name, mat, parent=parent, loc=loc, rot=rot)


def add_tapered_box(name: str, bx: float, by: float, tx: float, ty: float, h: float, loc, mat, parent=None, rot=(0.0, 0.0, 0.0)):
    bm = bmesh.new()
    v0 = bm.verts.new((-bx / 2, -by / 2, 0.0))
    v1 = bm.verts.new((bx / 2, -by / 2, 0.0))
    v2 = bm.verts.new((bx / 2, by / 2, 0.0))
    v3 = bm.verts.new((-bx / 2, by / 2, 0.0))
    v4 = bm.verts.new((-tx / 2, -ty / 2, h))
    v5 = bm.verts.new((tx / 2, -ty / 2, h))
    v6 = bm.verts.new((tx / 2, ty / 2, h))
    v7 = bm.verts.new((-tx / 2, ty / 2, h))
    bm.faces.new((v0, v3, v2, v1))
    bm.faces.new((v4, v5, v6, v7))
    bm.faces.new((v0, v1, v5, v4))
    bm.faces.new((v1, v2, v6, v5))
    bm.faces.new((v2, v3, v7, v6))
    bm.faces.new((v3, v0, v4, v7))
    return _finalize_bm(bm, name, mat, parent=parent, loc=loc, rot=rot)


def add_cyl(name: str, r1: float, r2: float, depth: float, segs: int, loc, mat, parent=None, rot=(0.0, 0.0, 0.0), smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    return _finalize_bm(bm, name, mat, parent=parent, loc=loc, rot=rot, smooth=smooth)


def add_sphere(name: str, radius: float, segs: int, rings: int, loc, mat, parent=None, scale=(1.0, 1.0, 1.0), rot=(0.0, 0.0, 0.0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    if scale != (1.0, 1.0, 1.0):
        bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    return _finalize_bm(bm, name, mat, parent=parent, loc=loc, rot=rot, smooth=True)


def add_lofted_tube(name: str, stations, segs: int, mat, parent=None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), cap=True):
    """Build a smooth organic tapered tube along 3D stations: [(Vector(x,y,z), rx, ry), ...]."""
    bm = bmesh.new()
    rings = []
    n = len(stations)
    for idx, (pos, rx, ry) in enumerate(stations):
        p = Vector(pos)
        if idx == 0:
            tangent = (Vector(stations[1][0]) - p).normalized()
        elif idx == n - 1:
            tangent = (p - Vector(stations[n - 2][0])).normalized()
        else:
            tangent = (Vector(stations[idx + 1][0]) - Vector(stations[idx - 1][0])).normalized()
        if tangent.length < 1e-6:
            tangent = Vector((0.0, 0.0, 1.0))
        up_ref = Vector((0.0, 0.0, 1.0)) if abs(tangent.z) < 0.92 else Vector((1.0, 0.0, 0.0))
        side = tangent.cross(up_ref).normalized()
        ortho = side.cross(tangent).normalized()
        ring = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            v_pos = p + side * (math.cos(ang) * rx) + ortho * (math.sin(ang) * ry)
            ring.append(bm.verts.new(v_pos))
        rings.append(ring)

    for i in range(n - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segs):
            s_next = (s + 1) % segs
            bm.faces.new((r0[s], r0[s_next], r1[s_next], r1[s]))
    if cap and len(rings) >= 2:
        bm.faces.new(tuple(reversed(rings[0])))
        bm.faces.new(tuple(rings[-1]))
    return _finalize_bm(bm, name, mat, parent=parent, loc=loc, rot=rot, smooth=True)


def add_round_viking_shield(
    prefix: str,
    radius: float,
    thickness: float,
    mats: dict,
    parent=None,
    loc=(0.0, 0.0, 0.0),
    rot=(0.0, 0.0, 0.0),
):
    """Build a historically proportioned circular Viking plank shield with rawhide/iron rim,
    painted team-colored face, wood backing, and domed iron umbo boss."""
    grp = bpy.data.objects.new(prefix, None)
    bpy.context.scene.collection.objects.link(grp)
    if parent:
        grp.parent = parent
    grp.location = loc
    grp.rotation_euler = rot

    # Rim ring (leather/iron edge binding)
    add_cyl(
        f"{prefix}_Rim", radius, radius, thickness * 0.95, 20,
        (0.0, 0.0, 0.0), mats["leather_dark"], parent=grp,
        rot=(math.radians(90.0), 0.0, 0.0), smooth=True,
    )
    # Wood plank back face
    add_cyl(
        f"{prefix}_WoodBack", radius * 0.93, radius * 0.93, thickness * 0.65, 20,
        (0.0, thickness * 0.25, 0.0), mats["wood_shield"], parent=grp,
        rot=(math.radians(90.0), 0.0, 0.0), smooth=True,
    )
    # Team-colored painted front face
    add_cyl(
        f"{prefix}_TeamFace", radius * 0.92, radius * 0.92, thickness * 0.55, 20,
        (0.0, -thickness * 0.30, 0.0), mats["team_shield"], parent=grp,
        rot=(math.radians(90.0), 0.0, 0.0), smooth=True,
    )
    # Riveted cross-brace trim on front & central iron umbo boss
    add_box(f"{prefix}_Brace", (radius * 1.68, thickness * 0.28, 0.052), (0.0, -thickness * 0.58, 0.0), mats["iron_forged"], parent=grp)
    add_cyl(
        f"{prefix}_BossFlange", radius * 0.28, radius * 0.28, thickness * 0.50, 14,
        (0.0, -thickness * 0.62, 0.0), mats["iron_forged"], parent=grp,
        rot=(math.radians(90.0), 0.0, 0.0), smooth=True,
    )
    add_sphere(
        f"{prefix}_Umbo", radius * 0.20, 12, 8,
        (0.0, -thickness * 0.78, 0.0), mats["steel_blade"], parent=grp, scale=(1.0, 0.72, 1.0)
    )
    return grp
