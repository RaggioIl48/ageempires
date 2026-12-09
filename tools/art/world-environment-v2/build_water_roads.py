"""Generate 3-frame animated water tiles, riverbank transitions, flat & sloped roads,
stone/timber arched bridges, and building foundation skirts in Blender 5.2.

Saves editable source: art-pilots/world-environment-v2/source/water_roads_bridges.blend
Exports PNG + metadata to: tools/art/world-environment-v2/.work/water_roads/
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
WORK_DIR = os.path.join(HERE, ".work", "water_roads")
SOURCE_BLEND = os.path.join(ROOT, "art-pilots/world-environment-v2/source/water_roads_bridges.blend")


def make_water_material(name: str, phase: float, stream: bool = False):
    """Seamless 4D periodic water material with animated phase shift across 3 frames."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.18 if not stream else 0.24
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    uv = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(uv.outputs["UV"], sep.inputs["Vector"])

    tau = math.tau

    def trig_shifted(axis_out, shift):
        add = nt.nodes.new("ShaderNodeMath")
        add.operation = "ADD"
        add.inputs[1].default_value = shift
        nt.links.new(axis_out, add.inputs[0])

        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = tau
        nt.links.new(add.outputs["Value"], mul.inputs[0])

        c = nt.nodes.new("ShaderNodeMath")
        c.operation = "COSINE"
        nt.links.new(mul.outputs["Value"], c.inputs[0])
        s = nt.nodes.new("ShaderNodeMath")
        s.operation = "SINE"
        nt.links.new(mul.outputs["Value"], s.inputs[0])
        return c.outputs["Value"], s.outputs["Value"]

    cu, su = trig_shifted(sep.outputs["X"], phase)
    cv, sv = trig_shifted(sep.outputs["Y"], phase * (1.0 if stream else 0.5))
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(cu, comb.inputs["X"])
    nt.links.new(su, comb.inputs["Y"])
    nt.links.new(cv, comb.inputs["Z"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.noise_dimensions = "4D"
    noise.inputs["Scale"].default_value = 3.2 if not stream else 4.8
    noise.inputs["Detail"].default_value = 7.0
    noise.inputs["Roughness"].default_value = 0.58
    nt.links.new(comb.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(sv, noise.inputs["W"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    if stream:
        mix.inputs["A"].default_value = (0.045, 0.145, 0.255, 1.0)
        mix.inputs["B"].default_value = (0.145, 0.340, 0.450, 1.0)
    else:
        mix.inputs["A"].default_value = (0.025, 0.088, 0.195, 1.0)
        mix.inputs["B"].default_value = (0.068, 0.195, 0.320, 1.0)
    nt.links.new(noise.outputs["Fac"], mix.inputs["Factor"])

    color_out = mix.outputs["Result"]
    if stream:
        # Subtle sunlit crest foam streaks
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.64
        ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
        ramp.color_ramp.elements[1].position = 0.78
        ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
        nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])

        mix_f = nt.nodes.new("ShaderNodeMix")
        mix_f.data_type = "RGBA"
        nt.links.new(color_out, mix_f.inputs["A"])
        mix_f.inputs["B"].default_value = (0.58, 0.74, 0.84, 1.0)
        nt.links.new(ramp.outputs["Color"], mix_f.inputs["Factor"])
        color_out = mix_f.outputs["Result"]

    nt.links.new(color_out, bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.24 if not stream else 0.36
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _build_plane(mat):
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1.0)
    uv = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for loop in face.loops:
            loop[uv].uv = ((loop.vert.co.x + 1.0) * 0.5, (loop.vert.co.y + 1.0) * 0.5)
    return C.finalize_bmesh(bm, "WaterTile", mat=mat)


def render_water_frames():
    os.makedirs(WORK_DIR, exist_ok=True)
    for kind, is_stream in [("water_calm", False), ("water_stream", True)]:
        for frame in range(3):
            C.reset_scene()
            C.setup_topdown_tile_render(res=256, samples=18, biome="mountain" if is_stream else "temperate", transparent=False)
            mat = make_water_material(f"Mat_{kind}_{frame}", phase=frame / 3.0, stream=is_stream)
            _build_plane(mat)
            out_png = os.path.join(WORK_DIR, f"{kind}_{frame}.png")
            C.render_to_file(out_png)
            print(f"Rendered water {kind}_{frame} -> {out_png}")


def make_props_materials():
    return {
        "stone_cobble": C.make_object_pbr_material("RoadCobble", (0.22, 0.21, 0.19), (0.34, 0.32, 0.29), roughness=0.84, noise_scale=10.0, bump_strength=0.28),
        "stone_parapet": C.make_object_pbr_material("BridgeStone", (0.28, 0.26, 0.24), (0.38, 0.36, 0.32), roughness=0.80, noise_scale=8.0, bump_strength=0.24),
        "stone_dark": C.make_object_pbr_material("BridgePierDark", (0.14, 0.14, 0.13), (0.21, 0.20, 0.19), roughness=0.86, noise_scale=9.0, bump_strength=0.30),
        "timber_deck": C.make_object_pbr_material("BridgeTimber", (0.19, 0.11, 0.05), (0.28, 0.17, 0.08), roughness=0.78, noise_scale=12.0, bump_strength=0.25),
        "timber_dark": C.make_object_pbr_material("BridgePostDark", (0.11, 0.06, 0.03), (0.17, 0.10, 0.05), roughness=0.84, noise_scale=10.0, bump_strength=0.22),
        "dirt_road": C.make_object_pbr_material("DirtRoad", (0.21, 0.15, 0.09), (0.29, 0.22, 0.13), roughness=0.92, noise_scale=9.0, bump_strength=0.32),
        "track_earth": C.make_object_pbr_material("SteppeTrack", (0.26, 0.20, 0.11), (0.34, 0.27, 0.16), roughness=0.90, noise_scale=9.5, bump_strength=0.30),
        "sand_bank": C.make_object_pbr_material("SandBank", (0.36, 0.31, 0.20), (0.45, 0.39, 0.26), roughness=0.88, noise_scale=11.0, bump_strength=0.25),
        "moss_bank": C.make_object_pbr_material("MossBank", (0.09, 0.16, 0.05), (0.15, 0.14, 0.07), roughness=0.92, noise_scale=9.0, bump_strength=0.30),
        "rock_bank": C.make_object_pbr_material("RockBank", (0.14, 0.14, 0.14), (0.24, 0.23, 0.22), roughness=0.86, noise_scale=8.5, bump_strength=0.36),
    }


def _add_box(bm, center, size_xyz):
    cx, cy, cz = center
    sx, sy, sz = size_xyz
    m = bmesh.ops.create_cube(bm, size=1.0)
    for v in m["verts"]:
        v.co.x = v.co.x * sx + cx
        v.co.y = v.co.y * sy + cy
        v.co.z = v.co.z * sz + cz


def _build_bank(name: str, mode: str, mat, seed: int = 1):
    """Shoreline bank lip stepping gently down to water surface."""
    rng = random.Random(seed)
    objs = []
    bm = bmesh.new()
    nu = 9
    nv = 4
    grid = []
    for j in range(nv + 1):
        tj = j / nv
        row = []
        for i in range(nu + 1):
            ti = i / nu
            wob = math.sin(ti * 10.0 + seed) * 0.035
            z = 0.08 * (1.0 - tj ** 1.1)
            if mode == "se":
                y = 0.5 - ti
                x = 0.14 + tj * 0.34 + (wob if 0 < i < nu else 0.0)
            else:
                x = -0.5 + ti
                y = -0.14 - tj * 0.34 - (wob if 0 < i < nu else 0.0)
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    objs.append(C.finalize_bmesh(bm, name, mat=mat))

    for k in range(3):
        t = 0.22 + k * 0.28 + rng.uniform(-0.05, 0.05)
        loc = (0.38, 0.5 - t, 0.03) if mode == "se" else (-0.5 + t, -0.38, 0.03)
        objs.append(
            C.make_icosphere_rock(
                f"{name}_Pebble_{k}",
                radius=rng.uniform(0.045, 0.075),
                scale_xyz=(1.2, 0.9, 0.5),
                loc=loc,
                subdiv=1,
                seed=seed * 13 + k,
                mat=mat,
            )
        )
    return objs


def _build_road(name: str, style: str, direction: str, mats, seed: int = 1):
    """Build isometric road strips (flat or sloped at exact ELEV_Z)."""
    rng = random.Random(seed)
    objs = []
    if style == "stone":
        mat = mats["stone_cobble"]
        # Flagstone pavers arranged organically
        if direction in ("ne", "nw"):
            for i in range(7):
                t = -0.42 + (i / 6.0) * 0.84
                for j, lat in enumerate([-0.14, 0.0, 0.14]):
                    px = t if direction == "nw" else lat + rng.uniform(-0.03, 0.03)
                    py = lat + rng.uniform(-0.03, 0.03) if direction == "nw" else t
                    bm = bmesh.new()
                    _add_box(bm, (px, py, 0.015), (0.11 + rng.uniform(-0.02, 0.02), 0.11 + rng.uniform(-0.02, 0.02), 0.03))
                    objs.append(C.finalize_bmesh(bm, f"{name}_Stone_{i}_{j}", mat=mat))
        else:
            # Sloped stone steps ascending across 1 tile at exact ELEV_Z
            H = C.ELEV_Z
            for s in range(6):
                f0 = s / 6.0
                f1 = (s + 1) / 6.0
                z = (f0 + 0.5 / 6.0) * H
                for lat in [-0.14, 0.0, 0.14]:
                    bm = bmesh.new()
                    if direction == "slope_se":
                        cx = 0.45 - (f0 + f1) * 0.45
                        cy = lat + rng.uniform(-0.02, 0.02)
                    else:
                        cx = lat + rng.uniform(-0.02, 0.02)
                        cy = -0.45 + (f0 + f1) * 0.45
                    _add_box(bm, (cx, cy, z), (0.15, 0.13, 0.04))
                    objs.append(C.finalize_bmesh(bm, f"{name}_SlopeStep_{s}_{lat}", mat=mat))
    else:
        mat = mats["dirt_road"] if style == "dirt" else mats["track_earth"]
        segs = 10
        arms = ["ne", "nw"] if direction == "cross" else [direction]
        for arm_idx, arm in enumerate(arms):
            bm = bmesh.new()
            rad = 0.23 if style == "dirt" else 0.16
            z_off = 0.012 + (arm_idx * 0.004)
            left_v, mid_v, right_v = [], [], []
            for k in range(segs):
                t = -0.50 + (k / (segs - 1)) * 1.00
                wob = math.sin(k * 1.1 + seed + arm_idx) * 0.035
                w = rad * (0.90 + 0.16 * math.cos(k * 1.7 + seed))
                if arm == "nw":
                    left_v.append(bm.verts.new((t, wob - w, z_off)))
                    mid_v.append(bm.verts.new((t, wob, z_off + 0.008)))
                    right_v.append(bm.verts.new((t, wob + w, z_off)))
                else:
                    left_v.append(bm.verts.new((wob - w, t, z_off)))
                    mid_v.append(bm.verts.new((wob, t, z_off + 0.008)))
                    right_v.append(bm.verts.new((wob + w, t, z_off)))
            for k in range(segs - 1):
                bm.faces.new((left_v[k], left_v[k + 1], mid_v[k + 1], mid_v[k]))
                bm.faces.new((mid_v[k], mid_v[k + 1], right_v[k + 1], right_v[k]))
            objs.append(C.finalize_bmesh(bm, f"{name}_Arm_{arm}", mat=mat, smooth=True))
        # Edge pebbles/tufts for grounding
        for p in range(6):
            side = -0.26 if p % 2 == 0 else 0.26
            along = -0.35 + p * 0.14
            loc = (along, side, 0.02) if direction != "ne" else (side, along, 0.02)
            objs.append(C.make_icosphere_rock(f"{name}_Edge_{p}", 0.035, (1.2, 0.9, 0.5), loc, subdiv=1, seed=seed + p, mat=mats["rock_bank"]))
    return objs


def _build_bridge(name: str, style: str, axis: str, mats):
    """2-tile span arched stone or heavy timber bridge with unmistakable walkable deck."""
    objs = []
    length = 1.92  # spans 2 tiles cleanly
    half_w = 0.36
    arch_peak = 0.24 if style == "stone" else 0.16

    def to_world(along, across, z):
        return (along, across, z) if axis == "u" else (across, along, z)

    if style == "stone":
        deck_mat = mats["stone_cobble"]
        wall_mat = mats["stone_parapet"]
        pier_mat = mats["stone_dark"]

        # Arched masonry deck planks
        steps = 12
        for s in range(steps):
            t = -0.5 + (s + 0.5) / steps
            along = t * length
            arch_z = arch_peak * (1.0 - (2.0 * t) ** 2) + 0.14
            bm = bmesh.new()
            c = to_world(along, 0.0, arch_z)
            sz = (length / steps * 1.05, half_w * 2.0, 0.10) if axis == "u" else (half_w * 2.0, length / steps * 1.05, 0.10)
            _add_box(bm, c, sz)
            objs.append(C.finalize_bmesh(bm, f"{name}_Deck_{s}", mat=deck_mat))

            # Low crenellated stone side parapets
            for side in (-half_w + 0.04, half_w - 0.04):
                bm_p = bmesh.new()
                pc = to_world(along, side, arch_z + 0.10)
                psz = (length / steps * 0.92, 0.07, 0.13) if axis == "u" else (0.07, length / steps * 0.92, 0.13)
                _add_box(bm_p, pc, psz)
                objs.append(C.finalize_bmesh(bm_p, f"{name}_Parapet_{s}_{side}", mat=wall_mat))

        # Twin stone abutments anchored at bridge ends
        for end in (-0.82, 0.82):
            bm_a = bmesh.new()
            ac = to_world(end, 0.0, 0.08)
            asz = (0.34, half_w * 2.25, 0.24) if axis == "u" else (half_w * 2.25, 0.34, 0.24)
            _add_box(bm_a, ac, asz)
            objs.append(C.finalize_bmesh(bm_a, f"{name}_Abutment_{end}", mat=pier_mat))
    else:
        deck_mat = mats["timber_deck"]
        post_mat = mats["timber_dark"]
        pier_mat = mats["stone_dark"]

        # Timber plank deck
        planks = 14
        for s in range(planks):
            t = -0.5 + (s + 0.5) / planks
            along = t * length
            arch_z = arch_peak * (1.0 - (2.0 * t) ** 2) + 0.12
            bm = bmesh.new()
            c = to_world(along, 0.0, arch_z)
            sz = (length / planks * 0.84, half_w * 1.9, 0.06) if axis == "u" else (half_w * 1.9, length / planks * 0.84, 0.06)
            _add_box(bm, c, sz)
            objs.append(C.finalize_bmesh(bm, f"{name}_Plank_{s}", mat=deck_mat))

        # Side rails & corner posts
        for side in (-half_w + 0.04, half_w - 0.04):
            bm_r = bmesh.new()
            rc = to_world(0.0, side, arch_peak * 0.72 + 0.25)
            rsz = (length * 0.92, 0.045, 0.045) if axis == "u" else (0.045, length * 0.92, 0.045)
            _add_box(bm_r, rc, rsz)
            objs.append(C.finalize_bmesh(bm_r, f"{name}_Rail_{side}", mat=post_mat))
            for post_t in (-0.44, 0.0, 0.44):
                along = post_t * length
                az = arch_peak * (1.0 - (2.0 * post_t) ** 2) + 0.14
                bm_p = bmesh.new()
                _add_box(bm_p, to_world(along, side, az + 0.09), (0.06, 0.06, 0.22))
                objs.append(C.finalize_bmesh(bm_p, f"{name}_Post_{side}_{post_t}", mat=post_mat))

        # Stone support piers
        for end in (-0.75, 0.75):
            bm_s = bmesh.new()
            _add_box(bm_s, to_world(end, 0.0, 0.05), (0.24, half_w * 2.0, 0.16) if axis == "u" else (half_w * 2.0, 0.24, 0.16))
            objs.append(C.finalize_bmesh(bm_s, f"{name}_Pier_{end}", mat=pier_mat))
    return objs


def _build_skirt(name: str, size_tiles: int, style: str, mats, seed: int = 1):
    """Feathered foundation skirt around building footprint for terrain grounding."""
    rng = random.Random(seed)
    objs = []
    half = size_tiles * 0.5
    mat = mats["stone_cobble"] if style == "stone" else mats["dirt_road"] if style == "dirt" else mats["track_earth"]
    count = 20 if size_tiles >= 3 else 14
    for i in range(count):
        ang = (i / count) * math.tau + rng.uniform(-0.1, 0.1)
        # Project onto square perimeter
        ca, sa = math.cos(ang), math.sin(ang)
        scale = half / max(abs(ca), abs(sa))
        px = ca * scale * rng.uniform(0.92, 1.06)
        py = sa * scale * rng.uniform(0.92, 1.06)
        if style == "stone":
            bm = bmesh.new()
            _add_box(bm, (px, py, 0.015), (rng.uniform(0.18, 0.30), rng.uniform(0.18, 0.30), 0.03))
            objs.append(C.finalize_bmesh(bm, f"{name}_Pad_{i}", mat=mat))
        else:
            objs.append(
                C.make_icosphere_rock(
                    f"{name}_Clod_{i}",
                    radius=rng.uniform(0.10, 0.17),
                    scale_xyz=(1.4, 1.1, 0.22),
                    loc=(px, py, 0.01),
                    rot=(0, 0, rng.uniform(0, math.tau)),
                    subdiv=1,
                    seed=seed + i,
                    mat=mat,
                )
            )
    return objs


def render_props_and_save_source():
    specs = [
        # Banks (1x1)
        ("bank_grass_se", "temperate", "bank", 1.0, 0, lambda m: _build_bank("bank_grass_se", "se", m["moss_bank"], 1), (144, 96), 0.05),
        ("bank_grass_sw", "temperate", "bank", 1.0, 0, lambda m: _build_bank("bank_grass_sw", "sw", m["moss_bank"], 2), (144, 96), 0.05),
        ("bank_rocky_se", "mountain", "bank", 1.0, 0, lambda m: _build_bank("bank_rocky_se", "se", m["rock_bank"], 3), (144, 96), 0.05),
        ("bank_rocky_sw", "mountain", "bank", 1.0, 0, lambda m: _build_bank("bank_rocky_sw", "sw", m["rock_bank"], 4), (144, 96), 0.05),
        ("bank_sand_se", "steppe", "bank", 1.0, 0, lambda m: _build_bank("bank_sand_se", "se", m["sand_bank"], 5), (144, 96), 0.05),
        ("bank_sand_sw", "steppe", "bank", 1.0, 0, lambda m: _build_bank("bank_sand_sw", "sw", m["sand_bank"], 6), (144, 96), 0.05),
        # Roads (1x1)
        ("road_dirt_ne", "temperate", "road", 1.0, 0, lambda m: _build_road("road_dirt_ne", "dirt", "ne", m, 11), (144, 96), 0.02),
        ("road_dirt_nw", "temperate", "road", 1.0, 0, lambda m: _build_road("road_dirt_nw", "dirt", "nw", m, 12), (144, 96), 0.02),
        ("road_dirt_cross", "temperate", "road", 1.0, 0, lambda m: _build_road("road_dirt_cross", "dirt", "cross", m, 13), (144, 96), 0.02),
        ("road_stone_ne", "mountain", "road", 1.0, 0, lambda m: _build_road("road_stone_ne", "stone", "ne", m, 14), (144, 96), 0.02),
        ("road_stone_nw", "mountain", "road", 1.0, 0, lambda m: _build_road("road_stone_nw", "stone", "nw", m, 15), (144, 96), 0.02),
        ("road_stone_slope_se", "mountain", "road", 1.0, 1, lambda m: _build_road("road_stone_slope_se", "stone", "slope_se", m, 16), (160, 136), 0.28),
        ("road_stone_slope_sw", "mountain", "road", 1.0, 1, lambda m: _build_road("road_stone_slope_sw", "stone", "slope_sw", m, 17), (160, 136), 0.28),
        ("road_track_ne", "steppe", "road", 1.0, 0, lambda m: _build_road("road_track_ne", "track", "ne", m, 18), (144, 96), 0.02),
        ("road_track_nw", "steppe", "road", 1.0, 0, lambda m: _build_road("road_track_nw", "track", "nw", m, 19), (144, 96), 0.02),
        # Bridges (2x1 span)
        ("bridge_stone_ne", "mountain", "bridge", 2.0, 0, lambda m: _build_bridge("bridge_stone_ne", "stone", "v", m), (256, 176), 0.22),
        ("bridge_stone_nw", "mountain", "bridge", 2.0, 0, lambda m: _build_bridge("bridge_stone_nw", "stone", "u", m), (256, 176), 0.22),
        ("bridge_timber_ne", "temperate", "bridge", 2.0, 0, lambda m: _build_bridge("bridge_timber_ne", "timber", "v", m), (256, 176), 0.20),
        ("bridge_timber_nw", "temperate", "bridge", 2.0, 0, lambda m: _build_bridge("bridge_timber_nw", "timber", "u", m), (256, 176), 0.20),
        # Building Skirts
        ("skirt_stone_3x3", "mountain", "skirt", 3.0, 0, lambda m: _build_skirt("skirt_stone_3x3", 3, "stone", m, 31), (420, 240), 0.02),
        ("skirt_dirt_2x2", "temperate", "skirt", 2.0, 0, lambda m: _build_skirt("skirt_dirt_2x2", 2, "dirt", m, 32), (288, 176), 0.02),
        ("skirt_steppe_3x3", "steppe", "skirt", 3.0, 0, lambda m: _build_skirt("skirt_steppe_3x3", 3, "track", m, 33), (420, 240), 0.02),
    ]

    for asset_id, biome, cat, tiles, elev_lvls, builder, (rx, ry), tz in specs:
        C.reset_scene()
        info = C.setup_isometric_render(res_x=rx, res_y=ry, px_scale=2.0, target_z=tz, samples=22, biome=biome)
        mats = make_props_materials()
        builder(mats)
        out_png = os.path.join(WORK_DIR, f"{asset_id}.png")
        C.render_to_file(out_png)
        C.save_meta(
            os.path.join(WORK_DIR, f"{asset_id}_meta.json"),
            info["ox"],
            info["oy"],
            tiles=tiles,
            extra={"biome": biome, "category": cat, "elevLevels": elev_lvls, "anchorMode": "span_center" if cat == "bridge" else "ground_center"},
        )
        print(f"Rendered prop {asset_id} -> {out_png}")

    # Save master source blend with bridges, roads, and banks
    C.reset_scene()
    C.setup_isometric_render(res_x=640, res_y=420, px_scale=1.2, target_z=0.2, samples=16, biome="mountain")
    mats = make_props_materials()
    for idx, (asset_id, _, _, _, _, builder, _, _) in enumerate([s for s in specs if s[2] in ("bridge", "road")]):
        objs = builder(mats)
        col = idx % 4
        row = idx // 4
        for o in objs:
            o.location.x += col * 2.6 - 3.9
            o.location.y += -row * 2.6 + 2.6
    C.save_blend(SOURCE_BLEND)
    print(f"Saved source blend -> {SOURCE_BLEND}")


if __name__ == "__main__":
    render_water_frames()
    render_props_and_save_source()
