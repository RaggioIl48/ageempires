"""Shared Blender 5.2 isometric & PBR terrain rendering utilities for
Classroom Empires — World Environment 2.0.

Projection & elevation parity with client/src/view.ts and shared/terrain.ts:
  px = (u - v) * 32
  py = (u + v) * 16 - h * ELEV_PX
  TILE_W = 64, TILE_H = 32, ELEV_PX = 22
  HEIGHT_PX = 32 * sqrt(2) * cos(30 deg) ~= 39.1918358845
  ELEV_Z = ELEV_PX / HEIGHT_PX ~= 0.5613414038 Blender Z units per logical level.

Mapping Blender world coordinates (X, Y, Z) to game space (u, v, h):
  u = X,  v = -Y,  h = Z / ELEV_Z
With ortho camera rotation_euler = (radians(60), 0, radians(45)),
sensor_fit = 'HORIZONTAL', ortho_scale = res_x / (32 * sqrt(2) * px_scale).
"""

import json
import math
import os
import random
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

TILE_W = 64.0
TILE_H = 32.0
ELEV_PX = 22.0
HEIGHT_PX = 32.0 * math.sqrt(2.0) * math.cos(math.pi / 6.0)
ROOT_PX_PER_UNIT = 32.0 * math.sqrt(2.0)
ELEV_Z = ELEV_PX / HEIGHT_PX  # ~0.5613414038 Blender units per logical level

KEY_SUN_VEC = Vector((-0.35, -0.55, 0.90)).normalized()
RIM_SUN_VEC = Vector((0.55, 0.48, 0.55)).normalized()

BIOME_LIGHTING = {
    "mountain": {
        "sky_color": (0.48, 0.66, 0.92, 1.0),
        "sky_strength": 0.46,
        "sun_color": (1.0, 0.94, 0.85),
        "sun_energy": 2.65,
        "rim_color": (0.86, 0.92, 1.0),
        "rim_energy": 0.60,
    },
    "temperate": {
        "sky_color": (0.52, 0.69, 0.88, 1.0),
        "sky_strength": 0.45,
        "sun_color": (1.0, 0.93, 0.80),
        "sun_energy": 2.55,
        "rim_color": (1.0, 0.94, 0.84),
        "rim_energy": 0.62,
    },
    "steppe": {
        "sky_color": (0.58, 0.70, 0.86, 1.0),
        "sky_strength": 0.44,
        "sun_color": (1.0, 0.91, 0.76),
        "sun_energy": 2.75,
        "rim_color": (1.0, 0.90, 0.78),
        "rim_energy": 0.65,
    },
}


def reset_scene():
    """Clear scene objects, meshes, materials, cameras, and worlds."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _configure_cycles(scene, res_x: int, res_y: int, samples: int, transparent: bool):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 1
    scene.cycles.transparent_max_bounces = 4

    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = transparent
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    scene.render.image_settings.color_depth = "8"

    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0


def _setup_world_and_lights(scene, biome: str = "temperate", sun_angle_deg: float = 4.0):
    cfg = BIOME_LIGHTING.get(biome, BIOME_LIGHTING["temperate"])
    world = bpy.data.worlds.new(f"World_{biome}")
    scene.world = world
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = cfg["sky_color"]
        bg.inputs["Strength"].default_value = cfg["sky_strength"]

    key_data = bpy.data.lights.new("KeySun", type="SUN")
    key_data.energy = cfg["sun_energy"]
    key_data.color = cfg["sun_color"]
    key_data.angle = math.radians(sun_angle_deg)
    key_obj = bpy.data.objects.new("KeySun", key_data)
    scene.collection.objects.link(key_obj)
    key_obj.rotation_euler = KEY_SUN_VEC.to_track_quat("Z", "Y").to_euler()

    rim_data = bpy.data.lights.new("RimSun", type="SUN")
    rim_data.energy = cfg["rim_energy"]
    rim_data.color = cfg["rim_color"]
    rim_data.angle = math.radians(12.0)
    rim_obj = bpy.data.objects.new("RimSun", rim_data)
    scene.collection.objects.link(rim_obj)
    rim_obj.rotation_euler = RIM_SUN_VEC.to_track_quat("Z", "Y").to_euler()


def setup_isometric_render(
    res_x: int,
    res_y: int,
    px_scale: float = 2.0,
    target_z: float = 0.0,
    samples: int = 24,
    biome: str = "temperate",
    target_xy=(0.0, 0.0),
):
    """Configure exact 2:1 orthographic isometric camera matching Classroom Empires."""
    scene = bpy.context.scene
    _configure_cycles(scene, res_x, res_y, samples, transparent=True)
    _setup_world_and_lights(scene, biome=biome)

    cam_data = bpy.data.cameras.new("IsoCam")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.ortho_scale = res_x / (ROOT_PX_PER_UNIT * px_scale)
    cam_data.clip_start = 0.1
    cam_data.clip_end = 100.0

    cam_obj = bpy.data.objects.new("IsoCam", cam_data)
    scene.collection.objects.link(cam_obj)
    dist = 28.0
    elev = math.radians(30.0)
    azim = math.radians(45.0)
    cam_dir = Vector((
        math.cos(elev) * math.sin(azim),
        -math.cos(elev) * math.cos(azim),
        math.sin(elev),
    ))
    cam_obj.location = Vector((target_xy[0], target_xy[1], target_z)) + cam_dir * dist
    cam_obj.rotation_euler = Euler((math.radians(60.0), 0.0, math.radians(45.0)), "XYZ")
    scene.camera = cam_obj

    ox = res_x / 2.0
    oy = res_y / 2.0 + target_z * HEIGHT_PX * px_scale
    return {
        "scene": scene,
        "camera": cam_obj,
        "ox": ox,
        "oy": oy,
        "px_scale": px_scale,
    }


def setup_topdown_tile_render(res: int = 256, samples: int = 24, biome: str = "temperate", transparent: bool = False):
    """Configure orthographic top-down camera covering [-1, 1] x [-1, 1] for seamless tiles."""
    scene = bpy.context.scene
    _configure_cycles(scene, res, res, samples, transparent=transparent)
    _setup_world_and_lights(scene, biome=biome, sun_angle_deg=6.0)

    cam_data = bpy.data.cameras.new("TopCam")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.ortho_scale = 2.0
    cam_data.clip_start = 0.1
    cam_data.clip_end = 50.0

    cam_obj = bpy.data.objects.new("TopCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, 0.0, 12.0)
    cam_obj.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    scene.camera = cam_obj
    return {"scene": scene, "camera": cam_obj, "ox": res / 2.0, "oy": res / 2.0}


def build_4d_torus_coords(nt, scale: float = 1.0):
    """Build 4D periodic torus coordinates (Vector=(cosU, sinU, cosV), W=sinV) from UV
    so any 4D Noise/Voronoi texture tiles seamlessly at u=0..1, v=0..1."""
    uv = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(uv.outputs["UV"], sep.inputs["Vector"])

    tau = 2.0 * math.pi

    def trig_pair(axis_out):
        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = tau
        nt.links.new(axis_out, mul.inputs[0])

        c = nt.nodes.new("ShaderNodeMath")
        c.operation = "COSINE"
        nt.links.new(mul.outputs["Value"], c.inputs[0])

        s = nt.nodes.new("ShaderNodeMath")
        s.operation = "SINE"
        nt.links.new(mul.outputs["Value"], s.inputs[0])

        mc = nt.nodes.new("ShaderNodeMath")
        mc.operation = "MULTIPLY"
        mc.inputs[1].default_value = scale
        nt.links.new(c.outputs["Value"], mc.inputs[0])

        ms = nt.nodes.new("ShaderNodeMath")
        ms.operation = "MULTIPLY"
        ms.inputs[1].default_value = scale
        nt.links.new(s.outputs["Value"], ms.inputs[0])
        return mc.outputs["Value"], ms.outputs["Value"]

    cu, su = trig_pair(sep.outputs["X"])
    cv, sv = trig_pair(sep.outputs["Y"])

    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(cu, comb.inputs["X"])
    nt.links.new(su, comb.inputs["Y"])
    nt.links.new(cv, comb.inputs["Z"])
    return comb.outputs["Vector"], sv


def make_periodic_ground_material(
    name: str,
    col_a,
    col_b,
    col_accent=None,
    noise_freq: float = 2.2,
    detail: float = 8.0,
    roughness: float = 0.88,
    bump_strength: float = 0.28,
    voronoi_freq: float = 0.0,
    voronoi_mix: float = 0.0,
):
    """Create a 100% seamless tileable PBR ground material using 4D torus mapping."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    vec4, w4 = build_4d_torus_coords(nt, scale=1.0)

    noise1 = nt.nodes.new("ShaderNodeTexNoise")
    noise1.noise_dimensions = "4D"
    noise1.inputs["Scale"].default_value = noise_freq
    noise1.inputs["Detail"].default_value = detail
    noise1.inputs["Roughness"].default_value = 0.62
    nt.links.new(vec4, noise1.inputs["Vector"])
    nt.links.new(w4, noise1.inputs["W"])

    mix1 = nt.nodes.new("ShaderNodeMix")
    mix1.data_type = "RGBA"
    mix1.inputs["A"].default_value = (*col_a, 1.0)
    mix1.inputs["B"].default_value = (*col_b, 1.0)
    nt.links.new(noise1.outputs["Fac"], mix1.inputs["Factor"])

    color_out = mix1.outputs["Result"]
    height_out = noise1.outputs["Fac"]

    if col_accent is not None or voronoi_freq > 0.0:
        v_freq = voronoi_freq if voronoi_freq > 0.0 else noise_freq * 2.4
        vor = nt.nodes.new("ShaderNodeTexVoronoi")
        vor.voronoi_dimensions = "4D"
        vor.feature = "DISTANCE_TO_EDGE" if voronoi_mix >= 0.34 else "F1"
        vor.inputs["Scale"].default_value = v_freq
        nt.links.new(vec4, vor.inputs["Vector"])
        nt.links.new(w4, vor.inputs["W"])

        if col_accent is not None:
            ramp = nt.nodes.new("ShaderNodeValToRGB")
            if vor.feature == "DISTANCE_TO_EDGE":
                ramp.color_ramp.elements[0].position = 0.02
                ramp.color_ramp.elements[0].color = (1, 1, 1, 1)
                ramp.color_ramp.elements[1].position = 0.22
                ramp.color_ramp.elements[1].color = (0, 0, 0, 1)
            else:
                ramp.color_ramp.elements[0].position = 0.35
                ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
                ramp.color_ramp.elements[1].position = 0.72
                ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
            nt.links.new(vor.outputs["Distance"], ramp.inputs["Fac"])

            mix2 = nt.nodes.new("ShaderNodeMix")
            mix2.data_type = "RGBA"
            nt.links.new(color_out, mix2.inputs["A"])
            mix2.inputs["B"].default_value = (*col_accent, 1.0)
            fac_mul = nt.nodes.new("ShaderNodeMath")
            fac_mul.operation = "MULTIPLY"
            fac_mul.inputs[1].default_value = voronoi_mix if voronoi_mix > 0.0 else 0.45
            nt.links.new(ramp.outputs["Color"], fac_mul.inputs[0])
            nt.links.new(fac_mul.outputs["Value"], mix2.inputs["Factor"])
            color_out = mix2.outputs["Result"]

        h_mix = nt.nodes.new("ShaderNodeMath")
        h_mix.operation = "ADD"
        nt.links.new(noise1.outputs["Fac"], h_mix.inputs[0])
        h_mul = nt.nodes.new("ShaderNodeMath")
        h_mul.operation = "MULTIPLY"
        h_mul.inputs[1].default_value = 0.35 if vor.feature == "DISTANCE_TO_EDGE" else 0.25
        nt.links.new(vor.outputs["Distance"], h_mul.inputs[0])
        nt.links.new(h_mul.outputs["Value"], h_mix.inputs[1])
        height_out = h_mix.outputs["Value"]

    nt.links.new(color_out, bsdf.inputs["Base Color"])

    if bump_strength > 0.0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.06
        nt.links.new(height_out, bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def make_object_pbr_material(
    name: str,
    col_a,
    col_b,
    roughness: float = 0.82,
    noise_scale: float = 6.0,
    bump_strength: float = 0.25,
    metallic: float = 0.0,
    detail: float = 7.0,
    z_blend_color=None,
    z_blend_min: float = 0.2,
    z_blend_max: float = 0.8,
):
    """3D object-space PBR material with optional upward-facing normal blend (snow/moss)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = detail
    noise.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["A"].default_value = (*col_a, 1.0)
    mix.inputs["B"].default_value = (*col_b, 1.0)
    nt.links.new(noise.outputs["Fac"], mix.inputs["Factor"])
    color_out = mix.outputs["Result"]

    if z_blend_color is not None:
        geom = nt.nodes.new("ShaderNodeNewGeometry")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(geom.outputs["Normal"], sep.inputs["Vector"])

        add_n = nt.nodes.new("ShaderNodeMath")
        add_n.operation = "ADD"
        nt.links.new(sep.outputs["Z"], add_n.inputs[0])
        n_off = nt.nodes.new("ShaderNodeMath")
        n_off.operation = "MULTIPLY"
        n_off.inputs[1].default_value = 0.28
        nt.links.new(noise.outputs["Fac"], n_off.inputs[0])
        nt.links.new(n_off.outputs["Value"], add_n.inputs[1])

        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = max(0.0, min(0.95, z_blend_min))
        ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
        ramp.color_ramp.elements[1].position = max(0.05, min(1.0, z_blend_max))
        ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
        nt.links.new(add_n.outputs["Value"], ramp.inputs["Fac"])

        mix_z = nt.nodes.new("ShaderNodeMix")
        mix_z.data_type = "RGBA"
        nt.links.new(color_out, mix_z.inputs["A"])
        mix_z.inputs["B"].default_value = (*z_blend_color, 1.0)
        nt.links.new(ramp.outputs["Color"], mix_z.inputs["Factor"])
        color_out = mix_z.outputs["Result"]

    nt.links.new(color_out, bsdf.inputs["Base Color"])

    if bump_strength > 0.0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.04
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def finalize_bmesh(bm, name: str, mat=None, parent=None, smooth: bool = False):
    """Convert bmesh to Blender object, link to scene, and free bmesh."""
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    return obj


def make_icosphere_rock(
    name: str,
    radius: float,
    scale_xyz=(1.0, 1.0, 0.75),
    loc=(0.0, 0.0, 0.0),
    rot=(0.0, 0.0, 0.0),
    subdiv: int = 2,
    seed: int = 1,
    roughness: float = 0.24,
    flatten_bottom: bool = True,
    mat=None,
    parent=None,
):
    """Build a crisp faceted/craggy rock mesh with deterministic displacement."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    # Deterministic harmonic displacement for natural rock planes
    phases = [(rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)) for _ in range(3)]
    for v in bm.verts:
        nx, ny, nz = v.co.normalized()
        disp = 0.0
        for idx, (px, py, pz) in enumerate(phases):
            freq = 1.8 + idx * 1.45
            disp += math.sin(nx * freq + px) * math.cos(ny * freq + py) * math.sin(nz * freq + pz) * (roughness / (idx + 1))
        factor = 1.0 + disp
        v.co.x *= factor * scale_xyz[0]
        v.co.y *= factor * scale_xyz[1]
        v.co.z *= factor * scale_xyz[2]
        if flatten_bottom and v.co.z < -radius * scale_xyz[2] * 0.25:
            v.co.z = -radius * scale_xyz[2] * 0.25 + (v.co.z + radius * scale_xyz[2] * 0.25) * 0.2

    obj = finalize_bmesh(bm, name, mat=mat, parent=parent, smooth=False)
    obj.location = loc
    obj.rotation_euler = rot
    return obj


def set_collection_visibility(objs, visible: bool):
    for obj in objs:
        obj.hide_render = not visible
        obj.hide_viewport = not visible


def render_to_file(filepath: str):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.context.scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)


def save_meta(filepath: str, ox: float, oy: float, tiles: float, extra=None):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    data = {"ox": ox, "oy": oy, "tiles": tiles}
    if extra:
        data.update(extra)
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


def save_blend(filepath: str):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=filepath)
