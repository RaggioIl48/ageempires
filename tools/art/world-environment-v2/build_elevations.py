"""Generate 2:1 isometric elevation kit (cliffs, plateau rims, walkable ramps,
mountain peaks, and biome boulders) at px_scale = 2.0 with exact ELEV_Z parity.

Saves editable source: art-pilots/world-environment-v2/source/elevations_kit.blend
Exports PNG + metadata to: tools/art/world-environment-v2/.work/elevations/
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
WORK_DIR = os.path.join(HERE, ".work", "elevations")
SOURCE_BLEND = os.path.join(ROOT, "art-pilots/world-environment-v2/source/elevations_kit.blend")


def make_rock_materials():
    return {
        "mountain_cliff": C.make_object_pbr_material(
            "MountainCliffRock",
            (0.115, 0.120, 0.128),
            (0.210, 0.215, 0.222),
            roughness=0.86,
            noise_scale=7.5,
            bump_strength=0.38,
            z_blend_color=(0.145, 0.175, 0.080),
            z_blend_min=0.58,
            z_blend_max=0.92,
        ),
        "mountain_peak": C.make_object_pbr_material(
            "MountainPeakRock",
            (0.105, 0.110, 0.118),
            (0.195, 0.200, 0.208),
            roughness=0.84,
            noise_scale=6.5,
            bump_strength=0.42,
            z_blend_color=(0.74, 0.78, 0.82),  # Crisp alpine snow-dusted ridges
            z_blend_min=0.38,
            z_blend_max=0.72,
        ),
        "temperate_cliff": C.make_object_pbr_material(
            "TemperateCliffRock",
            (0.135, 0.130, 0.115),
            (0.225, 0.215, 0.190),
            roughness=0.88,
            noise_scale=7.0,
            bump_strength=0.35,
            z_blend_color=(0.082, 0.165, 0.048),  # Mossy meadow turf lip
            z_blend_min=0.52,
            z_blend_max=0.86,
        ),
        "steppe_cliff": C.make_object_pbr_material(
            "SteppeCliffRock",
            (0.210, 0.155, 0.100),
            (0.320, 0.245, 0.160),
            roughness=0.86,
            noise_scale=6.8,
            bump_strength=0.35,
            z_blend_color=(0.205, 0.190, 0.075),  # Dry golden steppe grass top
            z_blend_min=0.56,
            z_blend_max=0.88,
        ),
        "ramp_tread": C.make_object_pbr_material(
            "RampTread",
            (0.210, 0.178, 0.130),
            (0.285, 0.245, 0.185),
            roughness=0.90,
            noise_scale=9.0,
            bump_strength=0.32,
        ),
        "rim_turf_mountain": C.make_object_pbr_material(
            "RimTurfMountain",
            (0.085, 0.145, 0.058),
            (0.140, 0.180, 0.082),
            roughness=0.92,
            noise_scale=8.0,
            bump_strength=0.28,
        ),
        "rim_turf_temperate": C.make_object_pbr_material(
            "RimTurfTemperate",
            (0.070, 0.165, 0.045),
            (0.130, 0.225, 0.062),
            roughness=0.90,
            noise_scale=8.0,
            bump_strength=0.26,
        ),
    }


def _build_cliff_grid(name: str, height_levels: int, mode: str, mat, seed: int = 1):
    """Build a sculpted rocky cliff / prow / inner-corner along tile edges.
    Blender coords: u = X in [-0.5, 0.5], v = -Y in [-0.5, 0.5].
    SE edge is X = +0.5, SW edge is Y = -0.5.
    """
    rng = random.Random(seed)
    H = height_levels * C.ELEV_Z
    bm = bmesh.new()

    nu = 20
    nv = 10
    grid = []

    for j in range(nv + 1):
        tj = j / nv  # 0 = top plateau lip, 1 = bottom base
        row = []
        for i in range(nu + 1):
            ti = i / nu
            strata = math.sin(tj * math.pi * 4.0 + ti * 3.0) * 0.016
            jitter = math.sin(ti * 19.0 + seed) * 0.022 + math.cos(tj * 13.0 + ti * 9.0) * 0.018 + strata
            if mode == "se":
                # Runs along v in [-0.5, 0.5] (Y from 0.5 to -0.5), cliff faces +X (SE)
                y = 0.5 - ti
                x_base = 0.20 + tj * 0.30
                x = x_base + (jitter if 0 < i < nu and 0 < j < nv else 0.0)
                z = H * (1.0 - tj ** 1.25) + (rng.uniform(-0.018, 0.018) if 0 < j < nv else 0.0)
            elif mode == "sw":
                # Runs along u in [-0.5, 0.5] (X from -0.5 to 0.5), cliff faces -Y (SW)
                x = -0.5 + ti
                y_base = -0.20 - tj * 0.30
                y = y_base - (jitter if 0 < i < nu and 0 < j < nv else 0.0)
                z = H * (1.0 - tj ** 1.25) + (rng.uniform(-0.018, 0.018) if 0 < j < nv else 0.0)
            elif mode == "prow":
                # Convex outer corner wrapping SE (+X) and SW (-Y)
                ang = (ti - 0.5) * math.pi * 0.5 - math.pi * 0.25  # -pi/2 to 0 -> +X to -Y
                r_top = 0.22
                r_bot = 0.48
                r = r_top + tj * (r_bot - r_top) + (jitter if 0 < j < nv else 0.0)
                x = -0.10 + math.cos(ang) * r
                y = 0.10 + math.sin(ang) * r
                z = H * (1.0 - tj ** 1.25)
            else:  # "inner" concave ravine corner wrapping from (-0.5, -0.2) to (0.2, 0.5)
                ang = ti * math.pi * 0.5
                r_top = 0.72
                r_bot = 0.42
                r = r_top - tj * (r_top - r_bot) + (jitter if 0 < j < nv else 0.0)
                x = -0.50 + math.cos(ang) * r
                y = 0.50 - math.sin(ang) * r
                z = H * (1.0 - tj ** 1.25)

            row.append(bm.verts.new((x, y, max(0.0, z))))
        grid.append(row)

    for j in range(nv):
        for i in range(nu):
            bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))

    obj = C.finalize_bmesh(bm, name, mat=mat, smooth=True)
    objs = [obj]

    # Add 2-3 small talus scree stones along the base for grounded transition
    for k in range(3):
        t = 0.2 + k * 0.3 + rng.uniform(-0.08, 0.08)
        if mode == "se":
            loc = (0.46, 0.5 - t, 0.04)
        elif mode == "sw":
            loc = (-0.5 + t, -0.46, 0.04)
        elif mode == "prow":
            loc = (0.28 - k * 0.18, -0.12 - k * 0.14, 0.04)
        else:
            loc = (-0.18 + k * 0.12, 0.18 - k * 0.12, 0.04)
        objs.append(
            C.make_icosphere_rock(
                f"{name}_Talus_{k}",
                radius=rng.uniform(0.055, 0.095),
                scale_xyz=(1.2, 0.9, 0.55),
                loc=loc,
                rot=(0.0, 0.0, rng.uniform(0, math.tau)),
                subdiv=1,
                seed=seed * 17 + k,
                mat=mat,
            )
        )
    return objs


def _build_plateau_rim(name: str, mode: str, mat, seed: int = 1):
    """Overhanging turf/stone plateau edge lip seated at Z = ELEV_Z."""
    rng = random.Random(seed)
    bm = bmesh.new()
    nu = 10
    top_v = []
    lip_v = []
    under_v = []
    H = C.ELEV_Z
    for i in range(nu + 1):
        t = i / nu
        wobble = math.sin(t * 12.0 + seed) * 0.025
        if mode == "se":
            y = 0.5 - t
            top_v.append(bm.verts.new((0.12, y, H + 0.01)))
            lip_v.append(bm.verts.new((0.30 + wobble, y, H + 0.025)))
            under_v.append(bm.verts.new((0.22 + wobble * 0.5, y, H - 0.10)))
        else:
            x = -0.5 + t
            top_v.append(bm.verts.new((x, -0.12, H + 0.01)))
            lip_v.append(bm.verts.new((x, -0.30 - wobble, H + 0.025)))
            under_v.append(bm.verts.new((x, -0.22 - wobble * 0.5, H - 0.10)))
    for i in range(nu):
        bm.faces.new((top_v[i], top_v[i + 1], lip_v[i + 1], lip_v[i]))
        bm.faces.new((lip_v[i], lip_v[i + 1], under_v[i + 1], under_v[i]))
    return [C.finalize_bmesh(bm, name, mat=mat, smooth=False)]


def _build_ramp(name: str, mode: str, rock_mat, tread_mat, seed: int = 1):
    """Walkable terraced ramp rising from Z = 0 to Z = ELEV_Z across 1 tile."""
    objs = []
    steps = 5
    H = C.ELEV_Z
    for s in range(steps):
        f0 = s / steps
        f1 = (s + 1) / steps
        z0 = f0 * H
        z1 = f1 * H
        bm = bmesh.new()
        if mode == "se":
            # Ascends from +X (low) to -X (high)
            x0 = 0.48 - f0 * 0.96
            x1 = 0.48 - f1 * 0.96
            v0 = bm.verts.new((x0, -0.34, z0))
            v1 = bm.verts.new((x0, 0.34, z0))
            v2 = bm.verts.new((x1, 0.34, z1))
            v3 = bm.verts.new((x1, -0.34, z1))
        else:
            # Ascends from -Y (low) to +Y (high)
            y0 = -0.48 + f0 * 0.96
            y1 = -0.48 + f1 * 0.96
            v0 = bm.verts.new((-0.34, y0, z0))
            v1 = bm.verts.new((0.34, y0, z0))
            v2 = bm.verts.new((0.34, y1, z1))
            v3 = bm.verts.new((-0.34, y1, z1))
        f = bm.faces.new((v0, v1, v2, v3))
        bmesh.ops.extrude_face_region(bm, geom=[f])
        # Push extruded bottom down to z=0
        for v in bm.verts:
            if v.co.z < z0 - 0.001 or len(v.link_faces) <= 3:
                pass
        objs.append(C.finalize_bmesh(bm, f"{name}_Step_{s}", mat=tread_mat))

    # Flanking low guide stones to clearly distinguish ramp from cliff
    for k, side in enumerate([-0.38, 0.38]):
        for m in range(3):
            prog = 0.2 + m * 0.3
            z = prog * H
            loc = (0.45 - prog * 0.9, side, z) if mode == "se" else (side, -0.45 + prog * 0.9, z)
            objs.append(
                C.make_icosphere_rock(
                    f"{name}_Curb_{k}_{m}",
                    radius=0.075,
                    scale_xyz=(1.1, 1.0, 0.7),
                    loc=loc,
                    subdiv=1,
                    seed=seed * 31 + k * 7 + m,
                    mat=rock_mat,
                )
            )
    return objs


def _build_peak(name: str, style: str, mat, seed: int = 1):
    """Multi-ridged impassable mountain peak (2x2 footprint)."""
    rng = random.Random(seed)
    objs = []
    if style == "alpine":
        spire_specs = [
            ((0.0, 0.0, 0.0), 0.76, rng.uniform(1.85, 2.25), 11),
            ((-0.42, 0.22, 0.0), 0.50, rng.uniform(1.15, 1.45), 9),
            ((0.40, -0.20, 0.0), 0.46, rng.uniform(0.95, 1.25), 9),
            ((-0.18, -0.35, 0.0), 0.40, rng.uniform(0.75, 0.95), 8),
        ]
    elif style == "temperate":
        spire_specs = [
            ((0.0, 0.0, 0.0), 0.78, 1.35, 10),
            ((0.36, 0.25, 0.0), 0.48, 0.85, 8),
        ]
    else:  # steppe crag / mesa outcrop
        spire_specs = [
            ((0.0, 0.0, 0.0), 0.80, 1.05, 10),
            ((-0.38, -0.25, 0.0), 0.50, 0.72, 8),
        ]

    for idx, (loc, rad, height, segs) in enumerate(spire_specs):
        bm = bmesh.new()
        rings = 7
        ring_verts = []
        for r_i in range(rings):
            t = r_i / (rings - 1)
            cur_r = rad * (1.0 - t * 0.88)
            cur_z = height * (t ** 0.92)
            row = []
            for s in range(segs):
                ang = (s / segs) * math.tau + idx * 0.4
                ridge = 1.0 + 0.26 * math.sin(s * 2.5 + seed + idx) + rng.uniform(-0.12, 0.14)
                if style == "steppe" and r_i == rings - 1:
                    cur_r = rad * 0.42  # Flatter weathered mesa crown
                vx = loc[0] + math.cos(ang) * cur_r * ridge
                vy = loc[1] + math.sin(ang) * cur_r * ridge
                vz = cur_z + (rng.uniform(-0.06, 0.08) if 0 < r_i < rings - 1 else 0.0)
                row.append(bm.verts.new((vx, vy, max(0.0, vz))))
            ring_verts.append(row)

        for r_i in range(rings - 1):
            for s in range(segs):
                sn = (s + 1) % segs
                bm.faces.new((ring_verts[r_i][s], ring_verts[r_i][sn], ring_verts[r_i + 1][sn], ring_verts[r_i + 1][s]))
        # Cap summit
        top_center = bm.verts.new((loc[0] + rng.uniform(-0.06, 0.06), loc[1] + rng.uniform(-0.06, 0.06), height * (1.02 if style != "steppe" else 0.98)))
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((ring_verts[-1][s], ring_verts[-1][sn], top_center))

        objs.append(C.finalize_bmesh(bm, f"{name}_Spire_{idx}", mat=mat, smooth=False))

    # Grounding talus rocks around base
    for k in range(5):
        ang = (k / 5.0) * math.tau + rng.uniform(-0.25, 0.25)
        dist = rng.uniform(0.52, 0.78)
        objs.append(
            C.make_icosphere_rock(
                f"{name}_Base_{k}",
                radius=rng.uniform(0.14, 0.24),
                scale_xyz=(1.2, 0.95, 0.65),
                loc=(math.cos(ang) * dist, math.sin(ang) * dist, 0.08),
                rot=(0, 0, rng.uniform(0, math.tau)),
                subdiv=1,
                seed=seed * 41 + k,
                mat=mat,
            )
        )
    return objs


def _build_boulder_cluster(name: str, mat, seed: int = 1):
    rng = random.Random(seed)
    objs = []
    specs = [
        ((0.0, 0.0, 0.14), 0.24, (1.15, 0.92, 0.72)),
        ((0.20, -0.14, 0.09), 0.15, (1.1, 1.0, 0.65)),
        ((-0.18, 0.12, 0.08), 0.13, (0.95, 1.15, 0.60)),
    ]
    for idx, (loc, rad, sc) in enumerate(specs):
        objs.append(
            C.make_icosphere_rock(
                f"{name}_Rock_{idx}",
                radius=rad,
                scale_xyz=sc,
                loc=loc,
                rot=(rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), rng.uniform(0, math.tau)),
                subdiv=2 if idx == 0 else 1,
                seed=seed * 19 + idx,
                roughness=0.28,
                mat=mat,
            )
        )
    return objs


def run_all():
    os.makedirs(WORK_DIR, exist_ok=True)
    specs = [
        # Cliffs & plateaus (px_scale=2.0)
        ("cliff_se_1", "mountain", "elevation", 1.0, 1, lambda m: _build_cliff_grid("cliff_se_1", 1, "se", m["mountain_cliff"], 11), (160, 144), 0.35),
        ("cliff_sw_1", "mountain", "elevation", 1.0, 1, lambda m: _build_cliff_grid("cliff_sw_1", 1, "sw", m["mountain_cliff"], 12), (160, 144), 0.35),
        ("cliff_prow_1", "mountain", "elevation", 1.0, 1, lambda m: _build_cliff_grid("cliff_prow_1", 1, "prow", m["mountain_cliff"], 13), (168, 152), 0.35),
        ("cliff_inner_1", "mountain", "elevation", 1.0, 1, lambda m: _build_cliff_grid("cliff_inner_1", 1, "inner", m["mountain_cliff"], 14), (168, 152), 0.35),
        ("cliff_pass_tall", "mountain", "elevation", 1.0, 2, lambda m: _build_cliff_grid("cliff_pass_tall", 2, "se", m["mountain_cliff"], 15), (176, 196), 0.55),
        ("cliff_temp_se_1", "temperate", "elevation", 1.0, 1, lambda m: _build_cliff_grid("cliff_temp_se_1", 1, "se", m["temperate_cliff"], 21), (160, 144), 0.35),
        ("cliff_temp_sw_1", "temperate", "elevation", 1.0, 1, lambda m: _build_cliff_grid("cliff_temp_sw_1", 1, "sw", m["temperate_cliff"], 22), (160, 144), 0.35),
        ("cliff_steppe_se_1", "steppe", "elevation", 1.0, 1, lambda m: _build_cliff_grid("cliff_steppe_se_1", 1, "se", m["steppe_cliff"], 31), (160, 144), 0.35),
        ("cliff_steppe_sw_1", "steppe", "elevation", 1.0, 1, lambda m: _build_cliff_grid("cliff_steppe_sw_1", 1, "sw", m["steppe_cliff"], 32), (160, 144), 0.35),
        ("plateau_rim_se", "mountain", "elevation", 1.0, 1, lambda m: _build_plateau_rim("plateau_rim_se", "se", m["rim_turf_mountain"], 41), (160, 128), 0.50),
        ("plateau_rim_sw", "mountain", "elevation", 1.0, 1, lambda m: _build_plateau_rim("plateau_rim_sw", "sw", m["rim_turf_mountain"], 42), (160, 128), 0.50),
        ("ramp_se", "mountain", "elevation", 1.0, 1, lambda m: _build_ramp("ramp_se", "se", m["mountain_cliff"], m["ramp_tread"], 51), (168, 144), 0.30),
        ("ramp_sw", "mountain", "elevation", 1.0, 1, lambda m: _build_ramp("ramp_sw", "sw", m["mountain_cliff"], m["ramp_tread"], 52), (168, 144), 0.30),
        # Peaks (2x2 footprint)
        ("peak_alpine_0", "mountain", "peak", 2.0, 3, lambda m: _build_peak("peak_alpine_0", "alpine", m["mountain_peak"], 61), (288, 288), 0.90),
        ("peak_alpine_1", "mountain", "peak", 2.0, 3, lambda m: _build_peak("peak_alpine_1", "alpine", m["mountain_peak"], 62), (288, 288), 0.90),
        ("peak_alpine_2", "mountain", "peak", 2.0, 3, lambda m: _build_peak("peak_alpine_2", "alpine", m["mountain_peak"], 63), (288, 288), 0.90),
        ("peak_temperate_0", "temperate", "peak", 2.0, 2, lambda m: _build_peak("peak_temperate_0", "temperate", m["temperate_cliff"], 64), (272, 240), 0.65),
        ("peak_steppe_0", "steppe", "peak", 2.0, 2, lambda m: _build_peak("peak_steppe_0", "steppe", m["steppe_cliff"], 65), (272, 224), 0.55),
        # Boulders (1x1 footprint)
        ("boulder_alpine_0", "mountain", "boulder", 1.0, 0, lambda m: _build_boulder_cluster("boulder_alpine_0", m["mountain_cliff"], 71), (144, 112), 0.18),
        ("boulder_alpine_1", "mountain", "boulder", 1.0, 0, lambda m: _build_boulder_cluster("boulder_alpine_1", m["mountain_cliff"], 72), (144, 112), 0.18),
        ("boulder_mossy_0", "temperate", "boulder", 1.0, 0, lambda m: _build_boulder_cluster("boulder_mossy_0", m["temperate_cliff"], 73), (144, 112), 0.18),
        ("boulder_mossy_1", "temperate", "boulder", 1.0, 0, lambda m: _build_boulder_cluster("boulder_mossy_1", m["temperate_cliff"], 74), (144, 112), 0.18),
        ("boulder_steppe_0", "steppe", "boulder", 1.0, 0, lambda m: _build_boulder_cluster("boulder_steppe_0", m["steppe_cliff"], 75), (144, 112), 0.18),
        ("boulder_steppe_1", "steppe", "boulder", 1.0, 0, lambda m: _build_boulder_cluster("boulder_steppe_1", m["steppe_cliff"], 76), (144, 112), 0.18),
    ]

    for asset_id, biome, cat, tiles, elev_lvls, builder, (rx, ry), tz in specs:
        C.reset_scene()
        info = C.setup_isometric_render(res_x=rx, res_y=ry, px_scale=2.0, target_z=tz, samples=22, biome=biome)
        mats = make_rock_materials()
        builder(mats)
        out_png = os.path.join(WORK_DIR, f"{asset_id}.png")
        C.render_to_file(out_png)
        # Anchor oy in worldToPx corresponds to Z=0 plane!
        # In setup_isometric_render, center of image corresponds to (0, 0, target_z).
        # Z=0 is below center by target_z * HEIGHT_PX * px_scale pixels.
        ax = info["ox"]
        ay = info["oy"]
        C.save_meta(
            os.path.join(WORK_DIR, f"{asset_id}_meta.json"),
            ax,
            ay,
            tiles=tiles,
            extra={"biome": biome, "category": cat, "elevLevels": elev_lvls, "anchorMode": "ground_center"},
        )
        print(f"Rendered elevation {asset_id} -> {out_png}")

    # Save master editable blend with representative elevation pieces laid out
    C.reset_scene()
    C.setup_isometric_render(res_x=768, res_y=512, px_scale=1.2, target_z=0.5, samples=16, biome="mountain")
    mats = make_rock_materials()
    for idx, (asset_id, _, _, _, _, builder, _, _) in enumerate(specs[:14]):
        objs = builder(mats)
        col = idx % 5
        row = idx // 5
        for o in objs:
            o.location.x += col * 2.4 - 4.8
            o.location.y += -row * 2.4 + 2.4
    C.save_blend(SOURCE_BLEND)
    print(f"Saved source blend -> {SOURCE_BLEND}")


if __name__ == "__main__":
    run_all()
