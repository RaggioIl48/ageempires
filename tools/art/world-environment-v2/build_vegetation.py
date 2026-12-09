"""Generate 2:1 isometric volumetric vegetation library for Mountain Pass,
Temperate Forest, and Eurasian Steppe at px_scale = 2.0.

Saves editable source: art-pilots/world-environment-v2/source/vegetation_biomes.blend
Exports PNG + metadata to: tools/art/world-environment-v2/.work/vegetation/
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import common as C

ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
WORK_DIR = os.path.join(HERE, ".work", "vegetation")
SOURCE_BLEND = os.path.join(ROOT, "art-pilots/world-environment-v2/source/vegetation_biomes.blend")


def make_veg_materials():
    return {
        "bark_dark": C.make_object_pbr_material("BarkDark", (0.075, 0.048, 0.028), (0.125, 0.082, 0.048), roughness=0.90, noise_scale=12.0, bump_strength=0.35),
        "bark_birch": C.make_object_pbr_material("BarkBirch", (0.52, 0.50, 0.45), (0.14, 0.13, 0.12), roughness=0.76, noise_scale=16.0, bump_strength=0.22),
        "bark_steppe": C.make_object_pbr_material("BarkSteppe", (0.14, 0.10, 0.06), (0.21, 0.16, 0.10), roughness=0.88, noise_scale=11.0, bump_strength=0.32),
        "fir_needles": C.make_object_pbr_material("FirNeedles", (0.028, 0.078, 0.032), (0.055, 0.125, 0.052), roughness=0.82, noise_scale=14.0, bump_strength=0.28, z_blend_color=(0.14, 0.21, 0.15), z_blend_min=0.45, z_blend_max=0.92),
        "pine_needles": C.make_object_pbr_material("PineNeedles", (0.042, 0.105, 0.038), (0.082, 0.155, 0.055), roughness=0.80, noise_scale=14.0, bump_strength=0.28),
        "oak_foliage": C.make_object_pbr_material("OakFoliage", (0.045, 0.135, 0.032), (0.095, 0.210, 0.048), roughness=0.78, noise_scale=12.0, bump_strength=0.26, z_blend_color=(0.15, 0.24, 0.06), z_blend_min=0.35, z_blend_max=0.88),
        "beech_foliage": C.make_object_pbr_material("BeechFoliage", (0.075, 0.160, 0.035), (0.155, 0.245, 0.055), roughness=0.76, noise_scale=13.0, bump_strength=0.24),
        "birch_foliage": C.make_object_pbr_material("BirchFoliage", (0.115, 0.195, 0.042), (0.235, 0.275, 0.065), roughness=0.74, noise_scale=14.0, bump_strength=0.22),
        "bush_green": C.make_object_pbr_material("BushGreen", (0.052, 0.140, 0.036), (0.105, 0.205, 0.052), roughness=0.82, noise_scale=15.0, bump_strength=0.25),
        "berry_red": C.make_object_pbr_material("BerryRed", (0.48, 0.04, 0.05), (0.32, 0.02, 0.03), roughness=0.42, noise_scale=8.0, bump_strength=0.05),
        "heather_bloom": C.make_object_pbr_material("HeatherBloom", (0.08, 0.12, 0.05), (0.20, 0.12, 0.18), roughness=0.84, noise_scale=16.0, bump_strength=0.26),
        "steppe_elm": C.make_object_pbr_material("SteppeElm", (0.115, 0.145, 0.045), (0.205, 0.210, 0.068), roughness=0.82, noise_scale=13.0, bump_strength=0.25),
        "steppe_scrub": C.make_object_pbr_material("SteppeScrub", (0.155, 0.155, 0.072), (0.235, 0.210, 0.105), roughness=0.88, noise_scale=14.0, bump_strength=0.28),
        "feather_grass": C.make_object_pbr_material("FeatherGrass", (0.28, 0.24, 0.10), (0.46, 0.40, 0.20), roughness=0.80, noise_scale=16.0, bump_strength=0.20),
    }


def _add_tapered_limb(bm, p0, p1, r0, r1, segs=6):
    p0 = Vector(p0)
    p1 = Vector(p1)
    d = p1 - p0
    if d.length < 1e-4:
        return
    z_axis = d.normalized()
    up = Vector((1, 0, 0)) if abs(z_axis.z) > 0.9 else Vector((0, 0, 1))
    x_axis = up.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    ring0, ring1 = [], []
    for i in range(segs):
        a = (i / segs) * math.tau
        off = x_axis * math.cos(a) + y_axis * math.sin(a)
        ring0.append(bm.verts.new(p0 + off * r0))
        ring1.append(bm.verts.new(p1 + off * r1))
    for i in range(segs):
        inext = (i + 1) % segs
        bm.faces.new((ring0[i], ring0[inext], ring1[inext], ring1[i]))
    bm.faces.new(ring1)


def _add_foliage_cluster(name: str, loc, radius: float, scale_xyz, mat, seed: int):
    return C.make_icosphere_rock(
        name,
        radius=radius,
        scale_xyz=scale_xyz,
        loc=loc,
        rot=(0, 0, seed * 0.7),
        subdiv=2,
        seed=seed,
        roughness=0.34,
        flatten_bottom=False,
        mat=mat,
    )


def _build_conifer(name: str, height: float, radius: float, tiers: int, mat_bark, mat_leaf, seed: int, lean=0.0):
    rng = random.Random(seed)
    objs = []
    bm_t = bmesh.new()
    # Root flare + tapered trunk
    _add_tapered_limb(bm_t, (0, 0, 0), (lean * 0.4, lean * 0.2, height * 0.5), radius * 0.22, radius * 0.12, 7)
    _add_tapered_limb(bm_t, (lean * 0.4, lean * 0.2, height * 0.48), (lean, lean * 0.3, height * 0.94), radius * 0.12, 0.025, 6)
    objs.append(C.finalize_bmesh(bm_t, f"{name}_Trunk", mat=mat_bark))

    for t in range(tiers):
        frac = t / max(1, tiers - 1)
        z = height * (0.20 + frac * 0.74)
        tr = radius * (1.0 - frac * 0.78) * rng.uniform(0.92, 1.08)
        cx = lean * (0.20 + frac * 0.74)
        cy = lean * 0.3 * (0.20 + frac * 0.74)

        bm = bmesh.new()
        spokes = 10
        outer = []
        for s in range(spokes):
            a = (s / spokes) * math.tau + t * 0.45
            bough = tr * (1.15 if s % 2 == 0 else 0.72) * rng.uniform(0.88, 1.12)
            droop = -tr * 0.22 if s % 2 == 0 else -tr * 0.10
            outer.append(bm.verts.new((cx + math.cos(a) * bough, cy + math.sin(a) * bough, z + droop)))
        apex = bm.verts.new((cx + rng.uniform(-0.02, 0.02), cy + rng.uniform(-0.02, 0.02), z + tr * 0.65 + 0.08))
        bottom = bm.verts.new((cx, cy, z - tr * 0.15))
        for s in range(spokes):
            sn = (s + 1) % spokes
            bm.faces.new((outer[s], outer[sn], apex))
            bm.faces.new((outer[sn], outer[s], bottom))
        objs.append(C.finalize_bmesh(bm, f"{name}_Tier_{t}", mat=mat_leaf))
    return objs


def _build_broadleaf(name: str, height: float, crown_r: float, lobes: int, mat_bark, mat_leaf, seed: int, lean_x=0.0):
    rng = random.Random(seed)
    objs = []
    bm_t = bmesh.new()
    trunk_top = height * 0.48
    _add_tapered_limb(bm_t, (0, 0, 0), (lean_x * 0.4, 0.0, trunk_top), 0.11, 0.06, 7)
    # 3 primary structural branches
    for b in range(3):
        ba = (b / 3.0) * math.tau + rng.uniform(-0.3, 0.3)
        bp = (lean_x * 0.4 + math.cos(ba) * crown_r * 0.45, math.sin(ba) * crown_r * 0.45, trunk_top + height * 0.24)
        _add_tapered_limb(bm_t, (lean_x * 0.4, 0.0, trunk_top * 0.92), bp, 0.055, 0.024, 5)
    objs.append(C.finalize_bmesh(bm_t, f"{name}_Trunk", mat=mat_bark))

    for i in range(lobes):
        phi = math.acos(1.0 - 2.0 * (i + 0.5) / lobes) * 0.72
        theta = i * 2.39996 + rng.uniform(-0.25, 0.25)
        dist = crown_r * rng.uniform(0.35, 0.75)
        lx = lean_x + math.sin(phi) * math.cos(theta) * dist
        ly = math.sin(phi) * math.sin(theta) * dist
        lz = trunk_top + height * 0.28 + math.cos(phi) * (crown_r * 0.58) * rng.uniform(0.75, 1.15)
        lr = crown_r * rng.uniform(0.36, 0.52)
        objs.append(_add_foliage_cluster(f"{name}_Lobe_{i}", (lx, ly, lz), lr, (1.1, 1.0, 0.78), mat_leaf, seed * 29 + i))
    return objs


def _build_shrub(name: str, radius: float, height: float, mat_leaf, seed: int, berries_mat=None):
    rng = random.Random(seed)
    objs = []
    for i in range(5):
        a = (i / 5.0) * math.tau + rng.uniform(-0.2, 0.2)
        d = radius * (0.0 if i == 0 else rng.uniform(0.38, 0.62))
        r = radius * (0.58 if i == 0 else rng.uniform(0.38, 0.52))
        z = height * (0.55 if i == 0 else 0.40)
        objs.append(_add_foliage_cluster(f"{name}_Clump_{i}", (math.cos(a) * d, math.sin(a) * d, z), r, (1.1, 1.05, 0.75), mat_leaf, seed * 17 + i))
    if berries_mat is not None:
        for k in range(10):
            a = rng.uniform(0, math.tau)
            d = radius * rng.uniform(0.25, 0.75)
            bz = height * rng.uniform(0.45, 0.90)
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.032)
            b_obj = C.finalize_bmesh(bm, f"{name}_Berry_{k}", mat=berries_mat)
            b_obj.location = (math.cos(a) * d, math.sin(a) * d, bz)
            objs.append(b_obj)
    return objs


def _build_grass_plumes(name: str, radius: float, height: float, mat_leaf, seed: int):
    rng = random.Random(seed)
    objs = []
    for c in range(7):
        a = (c / 7.0) * math.tau + rng.uniform(-0.2, 0.2)
        d = radius * (0.1 if c == 0 else rng.uniform(0.35, 0.85))
        cx, cy = math.cos(a) * d, math.sin(a) * d
        bm = bmesh.new()
        blades = 6
        for b in range(blades):
            ba = (b / blades) * math.tau + rng.uniform(-0.2, 0.2)
            lean = rng.uniform(0.10, 0.24)
            bh = height * rng.uniform(0.70, 1.15)
            nx, ny = math.cos(ba), math.sin(ba)
            px, py = -ny * 0.018, nx * 0.018
            v0 = bm.verts.new((cx - px, cy - py, 0.0))
            v1 = bm.verts.new((cx + px, cy + py, 0.0))
            v2 = bm.verts.new((cx + nx * lean * 0.45 + px * 0.5, cy + ny * lean * 0.45 + py * 0.5, bh * 0.55))
            v3 = bm.verts.new((cx + nx * lean * 0.45 - px * 0.5, cy + ny * lean * 0.45 - py * 0.5, bh * 0.55))
            v4 = bm.verts.new((cx + nx * lean, cy + ny * lean, bh))
            bm.faces.new((v0, v1, v2, v3))
            bm.faces.new((v3, v2, v4))
        objs.append(C.finalize_bmesh(bm, f"{name}_Plume_{c}", mat=mat_leaf))
    return objs


def run_all():
    os.makedirs(WORK_DIR, exist_ok=True)
    specs = [
        # Mountain Pass vegetation
        ("alpine_fir_tall_0", "mountain", 1.0, lambda m: _build_conifer("alpine_fir_tall_0", 1.85, 0.42, 6, m["bark_dark"], m["fir_needles"], 101), (160, 260), 0.75),
        ("alpine_fir_tall_1", "mountain", 1.0, lambda m: _build_conifer("alpine_fir_tall_1", 1.65, 0.39, 5, m["bark_dark"], m["fir_needles"], 102, lean=0.05), (160, 240), 0.68),
        ("alpine_fir_med_0", "mountain", 1.0, lambda m: _build_conifer("alpine_fir_med_0", 1.25, 0.34, 4, m["bark_dark"], m["pine_needles"], 103), (144, 208), 0.50),
        ("alpine_pine_stunted_0", "mountain", 1.0, lambda m: _build_broadleaf("alpine_pine_stunted_0", 0.95, 0.36, 9, m["bark_dark"], m["pine_needles"], 104, lean_x=0.14), (144, 176), 0.35),
        ("alpine_heather_0", "mountain", 1.0, lambda m: _build_shrub("alpine_heather_0", 0.30, 0.24, m["heather_bloom"], 105), (128, 112), 0.08),
        ("alpine_heather_1", "mountain", 1.0, lambda m: _build_shrub("alpine_heather_1", 0.26, 0.20, m["heather_bloom"], 106), (128, 112), 0.08),
        # Temperate Forest vegetation
        ("oak_tall_0", "temperate", 1.0, lambda m: _build_broadleaf("oak_tall_0", 1.68, 0.56, 15, m["bark_dark"], m["oak_foliage"], 201), (192, 256), 0.72),
        ("oak_tall_1", "temperate", 1.0, lambda m: _build_broadleaf("oak_tall_1", 1.54, 0.52, 14, m["bark_dark"], m["oak_foliage"], 202, lean_x=-0.06), (192, 244), 0.68),
        ("beech_med_0", "temperate", 1.0, lambda m: _build_broadleaf("beech_med_0", 1.48, 0.44, 13, m["bark_dark"], m["beech_foliage"], 203), (176, 232), 0.64),
        ("birch_tall_0", "temperate", 1.0, lambda m: _build_broadleaf("birch_tall_0", 1.62, 0.42, 13, m["bark_birch"], m["birch_foliage"], 204, lean_x=0.05), (176, 248), 0.68),
        ("spruce_tall_0", "temperate", 1.0, lambda m: _build_conifer("spruce_tall_0", 1.78, 0.44, 6, m["bark_dark"], m["pine_needles"], 205), (160, 256), 0.72),
        ("forest_bush_0", "temperate", 1.0, lambda m: _build_shrub("forest_bush_0", 0.34, 0.30, m["bush_green"], 206), (128, 112), 0.10),
        ("berry_bush_0", "temperate", 1.0, lambda m: _build_shrub("berry_bush_0", 0.34, 0.30, m["bush_green"], 207, berries_mat=m["berry_red"]), (128, 112), 0.10),
        ("fern_cluster_0", "temperate", 1.0, lambda m: _build_grass_plumes("fern_cluster_0", 0.34, 0.28, m["bush_green"], 208), (128, 112), 0.08),
        # Eurasian Steppe vegetation
        ("steppe_elm_0", "steppe", 1.0, lambda m: _build_broadleaf("steppe_elm_0", 1.28, 0.46, 11, m["bark_steppe"], m["steppe_elm"], 301, lean_x=0.12), (176, 208), 0.52),
        ("steppe_elm_1", "steppe", 1.0, lambda m: _build_broadleaf("steppe_elm_1", 1.12, 0.40, 10, m["bark_steppe"], m["steppe_elm"], 302, lean_x=-0.10), (168, 192), 0.46),
        ("steppe_scrub_0", "steppe", 1.0, lambda m: _build_shrub("steppe_scrub_0", 0.32, 0.22, m["steppe_scrub"], 303), (128, 112), 0.08),
        ("steppe_scrub_1", "steppe", 1.0, lambda m: _build_shrub("steppe_scrub_1", 0.28, 0.18, m["steppe_scrub"], 304), (128, 112), 0.08),
        ("feather_grass_0", "steppe", 1.0, lambda m: _build_grass_plumes("feather_grass_0", 0.36, 0.34, m["feather_grass"], 305), (128, 112), 0.10),
        ("feather_grass_1", "steppe", 1.0, lambda m: _build_grass_plumes("feather_grass_1", 0.34, 0.30, m["feather_grass"], 306), (128, 112), 0.10),
    ]

    for asset_id, biome, tiles, builder, (rx, ry), tz in specs:
        C.reset_scene()
        info = C.setup_isometric_render(res_x=rx, res_y=ry, px_scale=2.0, target_z=tz, samples=22, biome=biome)
        mats = make_veg_materials()
        builder(mats)
        out_png = os.path.join(WORK_DIR, f"{asset_id}.png")
        C.render_to_file(out_png)
        C.save_meta(
            os.path.join(WORK_DIR, f"{asset_id}_meta.json"),
            info["ox"],
            info["oy"],
            tiles=tiles,
            extra={"biome": biome, "category": "vegetation", "elevLevels": 0, "anchorMode": "ground_center"},
        )
        print(f"Rendered vegetation {asset_id} -> {out_png}")

    # Save master source blend with all vegetation species arranged by biome
    C.reset_scene()
    C.setup_isometric_render(res_x=768, res_y=512, px_scale=1.1, target_z=0.5, samples=16, biome="temperate")
    mats = make_veg_materials()
    for idx, (asset_id, _, _, builder, _, _) in enumerate(specs):
        objs = builder(mats)
        col = idx % 7
        row = idx // 7
        for o in objs:
            o.location.x += col * 1.8 - 5.4
            o.location.y += -row * 1.8 + 1.8
    C.save_blend(SOURCE_BLEND)
    print(f"Saved source blend -> {SOURCE_BLEND}")


if __name__ == "__main__":
    run_all()
