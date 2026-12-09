"""Generate seamless 256x256 PBR ground materials for Mountain Pass, Temperate Forest,
and Eurasian Steppe, plus 2x isometric organic ground scatter decals.

Saves editable source: art-pilots/world-environment-v2/source/ground_materials.blend
Exports PNG + metadata to: tools/art/world-environment-v2/.work/materials/
"""

import math
import os
import random
import sys
import bpy
import bmesh

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import common as C

ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
WORK_DIR = os.path.join(HERE, ".work", "materials")
SOURCE_BLEND = os.path.join(ROOT, "art-pilots/world-environment-v2/source/ground_materials.blend")

# Calibrated linear RGB palettes (rendered with Standard view transform -> muted readable RTS ground)
MATERIAL_SPECS = [
    # --- Mountain Pass ---
    dict(id="alpine_grass_a", biome="mountain", col_a=(0.075, 0.135, 0.055), col_b=(0.125, 0.190, 0.075), col_accent=(0.175, 0.185, 0.095), noise_freq=2.6, detail=9.0, roughness=0.90, bump=0.32, vor_freq=7.0, vor_mix=0.25),
    dict(id="alpine_grass_b", biome="mountain", col_a=(0.090, 0.145, 0.060), col_b=(0.155, 0.175, 0.085), col_accent=(0.115, 0.110, 0.090), noise_freq=2.2, detail=8.0, roughness=0.92, bump=0.34, vor_freq=6.0, vor_mix=0.30),
    dict(id="slate_rock", biome="mountain", col_a=(0.130, 0.135, 0.140), col_b=(0.215, 0.215, 0.210), col_accent=(0.085, 0.090, 0.095), noise_freq=3.4, detail=10.0, roughness=0.84, bump=0.45, vor_freq=5.5, vor_mix=0.42),
    dict(id="mountain_path", biome="mountain", col_a=(0.200, 0.175, 0.135), col_b=(0.285, 0.250, 0.195), col_accent=(0.145, 0.135, 0.120), noise_freq=3.0, detail=9.0, roughness=0.90, bump=0.38, vor_freq=8.5, vor_mix=0.35),
    dict(id="valley_soil", biome="mountain", col_a=(0.095, 0.080, 0.055), col_b=(0.145, 0.125, 0.082), col_accent=(0.075, 0.120, 0.050), noise_freq=2.5, detail=8.5, roughness=0.92, bump=0.32, vor_freq=6.5, vor_mix=0.28),
    dict(id="alpine_frost_scree", biome="mountain", col_a=(0.190, 0.200, 0.210), col_b=(0.340, 0.355, 0.370), col_accent=(0.130, 0.135, 0.145), noise_freq=3.2, detail=9.5, roughness=0.78, bump=0.42, vor_freq=9.0, vor_mix=0.38),
    # --- Temperate Forest ---
    dict(id="meadow_grass_a", biome="temperate", col_a=(0.068, 0.155, 0.042), col_b=(0.118, 0.225, 0.058), col_accent=(0.165, 0.235, 0.072), noise_freq=2.4, detail=8.5, roughness=0.88, bump=0.30, vor_freq=7.5, vor_mix=0.22),
    dict(id="meadow_grass_b", biome="temperate", col_a=(0.082, 0.170, 0.048), col_b=(0.145, 0.215, 0.065), col_accent=(0.105, 0.145, 0.045), noise_freq=2.0, detail=8.0, roughness=0.90, bump=0.32, vor_freq=6.0, vor_mix=0.25),
    dict(id="forest_floor_a", biome="temperate", col_a=(0.062, 0.095, 0.032), col_b=(0.120, 0.095, 0.048), col_accent=(0.175, 0.105, 0.045), noise_freq=3.0, detail=9.5, roughness=0.94, bump=0.38, vor_freq=8.0, vor_mix=0.35),
    dict(id="forest_floor_b", biome="temperate", col_a=(0.052, 0.115, 0.038), col_b=(0.095, 0.145, 0.045), col_accent=(0.140, 0.095, 0.042), noise_freq=2.7, detail=9.0, roughness=0.93, bump=0.35, vor_freq=7.0, vor_mix=0.30),
    dict(id="dirt_path", biome="temperate", col_a=(0.185, 0.130, 0.078), col_b=(0.275, 0.200, 0.120), col_accent=(0.130, 0.095, 0.058), noise_freq=2.8, detail=9.0, roughness=0.91, bump=0.34, vor_freq=7.5, vor_mix=0.28),
    dict(id="mud_bank", biome="temperate", col_a=(0.115, 0.090, 0.060), col_b=(0.175, 0.140, 0.095), col_accent=(0.210, 0.185, 0.130), noise_freq=3.0, detail=8.0, roughness=0.68, bump=0.30, vor_freq=6.5, vor_mix=0.28),
    # --- Eurasian Steppe ---
    dict(id="steppe_grass_a", biome="steppe", col_a=(0.145, 0.155, 0.055), col_b=(0.245, 0.230, 0.088), col_accent=(0.280, 0.245, 0.115), noise_freq=2.3, detail=8.5, roughness=0.90, bump=0.32, vor_freq=7.0, vor_mix=0.28),
    dict(id="steppe_grass_b", biome="steppe", col_a=(0.165, 0.160, 0.062), col_b=(0.265, 0.220, 0.095), col_accent=(0.185, 0.135, 0.065), noise_freq=2.0, detail=8.0, roughness=0.92, bump=0.34, vor_freq=6.5, vor_mix=0.32),
    dict(id="dry_earth", biome="steppe", col_a=(0.225, 0.165, 0.095), col_b=(0.310, 0.235, 0.140), col_accent=(0.175, 0.130, 0.080), noise_freq=2.8, detail=9.0, roughness=0.92, bump=0.36, vor_freq=8.0, vor_mix=0.36),
    dict(id="worn_track", biome="steppe", col_a=(0.255, 0.195, 0.118), col_b=(0.345, 0.275, 0.175), col_accent=(0.195, 0.150, 0.095), noise_freq=3.2, detail=8.5, roughness=0.89, bump=0.30, vor_freq=9.0, vor_mix=0.25),
    dict(id="steppe_scree", biome="steppe", col_a=(0.215, 0.175, 0.125), col_b=(0.295, 0.245, 0.180), col_accent=(0.160, 0.130, 0.095), noise_freq=3.5, detail=9.5, roughness=0.86, bump=0.44, vor_freq=7.5, vor_mix=0.40),
]


def build_tile_plane(mat):
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1.0)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for loop in face.loops:
            u = (loop.vert.co.x + 1.0) * 0.5
            v = (loop.vert.co.y + 1.0) * 0.5
            loop[uv_layer].uv = (u, v)
    return C.finalize_bmesh(bm, "TilePlane", mat=mat)


def render_materials():
    os.makedirs(WORK_DIR, exist_ok=True)
    for spec in MATERIAL_SPECS:
        C.reset_scene()
        C.setup_topdown_tile_render(res=256, samples=20, biome=spec["biome"], transparent=False)
        mat = C.make_periodic_ground_material(
            name=f"Mat_{spec['id']}",
            col_a=spec["col_a"],
            col_b=spec["col_b"],
            col_accent=spec["col_accent"],
            noise_freq=spec["noise_freq"],
            detail=spec["detail"],
            roughness=spec["roughness"],
            bump_strength=spec["bump"],
            voronoi_freq=spec["vor_freq"],
            voronoi_mix=spec["vor_mix"],
        )
        build_tile_plane(mat)
        out_png = os.path.join(WORK_DIR, f"{spec['id']}.png")
        C.render_to_file(out_png)
        print(f"Rendered material {spec['id']} -> {out_png}")


def build_decal_fallen_leaves(seed=101):
    rng = random.Random(seed)
    mat_a = C.make_object_pbr_material("LeafAmber", (0.28, 0.12, 0.03), (0.18, 0.08, 0.02), roughness=0.82, bump_strength=0.1)
    mat_b = C.make_object_pbr_material("LeafGold", (0.34, 0.21, 0.04), (0.24, 0.14, 0.03), roughness=0.80, bump_strength=0.1)
    mat_c = C.make_object_pbr_material("LeafMoss", (0.12, 0.16, 0.04), (0.07, 0.11, 0.03), roughness=0.88, bump_strength=0.15)
    mats = [mat_a, mat_b, mat_c]
    objs = []
    for i in range(52):
        angle = rng.uniform(0, math.tau)
        dist = math.sqrt(rng.uniform(0.01, 0.44))
        x = math.cos(angle) * dist
        y = math.sin(angle) * dist
        bm = bmesh.new()
        l_len = rng.uniform(0.062, 0.115)
        l_wid = l_len * rng.uniform(0.50, 0.72)
        v0 = bm.verts.new((-l_len * 0.5, 0.0, 0.004))
        v1 = bm.verts.new((0.0, -l_wid * 0.5, 0.012))
        v2 = bm.verts.new((l_len * 0.5, 0.0, 0.005))
        v3 = bm.verts.new((0.0, l_wid * 0.5, 0.012))
        bm.faces.new((v0, v1, v2, v3))
        obj = C.finalize_bmesh(bm, f"Leaf_{i}", mat=mats[i % len(mats)])
        obj.location = (x, y, 0.0)
        obj.rotation_euler = (rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), rng.uniform(0, math.tau))
        objs.append(obj)
    return objs


def build_decal_wildflowers(seed=202):
    rng = random.Random(seed)
    stem_mat = C.make_object_pbr_material("FlowerGrass", (0.08, 0.19, 0.04), (0.13, 0.24, 0.06), roughness=0.85, bump_strength=0.1)
    petal_w = C.make_object_pbr_material("PetalWhite", (0.72, 0.70, 0.62), (0.55, 0.53, 0.46), roughness=0.70, bump_strength=0.05)
    petal_y = C.make_object_pbr_material("PetalYellow", (0.68, 0.48, 0.08), (0.52, 0.35, 0.05), roughness=0.70, bump_strength=0.05)
    objs = []
    for i in range(28):
        angle = rng.uniform(0, math.tau)
        dist = math.sqrt(rng.uniform(0.01, 0.38))
        x = math.cos(angle) * dist
        y = math.sin(angle) * dist
        # Small tuft of blades
        bm = bmesh.new()
        for b in range(3):
            ba = rng.uniform(0, math.tau)
            bx = math.cos(ba) * 0.025
            by = math.sin(ba) * 0.025
            h = rng.uniform(0.05, 0.11)
            v0 = bm.verts.new((0.0, -0.01, 0.0))
            v1 = bm.verts.new((0.0, 0.01, 0.0))
            v2 = bm.verts.new((bx, by, h))
            bm.faces.new((v0, v1, v2))
        tuft = C.finalize_bmesh(bm, f"Tuft_{i}", mat=stem_mat)
        tuft.location = (x, y, 0.0)
        objs.append(tuft)
        if i % 2 == 0:
            bm_f = bmesh.new()
            bmesh.ops.create_icosphere(bm_f, subdivisions=1, radius=rng.uniform(0.018, 0.028))
            fl = C.finalize_bmesh(bm_f, f"Flower_{i}", mat=petal_w if i % 4 == 0 else petal_y)
            fl.location = (x + rng.uniform(-0.02, 0.02), y + rng.uniform(-0.02, 0.02), rng.uniform(0.06, 0.10))
            fl.scale = (1.0, 1.0, 0.55)
            objs.append(fl)
    return objs


def build_decal_gravel_patch(seed=303):
    rng = random.Random(seed)
    mat_a = C.make_object_pbr_material("PebbleLight", (0.28, 0.26, 0.23), (0.19, 0.18, 0.16), roughness=0.84, bump_strength=0.25)
    mat_b = C.make_object_pbr_material("PebbleDark", (0.15, 0.14, 0.13), (0.10, 0.10, 0.09), roughness=0.86, bump_strength=0.25)
    objs = []
    for i in range(34):
        angle = rng.uniform(0, math.tau)
        dist = math.sqrt(rng.uniform(0.01, 0.42))
        x = math.cos(angle) * dist
        y = math.sin(angle) * dist
        r = rng.uniform(0.022, 0.058)
        obj = C.make_icosphere_rock(
            f"Gravel_{i}",
            radius=r,
            scale_xyz=(rng.uniform(0.9, 1.4), rng.uniform(0.7, 1.1), rng.uniform(0.35, 0.55)),
            loc=(x, y, r * 0.15),
            rot=(rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, math.tau)),
            subdiv=1,
            seed=seed + i,
            roughness=0.28,
            flatten_bottom=True,
            mat=mat_a if i % 2 == 0 else mat_b,
        )
        objs.append(obj)
    return objs


def build_decal_dry_cracks(seed=404):
    rng = random.Random(seed)
    mat_crust = C.make_object_pbr_material("DryCrust", (0.31, 0.24, 0.14), (0.22, 0.16, 0.09), roughness=0.92, bump_strength=0.25)
    mat_scrub = C.make_object_pbr_material("DryGrassBlade", (0.26, 0.22, 0.08), (0.19, 0.16, 0.06), roughness=0.88, bump_strength=0.1)
    objs = []
    for i in range(18):
        angle = rng.uniform(0, math.tau)
        dist = math.sqrt(rng.uniform(0.02, 0.38))
        x = math.cos(angle) * dist
        y = math.sin(angle) * dist
        bm = bmesh.new()
        sides = rng.randint(4, 6)
        rad = rng.uniform(0.05, 0.10)
        verts = []
        for k in range(sides):
            ka = (k / sides) * math.tau + rng.uniform(-0.2, 0.2)
            kr = rad * rng.uniform(0.7, 1.15)
            verts.append(bm.verts.new((math.cos(ka) * kr, math.sin(ka) * kr, 0.008)))
        bm.faces.new(verts)
        bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
        obj = C.finalize_bmesh(bm, f"Crust_{i}", mat=mat_crust)
        obj.location = (x, y, 0.0)
        objs.append(obj)
    for i in range(14):
        angle = rng.uniform(0, math.tau)
        dist = math.sqrt(rng.uniform(0.02, 0.36))
        bm = bmesh.new()
        for b in range(4):
            ba = rng.uniform(0, math.tau)
            bx = math.cos(ba) * 0.04
            by = math.sin(ba) * 0.04
            v0 = bm.verts.new((0.0, -0.008, 0.0))
            v1 = bm.verts.new((0.0, 0.008, 0.0))
            v2 = bm.verts.new((bx, by, rng.uniform(0.06, 0.12)))
            bm.faces.new((v0, v1, v2))
        tuft = C.finalize_bmesh(bm, f"DryTuft_{i}", mat=mat_scrub)
        tuft.location = (math.cos(angle) * dist, math.sin(angle) * dist, 0.0)
        objs.append(tuft)
    return objs


def render_decals_and_save_source():
    decal_specs = [
        ("decal_fallen_leaves", "temperate", build_decal_fallen_leaves),
        ("decal_wildflowers", "temperate", build_decal_wildflowers),
        ("decal_gravel_patch", "mountain", build_decal_gravel_patch),
        ("decal_dry_cracks", "steppe", build_decal_dry_cracks),
    ]
    for name, biome, builder in decal_specs:
        C.reset_scene()
        info = C.setup_isometric_render(res_x=192, res_y=128, px_scale=2.0, target_z=0.0, samples=22, biome=biome)
        builder()
        out_png = os.path.join(WORK_DIR, f"{name}.png")
        C.render_to_file(out_png)
        C.save_meta(
            os.path.join(WORK_DIR, f"{name}_meta.json"),
            info["ox"],
            info["oy"],
            tiles=1.0,
            extra={"biome": biome, "category": "decal", "elevLevels": 0, "anchorMode": "ground_center"},
        )
        print(f"Rendered decal {name} -> {out_png}")

    # Build a clean showcase blend file with all 17 seamless materials arranged on preview tiles
    C.reset_scene()
    C.setup_isometric_render(res_x=512, res_y=384, px_scale=1.5, samples=16, biome="temperate")
    for idx, spec in enumerate(MATERIAL_SPECS):
        col = idx % 6
        row = idx // 6
        mat = C.make_periodic_ground_material(
            name=f"Mat_{spec['id']}",
            col_a=spec["col_a"],
            col_b=spec["col_b"],
            col_accent=spec["col_accent"],
            noise_freq=spec["noise_freq"],
            detail=spec["detail"],
            roughness=spec["roughness"],
            bump_strength=spec["bump"],
            voronoi_freq=spec["vor_freq"],
            voronoi_mix=spec["vor_mix"],
        )
        obj = build_tile_plane(mat)
        obj.name = f"Preview_{spec['id']}"
        obj.scale = (0.48, 0.48, 1.0)
        obj.location = (col * 1.15 - 2.8, -row * 1.15 + 1.1, 0.0)
    C.save_blend(SOURCE_BLEND)
    print(f"Saved source blend -> {SOURCE_BLEND}")


if __name__ == "__main__":
    render_materials()
    render_decals_and_save_source()
