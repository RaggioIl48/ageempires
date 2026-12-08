"""Shared Blender 5.2 isometric rendering, lighting, PBR materials, and mesh helpers
for the Classroom Empires Roman civilization visual overhaul pilot.

Projection parity:
  In client/src/view.ts & tools/art/raster.mjs:
    px = (u - v) * 32
    py = (u + v) * 16 - h * HEIGHT_PX
    HEIGHT_PX = 32 * sqrt(2) * cos(30 deg) ~= 39.1918358845

  Mapping Blender world coordinates (X, Y, Z) to game tile space (u, v, h) via:
    u = X,  v = -Y,  h = Z
  with camera rotation_euler = (radians(60), 0, radians(45)), ORTHO,
  sensor_fit = 'HORIZONTAL', ortho_scale = res_x / (32 * sqrt(2) * px_scale),
  and camera positioned along view_dir from (0, 0, target_z) matches the game's
  exact 2:1 isometric projection and lighting direction.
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
    samples: int = 48,
):
    """Configure Cycles CPU, Standard view transform, exact 2:1 ortho camera, and Roman daylight."""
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

    # World azure-sky fill (warm key + cool sky shadow contrast)
    world = bpy.data.worlds.new("RomanDaylight")
    scene.world = world
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.52, 0.68, 0.90, 1.0)
        bg.inputs["Strength"].default_value = 0.44

    # Camera: local -Z points along (-sin45*sin60, cos45*sin60, -cos60)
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
    # Verify exact match with rotation_euler = (radians(60), 0, radians(45))
    cam_obj.location = Vector((0.0, 0.0, target_z)) + cam_dir_to_cam * dist
    cam_obj.rotation_euler = Euler((math.radians(60.0), 0.0, math.radians(45.0)), "XYZ")
    scene.camera = cam_obj

    # Key Sun: upper-left in isometric screen space (aligned with raster.mjs LIGHT [-0.35, 0.55, 0.9] in u,v,h -> X=-0.35, Y=-0.55, Z=0.9)
    key_data = bpy.data.lights.new("KeySun", type="SUN")
    key_data.energy = 2.55
    key_data.color = (1.0, 0.93, 0.82)
    key_data.angle = math.radians(3.5)
    key_obj = bpy.data.objects.new("KeySun", key_data)
    scene.collection.objects.link(key_obj)
    key_vec = Vector((-0.35, -0.55, 0.90)).normalized()
    key_obj.rotation_euler = key_vec.to_track_quat("Z", "Y").to_euler()

    # Subtle back-right warm rim light for crisp RTS silhouette separation
    rim_data = bpy.data.lights.new("RimSun", type="SUN")
    rim_data.energy = 0.65
    rim_data.color = (1.0, 0.94, 0.84)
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
    is_team: bool = False,
):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    c1 = (base_color[0], base_color[1], base_color[2], 1.0)
    if noise_scale > 0.0 and (noise_strength > 0.0 or bump_strength > 0.0):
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
            bump.inputs["Distance"].default_value = 0.04
            nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    else:
        bsdf.inputs["Base Color"].default_value = c1

    if is_team:
        mat["is_team"] = True
    return mat


def create_roman_materials():
    """Create procedural PBR Roman material palette."""
    mats = {
        "travertine": _new_pbr_mat(
            "RomanTravertine", (0.72, 0.63, 0.49),
            roughness=0.76, noise_scale=8.5, noise_strength=0.22, bump_strength=0.16
        ),
        "travertine_warm": _new_pbr_mat(
            "RomanTravertineWarm", (0.64, 0.55, 0.41),
            roughness=0.80, noise_scale=9.5, noise_strength=0.24, bump_strength=0.18
        ),
        "marble": _new_pbr_mat(
            "RomanMarble", (0.83, 0.79, 0.72),
            roughness=0.38, noise_scale=5.0, noise_strength=0.12, bump_strength=0.05
        ),
        "terracotta": _new_pbr_mat(
            "RomanTerracotta", (0.50, 0.16, 0.08),
            roughness=0.68, noise_scale=12.0, noise_strength=0.26, bump_strength=0.18
        ),
        "terracotta_ridge": _new_pbr_mat(
            "RomanTerracottaRidge", (0.58, 0.21, 0.10),
            roughness=0.60, noise_scale=10.0, noise_strength=0.18, bump_strength=0.12
        ),
        "dark_stone": _new_pbr_mat(
            "RomanDarkStone", (0.34, 0.31, 0.28),
            roughness=0.84, noise_scale=11.0, noise_strength=0.26, bump_strength=0.18
        ),
        "courtyard_gravel": _new_pbr_mat(
            "RomanCourtyardGravel", (0.52, 0.46, 0.37),
            roughness=0.90, noise_scale=18.0, noise_strength=0.22, bump_strength=0.20
        ),
        "wood_oak": _new_pbr_mat(
            "RomanOak", (0.36, 0.22, 0.12),
            roughness=0.74, noise_scale=14.0, noise_strength=0.24, bump_strength=0.14
        ),
        "wood_spear": _new_pbr_mat(
            "RomanSpearWood", (0.32, 0.19, 0.10),
            roughness=0.62, noise_scale=16.0, noise_strength=0.18, bump_strength=0.08
        ),
        "leather": _new_pbr_mat(
            "RomanLeather", (0.28, 0.15, 0.08),
            roughness=0.56, noise_scale=16.0, noise_strength=0.14, bump_strength=0.08
        ),
        "steel": _new_pbr_mat(
            "RomanSteel", (0.76, 0.78, 0.81),
            metallic=0.78, roughness=0.36, noise_scale=18.0, noise_strength=0.08, bump_strength=0.03
        ),
        "steel_dark": _new_pbr_mat(
            "RomanSteelDark", (0.50, 0.52, 0.56),
            metallic=0.76, roughness=0.40
        ),
        "bronze_gold": _new_pbr_mat(
            "RomanBronzeGold", (0.84, 0.63, 0.25),
            metallic=0.80, roughness=0.34, noise_scale=16.0, noise_strength=0.08, bump_strength=0.03
        ),
        "skin": _new_pbr_mat(
            "RomanSkin", (0.80, 0.58, 0.44),
            roughness=0.60
        ),
        "hair_dark": _new_pbr_mat(
            "RomanHair", (0.16, 0.11, 0.08),
            roughness=0.78
        ),
        "dark_interior": _new_pbr_mat(
            "RomanDarkInterior", (0.09, 0.07, 0.06),
            roughness=0.95
        ),
        "tympanum_red": _new_pbr_mat(
            "RomanTympanumRed", (0.50, 0.13, 0.10),
            roughness=0.70
        ),
        "iron_dark": _new_pbr_mat(
            "RomanIron", (0.22, 0.22, 0.24),
            metallic=0.82, roughness=0.42
        ),
        "team_fabric": _new_pbr_mat(
            "RomanTeamFabric", (0.85, 0.85, 0.85),
            roughness=0.76, is_team=True
        ),
        "team_shield": _new_pbr_mat(
            "RomanTeamShield", (0.87, 0.87, 0.87),
            roughness=0.52, is_team=True
        ),
        "team_crest": _new_pbr_mat(
            "RomanTeamCrest", (0.90, 0.90, 0.90),
            roughness=0.68, is_team=True
        ),
    }
    return mats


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


def render_beauty_and_mask(scene, beauty_path: str, mask_path: str, mask_samples: int = 12):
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
    """Create an axis-aligned box centered at loc (or shifted if size is 3-tuple)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES")
    return _finalize_bm(bm, name, mat, parent=parent, loc=loc, rot=rot)


def add_tapered_box(name: str, bx: float, by: float, tx: float, ty: float, h: float, loc, mat, parent=None, rot=(0.0, 0.0, 0.0)):
    """Create a tapered plinth / frustum centered in X/Y with base at local Z=0 and top at Z=h."""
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


def add_gable_prism(name: str, width_x: float, len_y: float, height_z: float, loc, mat, parent=None, rot=(0.0, 0.0, 0.0)):
    """Triangular prism with ridge running along Y (base at Z=0, ridge at Z=height_z)."""
    bm = bmesh.new()
    hx = width_x / 2.0
    hy = len_y / 2.0
    v0 = bm.verts.new((-hx, -hy, 0.0))
    v1 = bm.verts.new((hx, -hy, 0.0))
    v2 = bm.verts.new((hx, hy, 0.0))
    v3 = bm.verts.new((-hx, hy, 0.0))
    r0 = bm.verts.new((0.0, -hy, height_z))
    r1 = bm.verts.new((0.0, hy, height_z))
    bm.faces.new((v0, v3, v2, v1))
    bm.faces.new((v0, v1, r0))
    bm.faces.new((v3, r1, v2))
    bm.faces.new((v0, r0, r1, v3))
    bm.faces.new((v1, v2, r1, r0))
    return _finalize_bm(bm, name, mat, parent=parent, loc=loc, rot=rot)


def add_pyramid_roof(name: str, base_x: float, base_y: float, height_z: float, loc, mat, parent=None):
    bm = bmesh.new()
    hx = base_x / 2.0
    hy = base_y / 2.0
    v0 = bm.verts.new((-hx, -hy, 0.0))
    v1 = bm.verts.new((hx, -hy, 0.0))
    v2 = bm.verts.new((hx, hy, 0.0))
    v3 = bm.verts.new((-hx, hy, 0.0))
    tip = bm.verts.new((0.0, 0.0, height_z))
    bm.faces.new((v0, v3, v2, v1))
    bm.faces.new((v0, v1, tip))
    bm.faces.new((v1, v2, tip))
    bm.faces.new((v2, v3, tip))
    bm.faces.new((v3, v0, tip))
    return _finalize_bm(bm, name, mat, parent=parent, loc=loc)


def add_terracotta_gable_roof(
    prefix: str,
    width_x: float,
    len_y: float,
    height_z: float,
    loc,
    mats: dict,
    parent=None,
    rot_z: float = 0.0,
    rib_step: float = 0.095,
):
    """Build a sculpted Roman terracotta gable roof with base slabs, ribbed imbrex rows, and ridge cap."""
    root = bpy.data.objects.new(f"{prefix}_Root", None)
    bpy.context.scene.collection.objects.link(root)
    if parent:
        root.parent = parent
    root.location = loc
    root.rotation_euler = (0.0, 0.0, rot_z)

    hx = width_x / 2.0
    slope_len = math.hypot(hx, height_z)
    slope_ang = math.atan2(height_z, hx)
    slab_t = 0.055

    # Two pitched roof slopes
    for side in (-1, 1):
        cx = side * hx * 0.5
        cz = height_z * 0.5
        add_box(
            f"{prefix}_Slope_{side}",
            (slope_len + 0.04, len_y, slab_t),
            (cx, 0.0, cz),
            mats["terracotta"],
            parent=root,
            rot=(0.0, side * slope_ang, 0.0),
        )

    # Half-cylinder terracotta imbrex ribs running down both slopes
    n_ribs = max(4, int(len_y / rib_step))
    for i in range(n_ribs):
        ry = -len_y * 0.46 + (i / max(1, n_ribs - 1)) * (len_y * 0.92)
        for side in (-1, 1):
            cx = side * hx * 0.5
            cz = height_z * 0.5 + 0.025
            add_cyl(
                f"{prefix}_Rib_{side}_{i}",
                0.022, 0.022, slope_len, 6,
                (cx, ry, cz),
                mats["terracotta_ridge"],
                parent=root,
                rot=(0.0, math.pi / 2.0 + side * slope_ang, 0.0),
                smooth=False,
            )

    # Central ridge beam tile
    add_cyl(
        f"{prefix}_RidgeCap",
        0.042, 0.042, len_y + 0.03, 8,
        (0.0, 0.0, height_z + 0.03),
        mats["terracotta_ridge"],
        parent=root,
        rot=(math.pi / 2.0, 0.0, 0.0),
        smooth=False,
    )
    return root


def add_roman_column(prefix: str, radius: float, height: float, loc, mats: dict, parent=None):
    """Classical column with Attic stepped base, tapered shaft, and gilded Corinthian capital."""
    col = bpy.data.objects.new(prefix, None)
    bpy.context.scene.collection.objects.link(col)
    if parent:
        col.parent = parent
    col.location = loc

    base_h = radius * 1.15
    cap_h = radius * 1.45
    shaft_h = max(0.05, height - base_h - cap_h)

    add_box(f"{prefix}_Plinth", (radius * 2.9, radius * 2.9, base_h * 0.55), (0, 0, base_h * 0.275), mats["travertine"], parent=col)
    add_cyl(f"{prefix}_Torus", radius * 1.25, radius * 1.05, base_h * 0.45, 12, (0, 0, base_h * 0.775), mats["marble"], parent=col)
    add_cyl(f"{prefix}_Shaft", radius, radius * 0.88, shaft_h, 14, (0, 0, base_h + shaft_h * 0.5), mats["marble"], parent=col)
    add_cyl(f"{prefix}_CapBell", radius * 0.88, radius * 1.32, cap_h * 0.68, 12, (0, 0, base_h + shaft_h + cap_h * 0.34), mats["bronze_gold"], parent=col)
    add_box(f"{prefix}_Abacus", (radius * 2.8, radius * 2.8, cap_h * 0.32), (0, 0, base_h + shaft_h + cap_h * 0.84), mats["marble"], parent=col)
    return col


def add_arched_wall_segment(
    prefix: str,
    width: float,
    thickness: float,
    height: float,
    arch_w: float,
    arch_h: float,
    loc,
    mat_wall,
    mat_arch_trim=None,
    mat_interior=None,
    parent=None,
    rot_z: float = 0.0,
):
    """Build a solid stone wall panel with a true arched opening and recessed dark interior."""
    grp = bpy.data.objects.new(prefix, None)
    bpy.context.scene.collection.objects.link(grp)
    if parent:
        grp.parent = parent
    grp.location = loc
    grp.rotation_euler = (0.0, 0.0, rot_z)

    pillar_w = max(0.04, (width - arch_w) * 0.5)
    spring_z = max(0.05, arch_h - arch_w * 0.5)
    # Left & right piers
    for side in (-1, 1):
        add_box(
            f"{prefix}_Pier_{side}",
            (pillar_w, thickness, height),
            (side * (arch_w * 0.5 + pillar_w * 0.5), 0.0, height * 0.5),
            mat_wall,
            parent=grp,
        )
    # Spandrel lintel above arch crown
    top_h = max(0.04, height - arch_h)
    add_box(
        f"{prefix}_Lintel",
        (arch_w + 0.02, thickness, top_h),
        (0.0, 0.0, arch_h + top_h * 0.5),
        mat_wall,
        parent=grp,
    )
    # Arch voussoir blocks bridging spring_z -> arch_h (contained cleanly inside lintel height)
    r_in = arch_w * 0.5
    n_seg = 9
    trim = mat_arch_trim or mat_wall
    for i in range(n_seg):
        a0 = math.pi * (i / n_seg)
        a1 = math.pi * ((i + 1) / n_seg)
        am = 0.5 * (a0 + a1)
        r_mid = r_in + 0.032
        cx = math.cos(am) * r_mid
        cz = spring_z + math.sin(am) * r_mid
        seg_len = (a1 - a0) * r_mid + 0.015
        add_box(
            f"{prefix}_Voussoir_{i}",
            (seg_len, thickness * 1.04, 0.06),
            (cx, 0.0, cz),
            trim,
            parent=grp,
            rot=(0.0, -(am - math.pi * 0.5), 0.0),
        )
    if mat_interior:
        add_box(
            f"{prefix}_Backdrop",
            (arch_w * 0.94, thickness * 0.25, spring_z + r_in * 0.65),
            (0.0, thickness * 0.22, (spring_z + r_in * 0.65) * 0.5),
            mat_interior,
            parent=grp,
        )
    return grp


def add_vexillum(prefix: str, loc, pole_h: float, banner_w: float, banner_h: float, mats: dict, parent=None, rot_z: float = 0.0):
    """Roman vexillum standard: bronze/wood staff, crossbar, finial spear/eagle, and team-colored banner."""
    grp = bpy.data.objects.new(prefix, None)
    bpy.context.scene.collection.objects.link(grp)
    if parent:
        grp.parent = parent
    grp.location = loc
    grp.rotation_euler = (0.0, 0.0, rot_z)

    add_cyl(f"{prefix}_Pole", 0.022, 0.018, pole_h, 8, (0, 0, pole_h * 0.5), mats["bronze_gold"], parent=grp)
    top_z = pole_h - 0.14
    add_cyl(f"{prefix}_Crossbar", 0.015, 0.015, banner_w * 1.18, 8, (0, 0, top_z), mats["bronze_gold"], parent=grp, rot=(0, math.pi / 2, 0))
    add_sphere(f"{prefix}_Finial", 0.042, 8, 6, (0, 0, pole_h + 0.03), mats["bronze_gold"], parent=grp, scale=(1.0, 1.0, 1.45))

    # Clean watertight extruded wavy banner cloth hanging cleanly in front of pole
    bm = bmesh.new()
    nx, nz = 4, 6
    half_t = 0.011
    front = []
    back = []
    for iz in range(nz + 1):
        fz = iz / nz
        z = top_z - fz * banner_h
        wave = -0.028 - math.sin(fz * math.pi * 1.3) * 0.018
        rf = []
        rb = []
        for ix in range(nx + 1):
            fx = ix / nx - 0.5
            x = fx * banner_w
            rf.append(bm.verts.new((x, wave - half_t, z)))
            rb.append(bm.verts.new((x, wave + half_t, z)))
        front.append(rf)
        back.append(rb)
    for iz in range(nz):
        for ix in range(nx):
            bm.faces.new((front[iz][ix], front[iz][ix + 1], front[iz + 1][ix + 1], front[iz + 1][ix]))
            bm.faces.new((back[iz][ix], back[iz + 1][ix], back[iz + 1][ix + 1], back[iz][ix + 1]))
    for ix in range(nx):
        bm.faces.new((front[0][ix], back[0][ix], back[0][ix + 1], front[0][ix + 1]))
        bm.faces.new((front[nz][ix], front[nz][ix + 1], back[nz][ix + 1], back[nz][ix]))
    for iz in range(nz):
        bm.faces.new((front[iz][0], front[iz + 1][0], back[iz + 1][0], back[iz][0]))
        bm.faces.new((front[iz][nx], back[iz][nx], back[iz + 1][nx], front[iz + 1][nx]))
    _finalize_bm(bm, f"{prefix}_Cloth", mats["team_fabric"], parent=grp, smooth=True)
    # Gold fringe strip at bottom
    add_box(f"{prefix}_Fringe", (banner_w, 0.028, 0.035), (0, -0.028, top_z - banner_h), mats["bronze_gold"], parent=grp)
    return grp


def add_aquila(prefix: str, loc, scale: float, mats: dict, parent=None, rot_z: float = 0.0):
    """Sculpted golden Roman Aquila eagle with spread wings."""
    grp = bpy.data.objects.new(prefix, None)
    bpy.context.scene.collection.objects.link(grp)
    if parent:
        grp.parent = parent
    grp.location = loc
    grp.rotation_euler = (0.0, 0.0, rot_z)

    add_box(f"{prefix}_Pedestal", (0.14 * scale, 0.14 * scale, 0.06 * scale), (0, 0, 0.03 * scale), mats["bronze_gold"], parent=grp)
    add_sphere(f"{prefix}_Body", 0.075 * scale, 10, 8, (0, 0, 0.13 * scale), mats["bronze_gold"], parent=grp, scale=(0.8, 0.9, 1.35))
    add_sphere(f"{prefix}_Head", 0.042 * scale, 8, 6, (0, -0.02 * scale, 0.24 * scale), mats["bronze_gold"], parent=grp)
    for side in (-1, 1):
        add_box(
            f"{prefix}_Wing_{side}",
            (0.22 * scale, 0.032 * scale, 0.10 * scale),
            (side * 0.13 * scale, 0.01 * scale, 0.18 * scale),
            mats["bronze_gold"],
            parent=grp,
            rot=(0.0, -side * math.radians(26.0), 0.0),
        )
    return grp


def add_curved_shield(
    prefix: str,
    width: float,
    height: float,
    curve_radius: float,
    thickness: float,
    mats: dict,
    parent=None,
    loc=(0.0, 0.0, 0.0),
    rot=(0.0, 0.0, 0.0),
    oval: bool = False,
):
    """Create a curved Roman shield (rectangular scutum or oval veteran shield) with brass rim and umbo."""
    grp = bpy.data.objects.new(prefix, None)
    bpy.context.scene.collection.objects.link(grp)
    if parent:
        grp.parent = parent
    grp.location = loc
    grp.rotation_euler = rot

    nx, nz = 8, 6
    arc_span = width / curve_radius

    def make_panel(name, w_scale, h_scale, r_off, thick, mat, is_oval):
        bm = bmesh.new()
        grid_f = []
        grid_b = []
        for iz in range(nz + 1):
            fz = (iz / nz) * 2.0 - 1.0  # -1..1
            z = fz * (height * h_scale * 0.5)
            row_span = arc_span * w_scale
            if is_oval:
                row_span *= math.sqrt(max(0.15, 1.0 - 0.85 * fz * fz))
            rf = []
            rb = []
            for ix in range(nx + 1):
                fx = (ix / nx) * 2.0 - 1.0
                ang = fx * (row_span * 0.5)
                sx = math.sin(ang)
                cy = math.cos(ang)
                rf.append(bm.verts.new((sx * (curve_radius + r_off), -(cy * (curve_radius + r_off) - curve_radius) - thick * 0.5, z)))
                rb.append(bm.verts.new((sx * (curve_radius + r_off), -(cy * (curve_radius + r_off) - curve_radius) + thick * 0.5, z)))
            grid_f.append(rf)
            grid_b.append(rb)
        for iz in range(nz):
            for ix in range(nx):
                bm.faces.new((grid_f[iz][ix], grid_f[iz][ix + 1], grid_f[iz + 1][ix + 1], grid_f[iz + 1][ix]))
                bm.faces.new((grid_b[iz][ix], grid_b[iz + 1][ix], grid_b[iz + 1][ix + 1], grid_b[iz][ix + 1]))
        for ix in range(nx):
            bm.faces.new((grid_f[0][ix], grid_b[0][ix], grid_b[0][ix + 1], grid_f[0][ix + 1]))
            bm.faces.new((grid_f[nz][ix], grid_f[nz][ix + 1], grid_b[nz][ix + 1], grid_b[nz][ix]))
        for iz in range(nz):
            bm.faces.new((grid_f[iz][0], grid_f[iz + 1][0], grid_b[iz + 1][0], grid_b[iz][0]))
            bm.faces.new((grid_f[iz][nx], grid_b[iz][nx], grid_b[iz + 1][nx], grid_f[iz + 1][nx]))
        return _finalize_bm(bm, name, mat, parent=grp, smooth=True)

    # Outer brass frame slightly wider/taller behind front face
    make_panel(f"{prefix}_Rim", 1.04, 1.04, -0.008, thickness * 0.9, mats["bronze_gold"], oval)
    # Team-colored front face
    make_panel(f"{prefix}_Face", 0.91, 0.92, 0.006, thickness * 0.75, mats["team_shield"], oval)
    # Central bronze umbo boss + spine/wings
    add_sphere(f"{prefix}_Umbo", min(width, height) * 0.16, 12, 8, (0.0, -0.03, 0.0), mats["bronze_gold"], parent=grp, scale=(1.0, 0.65, 1.0))
    add_box(f"{prefix}_BossBar", (width * 0.14, 0.028, height * 0.66), (0.0, -0.015, 0.0), mats["bronze_gold"], parent=grp)
    return grp
