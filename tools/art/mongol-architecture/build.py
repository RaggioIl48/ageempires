"""Procedural Mongol architecture for Classroom Empires (Blender 5.2, Cycles CPU).

Steppe camp architecture of the 12th-14th centuries: gers (felt tents on a lattice wall, roof poles and
a crown ring), ger-tergen (gers carried on wagons), horse-hair standards (tug), wicker enclosures,
hitching lines, leather "sur" archery targets, ovoo cairns and wagon rings. Two tiers:

  camp      Tribal Age (era 1): working camp, plain weathered felt, rope bands, small orange doors.
  imperial  Medieval Age on (eras 2-4, the Mongol Empire): imperial ordu, white felt with blue and gold bands, larger gers on wooden
            platforms, palisades, carved doors and white standards.

Every building fits its footprint (size x size tiles, Blender X = u, -Y = v, Z = height in tiles),
is rendered at 2x (tiles = 2 * size) with the exact game projection from roman-revamp/common.py,
and gets a holdout-occluded team mask (team colour = felt roof bands, pennants and door panels).

Usage (one building or all):
  blender --background --factory-startup --python tools/art/mongol-architecture/build.py -- all
  blender --background --factory-startup --python tools/art/mongol-architecture/build.py -- town_center camp
"""

import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
sys.path.insert(0, os.path.join(HERE, "../roman-revamp"))

import bpy  # noqa: E402
import common  # noqa: E402
from mathutils import Vector  # noqa: E402

PX_SCALE = 2.0
OUT_SOURCE = os.path.join(ROOT, "art-pilots/mongol-architecture/source")
WORK = os.path.join(HERE, ".work")

# Door direction: towards the camera's side of the footprint (+X, -Y), slightly to the left.
DOOR_ANGLE = math.radians(-58.0)


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------

def materials(tier):
    m = common._new_pbr_mat
    imperial = tier == "imperial"
    return {
        "felt": m("Felt", (0.86, 0.85, 0.81) if imperial else (0.68, 0.57, 0.41),
                  roughness=0.94, noise_scale=6.0, noise_strength=0.10 if imperial else 0.18, bump_strength=0.10),
        "felt_dark": m("FeltDark", (0.42, 0.36, 0.28), roughness=0.95, noise_scale=7.0, noise_strength=0.2, bump_strength=0.08),
        "felt_cap": m("FeltCap", (0.80, 0.79, 0.76) if imperial else (0.50, 0.40, 0.28),
                      roughness=0.95, noise_scale=9.0, noise_strength=0.16, bump_strength=0.06),
        "blue": m("LapisBand", (0.08, 0.20, 0.50), roughness=0.7, noise_scale=20.0, noise_strength=0.1),
        "gold": m("Gold", (0.86, 0.62, 0.20), metallic=0.85, roughness=0.32),
        "rope": m("HairRope", (0.30, 0.22, 0.15), roughness=0.9),
        "rope_light": m("WoolRope", (0.78, 0.72, 0.60), roughness=0.92),
        "wood": m("Larch", (0.42, 0.27, 0.15), roughness=0.78, noise_scale=16.0, noise_strength=0.22, bump_strength=0.12),
        "wood_dark": m("DarkWood", (0.24, 0.15, 0.09), roughness=0.8, noise_scale=14.0, noise_strength=0.2, bump_strength=0.1),
        "door": m("DoorOrange", (0.80, 0.30, 0.07), roughness=0.55, noise_scale=18.0, noise_strength=0.1),
        "door_red": m("DoorRed", (0.55, 0.10, 0.06), roughness=0.6),
        "wicker": m("Wicker", (0.55, 0.42, 0.24), roughness=0.9, noise_scale=30.0, noise_strength=0.3, bump_strength=0.2),
        "earth": m("TrampledEarth", (0.31, 0.27, 0.18), roughness=1.0, noise_scale=7.0, noise_strength=0.25, bump_strength=0.2),
        "earth_light": m("DryEarth", (0.38, 0.33, 0.23), roughness=1.0, noise_scale=9.0, noise_strength=0.2, bump_strength=0.15),
        "hay": m("Hay", (0.74, 0.62, 0.30), roughness=0.95, noise_scale=25.0, noise_strength=0.3, bump_strength=0.3),
        "hair_black": m("HorseHairBlack", (0.05, 0.045, 0.04), roughness=0.85),
        "hair_white": m("HorseHairWhite", (0.92, 0.91, 0.88), roughness=0.85),
        "leather": m("Leather", (0.40, 0.20, 0.10), roughness=0.62, noise_scale=14.0, noise_strength=0.15),
        "iron": m("Iron", (0.26, 0.26, 0.28), metallic=0.8, roughness=0.45),
        "stone": m("Stone", (0.50, 0.48, 0.44), roughness=0.9, noise_scale=12.0, noise_strength=0.3, bump_strength=0.3),
        "khadag": m("KhadagBlue", (0.20, 0.45, 0.85), roughness=0.7),
        "ember": _emission("Ember", (1.0, 0.35, 0.05), 6.0),
        "horse_bay": m("HorseBay", (0.36, 0.20, 0.10), roughness=0.7),
        "horse_dun": m("HorseDun", (0.62, 0.48, 0.30), roughness=0.7),
        "horse_grey": m("HorseGrey", (0.66, 0.64, 0.60), roughness=0.7),
        "cloth_red": m("ClothRed", (0.62, 0.12, 0.08), roughness=0.8),
        "cloth_ochre": m("ClothOchre", (0.78, 0.55, 0.18), roughness=0.85),
        "team": m("TeamFelt", (0.86, 0.86, 0.86), roughness=0.85, is_team=True),
        "team_cloth": m("TeamCloth", (0.9, 0.9, 0.9), roughness=0.8, is_team=True),
    }


def _emission(name, color, strength):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1.0)
    em.inputs["Strength"].default_value = strength
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return mat


# ---------------------------------------------------------------------------
# Primitive helpers
# ---------------------------------------------------------------------------

def box(name, size, loc, mat, rot=(0.0, 0.0, 0.0)):
    return common.add_box(name, size, loc, mat, rot=rot)


def cyl(name, r1, r2, depth, loc, mat, segs=24, rot=(0.0, 0.0, 0.0), smooth=True):
    return common.add_cyl(name, r1, r2, depth, segs, loc, mat, rot=rot, smooth=smooth)


def sphere(name, r, loc, mat, scale=(1.0, 1.0, 1.0), segs=16, rings=10, rot=(0.0, 0.0, 0.0)):
    return common.add_sphere(name, r, segs, rings, loc, mat, scale=scale, rot=rot)


def torus(name, major, minor, loc, mat, segs=48, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=segs,
                                     minor_segments=6, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def rod(name, a, b, r, mat, segs=8):
    """Cylinder from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    obj = cyl(name, r, r, d.length, (a + b) / 2, mat, segs=segs)
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = d.normalized().to_track_quat("Z", "Y")
    return obj


def polar(cx, cy, r, ang):
    return cx + r * math.cos(ang), cy + r * math.sin(ang)


# ---------------------------------------------------------------------------
# Components
# ---------------------------------------------------------------------------

def ground_pad(size, mats, shape=0.96, mat="earth"):
    """Round patch of trampled steppe earth inside the footprint (camps are not paved squares)."""
    r = size * shape * 0.5
    obj = cyl("Ground", r * 1.04, r, 0.02, (0.0, 0.0, 0.01), mats[mat], segs=40)
    return obj


def ger(name, x, y, r, mats, tier, door_ang=DOOR_ANGLE, z=0.0, team_band=True, scale_h=1.0, royal=False):
    """A ger: lattice wall covered in felt, conical roof, crown ring, rope bands, painted door."""
    imperial = tier == "imperial"
    wall_h = 0.50 * r * scale_h
    roof_h = 0.56 * r * scale_h
    # Wooden floor ring / plinth
    cyl(f"{name}_Plinth", r * 1.03, r * 1.03, 0.025, (x, y, z + 0.0125), mats["wood_dark"], segs=40)
    # Felt wall (slight outward bulge: two stacked frusta)
    cyl(f"{name}_WallLow", r * 1.0, r * 1.02, wall_h * 0.5, (x, y, z + 0.025 + wall_h * 0.25), mats["felt"], segs=48)
    cyl(f"{name}_WallHigh", r * 1.02, r * 0.99, wall_h * 0.5, (x, y, z + 0.025 + wall_h * 0.75), mats["felt"], segs=48)
    top = z + 0.025 + wall_h
    # Roof: shallow cone of felt over the roof poles, with an eave overhang
    cyl(f"{name}_Roof", r * 1.06, r * 0.20, roof_h, (x, y, top + roof_h / 2 - 0.01), mats["felt_cap"], segs=48)
    # Team-coloured decorative band at the roof edge (the "khayaa" skirt)
    if team_band:
        cyl(f"{name}_TeamBand", r * 1.07, r * 1.0, roof_h * 0.11, (x, y, top + roof_h * 0.055), mats["team"], segs=48)
    if imperial:
        cyl(f"{name}_BlueBand", r * 1.035, r * 1.035, wall_h * 0.16, (x, y, top - wall_h * 0.12), mats["blue"], segs=48)
        torus(f"{name}_GoldBead", r * 1.04, 0.008, (x, y, top - wall_h * 0.03), mats["gold"])
        torus(f"{name}_GoldBead2", r * 1.04, 0.008, (x, y, top - wall_h * 0.21), mats["gold"])
        # Lapis ornamental ring painted on the roof felt, following the cone's slope.
        cyl(f"{name}_RoofRing", r * 0.636 + 0.006, r * 0.533 + 0.006, roof_h * 0.12,
            (x, y, top - 0.01 + roof_h * 0.56), mats["blue"], segs=48)
    # Rope bands around the wall (three büslüür) and roof straps
    rope = mats["blue" if imperial else "rope"]
    for i, f in enumerate((0.22, 0.55, 0.86)):
        if imperial and i == 2:
            continue
        torus(f"{name}_Band{i}", r * 1.025 + 0.004, 0.009, (x, y, z + 0.025 + wall_h * f), rope)
    straps = 8 if imperial else 6
    for i in range(straps):
        a = i * 2 * math.pi / straps + 0.3
        x0, y0 = polar(x, y, r * 1.05, a)
        x1, y1 = polar(x, y, r * 0.22, a)
        rod(f"{name}_Strap{i}", (x0, y0, top + roof_h * 0.04), (x1, y1, top + roof_h * 0.99), 0.012, rope, segs=5)
    # Crown ring (toono) and the felt flap (örkh) folded back
    crown_z = top + roof_h
    torus(f"{name}_Toono", r * 0.20, 0.022, (x, y, crown_z), mats["wood"])
    cyl(f"{name}_Crown", r * 0.17, r * 0.10, 0.04, (x, y, crown_z + 0.02), mats["wood_dark"], segs=24)
    if royal or imperial:
        cyl(f"{name}_Finial", 0.025, 0.0, 0.16 + (0.1 if royal else 0.0), (x, y, crown_z + 0.12), mats["gold"], segs=12)
        sphere(f"{name}_FinialBall", 0.03, (x, y, crown_z + 0.06), mats["gold"])
    else:
        flap = box(f"{name}_Orkh", (r * 0.5, r * 0.42, 0.02), (x + r * 0.08, y + r * 0.22, crown_z + 0.01), mats["felt_dark"],
                   rot=(math.radians(-14), 0.0, math.radians(20)))
        _ = flap
    # Door: carved and painted frame on the door side, with a felt door curtain rolled above it
    dx, dy = polar(x, y, r * 1.01, door_ang)
    door_h = min(wall_h * 0.88, 0.30)
    door_w = max(0.11, r * 0.30)
    yaw = (0.0, 0.0, door_ang + math.pi / 2)
    box(f"{name}_DoorFrame", (door_w * 1.25, 0.05, door_h * 1.08), (dx, dy, z + 0.025 + door_h * 0.54), mats["door"], rot=yaw)
    px, py = polar(x, y, r * 1.035, door_ang)
    box(f"{name}_DoorPanel", (door_w * 0.86, 0.03, door_h * 0.86), (px, py, z + 0.025 + door_h * 0.47),
        mats["team" if imperial else "door_red"], rot=yaw)
    gx, gy = polar(x, y, r * 1.05, door_ang)
    box(f"{name}_DoorKnot", (door_w * 0.3, 0.02, door_w * 0.3), (gx, gy, z + 0.025 + door_h * 0.5), mats["gold"],
        rot=(0.0, math.radians(45), door_ang + math.pi / 2))
    rx, ry = polar(x, y, r * 1.06, door_ang)
    cyl(f"{name}_DoorRoll", 0.028, 0.028, door_w * 1.3, (rx, ry, z + 0.03 + door_h * 1.12), mats["felt_dark"], segs=10,
        rot=(0.0, math.radians(90), door_ang + math.pi / 2))
    # Threshold step
    sx, sy = polar(x, y, r * 1.12, door_ang)
    box(f"{name}_Step", (door_w * 1.1, 0.10, 0.03), (sx, sy, z + 0.015), mats["wood"], rot=yaw)
    return crown_z


def tug(name, x, y, h, mats, color="white", pennant=True, z=0.0):
    """Horse-hair standard: pole, trident top, hair tassel; optional team pennant."""
    rod(f"{name}_Pole", (x, y, z), (x, y, z + h), 0.016, mats["wood_dark"])
    hair = mats["hair_white" if color == "white" else "hair_black"]
    cyl(f"{name}_Hair", 0.07, 0.025, 0.20, (x, y, z + h - 0.18), hair, segs=14)
    sphere(f"{name}_Disc", 0.035, (x, y, z + h - 0.05), mats["gold"], scale=(1, 1, 0.4))
    for k, off in enumerate((-0.035, 0.0, 0.035)):
        rod(f"{name}_Prong{k}", (x + off * 0.7, y - off * 0.7, z + h - 0.04), (x + off * 0.7, y - off * 0.7, z + h + 0.09 + (0.04 if off == 0 else 0)), 0.007, mats["gold"], segs=5)
    if pennant:
        box(f"{name}_Pennant", (0.012, 0.20, 0.12), (x, y + 0.11, z + h - 0.34), mats["team_cloth"],
            rot=(math.radians(-6), 0.0, math.radians(-20)))


def wheel(name, x, y, z, r, mats, yaw):
    torus(f"{name}_Rim", r, 0.014, (x, y, z), mats["wood_dark"], segs=24, rot=(math.radians(90), 0.0, yaw))
    for k in range(6):
        a = k * math.pi / 6
        ex, ez = math.cos(a) * r, math.sin(a) * r
        c, s = math.cos(yaw), math.sin(yaw)
        rod(f"{name}_Spoke{k}", (x - ex * c, y - ex * s, z - ez), (x + ex * c, y + ex * s, z + ez), 0.007, mats["wood"], segs=4)
    cyl(f"{name}_Hub", 0.025, 0.025, 0.06, (x, y, z), mats["wood_dark"], segs=8, rot=(math.radians(90), 0.0, yaw))


def cart(name, x, y, mats, yaw=0.0, length=0.62, width=0.32, load="felt", wheel_r=0.13):
    """Two-wheeled steppe wagon (khasag tereg) with a covered load and a long draught pole."""
    c, s = math.cos(yaw), math.sin(yaw)
    def at(lx, ly):
        return x + lx * c - ly * s, y + lx * s + ly * c
    bz = wheel_r + 0.03
    box(f"{name}_Bed", (length, width, 0.04), (x, y, bz), mats["wood"], rot=(0, 0, yaw))
    for side in (-1, 1):
        ex, ey = at(0.0, side * width / 2)
        box(f"{name}_Rail{side}", (length, 0.02, 0.07), (ex, ey, bz + 0.05), mats["wood_dark"], rot=(0, 0, yaw))
        wx, wy = at(-0.05, side * (width / 2 + 0.03))
        wheel(f"{name}_Wheel{side}", wx, wy, wheel_r, wheel_r, mats, yaw + math.pi / 2)
    px, py = at(length / 2 + 0.22, 0.0)
    rod(f"{name}_Shaft", (*at(length / 2, 0.0), bz), (px, py, 0.02), 0.012, mats["wood_dark"])
    if load == "felt":
        sphere(f"{name}_Load", 0.28, (x, y, bz + 0.07), mats["felt_dark"], scale=(length / 0.62, width / 0.62 * 1.25, 0.42))
        for k in (-1, 0, 1):
            lx, ly = at(k * length * 0.28, 0.0)
            torus(f"{name}_Tie{k}", 0.001 + width * 0.52, 0.007, (lx, ly, bz + 0.07), mats["rope"], segs=16, rot=(math.radians(90), 0, yaw))
    elif load == "chest":
        box(f"{name}_Chest", (length * 0.7, width * 0.85, 0.16), (x, y, bz + 0.11), mats["door"], rot=(0, 0, yaw))
        box(f"{name}_ChestLid", (length * 0.72, width * 0.87, 0.03), (x, y, bz + 0.2), mats["gold"], rot=(0, 0, yaw))
    elif load == "hay":
        sphere(f"{name}_Hay", 0.26, (x, y, bz + 0.1), mats["hay"], scale=(length / 0.55, width / 0.5, 0.55))
    elif load == "sacks":
        for k in range(4):
            lx, ly = at((k % 2 - 0.5) * length * 0.45, ((k // 2) - 0.5) * width * 0.45)
            sphere(f"{name}_Sack{k}", 0.08, (lx, ly, bz + 0.08), mats["cloth_ochre"], scale=(1.2, 1.0, 0.8))


def ger_tergen(name, x, y, mats, tier, scale=1.0):
    """A ger carried on a large wagon platform: the moving palace of the steppe."""
    L, W = 1.05 * scale, 0.82 * scale
    deck = 0.26 * scale
    box(f"{name}_Deck", (L, W, 0.05), (x, y, deck), mats["wood"])
    for k in range(3):
        for side in (-1, 1):
            wheel(f"{name}_W{k}{side}", x - L * 0.32 + k * L * 0.32, y + side * (W / 2 + 0.02), 0.20 * scale, 0.20 * scale, mats, math.pi / 2)
    for k in range(4):
        box(f"{name}_Axle{k}", (0.04, W + 0.06, 0.04), (x - L * 0.36 + k * L * 0.24, y, deck - 0.05), mats["wood_dark"])
    rod(f"{name}_Pole", (x + L / 2, y, deck), (x + L / 2 + 0.36 * scale, y, 0.03), 0.018, mats["wood_dark"])
    ger(f"{name}_Ger", x - 0.02, y, 0.36 * scale, mats, tier, z=deck + 0.025, royal=True)


def fence(name, pts, mats, h=0.12, posts_every=0.14, closed=False, mat="wicker"):
    """Low wicker hurdle fence (khashaa) along a polyline."""
    seq = list(pts) + ([pts[0]] if closed else [])
    for i in range(len(seq) - 1):
        a, b = Vector((*seq[i], 0.0)), Vector((*seq[i + 1], 0.0))
        seg = b - a
        n = max(1, int(seg.length / posts_every))
        for k in range(n + 1):
            p = a + seg * (k / n)
            rod(f"{name}_P{i}_{k}", (p.x, p.y, 0.0), (p.x, p.y, h * 1.15), 0.008, mats["wood_dark"], segs=5)
        mid = (a + b) / 2
        yaw = math.atan2(seg.y, seg.x)
        box(f"{name}_Hurdle{i}", (seg.length, 0.018, h * 0.75), (mid.x, mid.y, h * 0.5), mats[mat], rot=(0, 0, yaw))


def palisade(name, pts, mats, h=0.32, closed=True, gap=None):
    """Sharpened larch palisade (imperial ordu enclosures)."""
    seq = list(pts) + ([pts[0]] if closed else [])
    for i in range(len(seq) - 1):
        a, b = Vector((*seq[i], 0.0)), Vector((*seq[i + 1], 0.0))
        seg = b - a
        n = max(1, int(seg.length / 0.06))
        for k in range(n):
            p = a + seg * ((k + 0.5) / n)
            if gap and (p - Vector((*gap[0], 0.0))).length < gap[1]:
                continue
            hh = h * (0.9 + 0.2 * ((k * 37 + i * 11) % 7) / 7)
            cyl(f"{name}_S{i}_{k}", 0.026, 0.026, hh, (p.x, p.y, hh / 2), mats["wood"], segs=6, smooth=False)
            cyl(f"{name}_T{i}_{k}", 0.026, 0.0, 0.06, (p.x, p.y, hh + 0.03), mats["wood_dark"], segs=6, smooth=False)
        mid = (a + b) / 2
        box(f"{name}_Rail{i}", (seg.length, 0.02, 0.03), (mid.x, mid.y, h * 0.62), mats["rope"], rot=(0, 0, math.atan2(seg.y, seg.x)))


def gate(name, x, y, mats, yaw=0.0, w=0.42, h=0.46):
    """Timber gate with a lintel, carved orange boards and a team banner."""
    c, s = math.cos(yaw), math.sin(yaw)
    for side in (-1, 1):
        px, py = x - side * w / 2 * s, y + side * w / 2 * c
        cyl(f"{name}_Post{side}", 0.04, 0.04, h, (px, py, h / 2), mats["wood_dark"], segs=8)
    box(f"{name}_Lintel", (0.08, w + 0.16, 0.06), (x, y, h + 0.02), mats["door"], rot=(0, 0, yaw))
    box(f"{name}_Banner", (0.01, w * 0.6, 0.12), (x + 0.02 * c, y + 0.02 * s, h - 0.08), mats["team_cloth"], rot=(0, 0, yaw))


def horse(name, x, y, mats, yaw=0.0, coat="horse_bay", saddled=False, grazing=False):
    """Small stocky steppe horse from simple volumes (reads at 1x, 0.5 tile long)."""
    c, s = math.cos(yaw), math.sin(yaw)
    def at(lx, ly, lz):
        return (x + lx * c - ly * s, y + lx * s + ly * c, lz)
    coat_m = mats[coat]
    sphere(f"{name}_Body", 0.1, at(0.0, 0.0, 0.19), coat_m, scale=(1.55, 0.78, 0.82), rot=(0, 0, yaw))
    for lx in (-0.1, 0.1):
        for ly in (-0.045, 0.045):
            rod(f"{name}_Leg{lx}{ly}", at(lx, ly, 0.16), at(lx + (0.01 if lx > 0 else -0.01), ly, 0.0), 0.018, coat_m, segs=6)
            sphere(f"{name}_Hoof{lx}{ly}", 0.02, at(lx, ly, 0.012), mats["hair_black"], scale=(1, 1, 0.7))
    if grazing:
        rod(f"{name}_Neck", at(0.13, 0.0, 0.22), at(0.24, 0.0, 0.08), 0.04, coat_m, segs=8)
        sphere(f"{name}_Head", 0.05, at(0.27, 0.0, 0.05), coat_m, scale=(1.4, 0.75, 0.8), rot=(0, math.radians(50), yaw))
    else:
        rod(f"{name}_Neck", at(0.13, 0.0, 0.22), at(0.2, 0.0, 0.33), 0.042, coat_m, segs=8)
        sphere(f"{name}_Head", 0.05, at(0.25, 0.0, 0.34), coat_m, scale=(1.45, 0.72, 0.8), rot=(0, math.radians(25), yaw))
        rod(f"{name}_Mane", at(0.12, 0.0, 0.27), at(0.19, 0.0, 0.38), 0.02, mats["hair_black"], segs=5)
    rod(f"{name}_Tail", at(-0.15, 0.0, 0.22), at(-0.2, 0.0, 0.07), 0.022, mats["hair_black"], segs=6)
    if saddled:
        box(f"{name}_Saddle", (0.1, 0.13, 0.04), at(0.0, 0.0, 0.27), mats["leather"], rot=(0, 0, yaw))
        box(f"{name}_Blanket", (0.13, 0.17, 0.012), at(0.0, 0.0, 0.255), mats["team_cloth"], rot=(0, 0, yaw))


def hitching_line(name, a, b, mats, h=0.24):
    for k, p in enumerate((a, b)):
        rod(f"{name}_Post{k}", (*p, 0.0), (*p, h), 0.018, mats["wood_dark"])
    rod(f"{name}_Rope", (*a, h * 0.92), (*b, h * 0.92), 0.006, mats["rope"], segs=4)


def ovoo(name, x, y, mats, r=0.22, h=0.30):
    rng = random.Random(7)
    for k in range(46):
        t = k / 46
        rr = r * (1 - t) * (0.7 + 0.3 * rng.random())
        a = rng.random() * 6.283
        sphere(f"{name}_Stone{k}", 0.045 * (1.2 - t * 0.6), (x + rr * math.cos(a), y + rr * math.sin(a), h * t * 0.85 + 0.03),
               mats["stone"], segs=6, rings=4, scale=(1, 0.9, 0.7))
    rod(f"{name}_Pole", (x, y, 0.1), (x, y, h + 0.28), 0.012, mats["wood_dark"])
    for k in range(5):
        a = k * 1.256
        box(f"{name}_Khadag{k}", (0.012, 0.035, 0.16), (x + 0.04 * math.cos(a), y + 0.04 * math.sin(a), h + 0.12),
            mats["khadag"], rot=(math.radians(18) * math.cos(a), math.radians(18) * math.sin(a), a))


def sur_targets(name, x, y, mats, n=9, yaw=0.0):
    """Mongol 'sur' archery target: a low wall of small stacked leather cylinders."""
    c, s = math.cos(yaw), math.sin(yaw)
    for k in range(n):
        lx = (k - (n - 1) / 2) * 0.05
        for row in range(2 if k % 3 else 3):
            cyl(f"{name}_Sur{k}_{row}", 0.022, 0.022, 0.035, (x + lx * c, y + lx * s, 0.02 + row * 0.036),
                mats["leather" if (k + row) % 2 else "cloth_red"], segs=10)


def woodpile(name, x, y, mats, n=7, yaw=0.0):
    c, s = math.cos(yaw), math.sin(yaw)
    for k in range(n):
        row = k // 3
        lx = (k % 3 - 1) * 0.045 + row * 0.022
        cyl(f"{name}_Log{k}", 0.022, 0.022, 0.22, (x - lx * s, y + lx * c, 0.024 + row * 0.04), mats["wood"], segs=8,
            rot=(0.0, math.radians(90), yaw))


def rack(name, x, y, mats, yaw=0.0, n=6, kind="spear"):
    c, s = math.cos(yaw), math.sin(yaw)
    for side in (-1, 1):
        rod(f"{name}_Post{side}", (x + side * 0.16 * c, y + side * 0.16 * s, 0.0), (x + side * 0.16 * c, y + side * 0.16 * s, 0.2), 0.012, mats["wood_dark"])
    rod(f"{name}_Bar", (x - 0.17 * c, y - 0.17 * s, 0.18), (x + 0.17 * c, y + 0.17 * s, 0.18), 0.01, mats["wood_dark"])
    for k in range(n):
        lx = (k - (n - 1) / 2) * 0.05
        bx, by = x + lx * c, y + lx * s
        if kind == "spear":
            rod(f"{name}_Spear{k}", (bx - 0.03 * s, by + 0.03 * c, 0.0), (bx + 0.02 * s, by - 0.02 * c, 0.42), 0.006, mats["wood"], segs=4)
            cyl(f"{name}_Tip{k}", 0.012, 0.0, 0.05, (bx + 0.02 * s, by - 0.02 * c, 0.445), mats["iron"], segs=5)
        else:
            torus(f"{name}_Bow{k}", 0.07, 0.006, (bx, by, 0.12), mats["wood_dark"], segs=12, rot=(math.radians(90), 0.0, yaw))


# ---------------------------------------------------------------------------
# Buildings
# ---------------------------------------------------------------------------

def grouped(origin, s, builder):
    """Run builder() and scale everything it created by s about origin (keeps helpers size-agnostic)."""
    before = set(bpy.data.objects.keys())
    builder()
    o = Vector(origin)
    for obj in bpy.data.objects:
        if obj.name in before:
            continue
        obj.location = o + (obj.location - o) * s
        obj.scale = obj.scale * s


def big_horse(name, x, y, m, s=1.5, **kw):
    grouped((x, y, 0.0), s, lambda: horse(name, x, y, m, **kw))


def big_cart(name, x, y, m, s=1.3, **kw):
    grouped((x, y, 0.0), s, lambda: cart(name, x, y, m, **kw))


def b_house(t, m):
    imperial = t == "imperial"
    ground_pad(2, m, 0.92)
    if imperial:
        cyl("Plinth", 0.84, 0.84, 0.06, (0.0, 0.1, 0.03), m["wood"], segs=40)
        ger("Home", 0.0, 0.1, 0.76, m, t, z=0.06)
        fence("Yard", [(-0.96, -0.3), (-0.96, 0.96), (0.4, 0.96)], m, mat="wood", h=0.14)
        big_cart("Cart", 0.68, -0.68, m, s=1.15, yaw=math.radians(90), length=0.4, width=0.24, load="chest", wheel_r=0.09)
    else:
        ger("Home", 0.0, 0.1, 0.74, m, t)
        big_cart("Cart", 0.7, -0.66, m, s=1.15, yaw=math.radians(100), length=0.4, width=0.24, load="felt", wheel_r=0.09)
        woodpile("Dung", -0.72, -0.62, m, n=6)
    tug("Tug", -0.74, 0.76, 1.05, m, color="white", pennant=True)


def b_storehouse(t, m):
    ground_pad(2, m, 0.92, "earth_light")
    ger("Store", 0.32, 0.36, 0.56, m, t)
    big_cart("CartA", -0.42, -0.18, m, s=1.35, yaw=math.radians(15), load="sacks" if t == "camp" else "chest")
    big_cart("CartB", 0.5, -0.62, m, s=1.2, yaw=math.radians(-10), load="felt", length=0.46, width=0.26, wheel_r=0.1)
    woodpile("Wood", -0.62, 0.62, m, n=9, yaw=math.radians(30))
    for k in range(3):
        sphere(f"Sack{k}", 0.09, (-0.2 + k * 0.13, -0.8, 0.07), m["cloth_ochre"], scale=(1.2, 1, 0.85))


def b_town_center(t, m):
    ground_pad(3, m, 0.95)
    if t == "camp":
        ger_tergen("Khan", 0.1, 0.25, m, t, scale=1.75)
        ger("West", -1.0, -0.95, 0.44, m, t)
        ger("East", 1.08, -0.95, 0.4, m, t)
        for k, (x, y) in enumerate(((-1.25, 0.7), (0.1, -1.3), (1.3, 1.25))):
            tug(f"Tug{k}", x, y, 1.4, m, color="white")
        big_horse("H1", -1.05, 1.15, m, yaw=math.radians(-20), coat="horse_dun", grazing=True)
    else:
        # The khan's palace ger on a timber terrace, two wing gers and a row of white standards.
        box("Terrace", (1.95, 1.95, 0.15), (0.05, 0.22, 0.075), m["wood"])
        box("TerraceTrim", (1.99, 1.99, 0.035), (0.05, 0.22, 0.16), m["door"])
        box("Stairs", (0.5, 0.36, 0.08), (0.55, -0.85, 0.04), m["wood_dark"])
        ger("Palace", 0.05, 0.22, 0.9, m, t, z=0.17, royal=True, scale_h=1.05)
        ger("Wing1", -1.08, -1.05, 0.38, m, t)
        ger("Wing2", 1.12, -1.05, 0.36, m, t)
        for k, x in enumerate((-0.55, -0.25, 0.05, 0.35)):
            tug(f"Nine{k}", x - 0.05, -1.32, 1.3, m, color="white", pennant=(k % 2 == 0))
        palisade("Ring", [(-1.45, -1.45), (1.45, -1.45), (1.45, 1.45), (-1.45, 1.45)], m, h=0.2,
                 gap=((0.0, -1.45), 0.75))


def b_barracks(t, m):
    ground_pad(3, m, 0.95)
    imperial = t == "imperial"
    ger("Captain", -0.45, 0.5, 0.66 if imperial else 0.62, m, t)
    ger("Guard", 0.85, 0.75, 0.48, m, t)
    ger("Mess", -0.95, -0.8, 0.42, m, t)
    rack("Spears", 0.45, -0.4, m, yaw=math.radians(-45))
    rack("Spears2", 0.95, -0.05, m, yaw=math.radians(-45))
    for k in range(3):
        x, y = -0.1 + k * 0.32, -1.05 + k * 0.05
        rod(f"Dummy{k}", (x, y, 0.0), (x, y, 0.36), 0.025, m["wood_dark"])
        sphere(f"DummyHead{k}", 0.075, (x, y, 0.36), m["hay"], scale=(1, 1, 1.3))
    tug("War", 0.1, -0.25, 1.45, m, color="black")
    tug("War2", 1.25, -1.05, 1.15, m, color="black")
    if imperial:
        palisade("Ring", [(-1.45, -1.45), (1.45, -1.45), (1.45, 1.45), (-1.45, 1.45)], m, h=0.26, gap=((0.45, -1.45), 0.42))
        gate("Gate", 0.45, -1.45, m, yaw=math.radians(90), w=0.6, h=0.52)
    else:
        fence("Line", [(-1.4, -1.4), (1.4, -1.4), (1.4, 1.4)], m, h=0.15)


def b_archery_range(t, m):
    ground_pad(3, m, 0.95, "earth_light")
    ger("Bowyer", -0.75, 0.78, 0.58, m, t)
    grouped((0.8, 0.55, 0.0), 1.6, lambda: sur_targets("SurA", 0.8, 0.55, m, n=11, yaw=math.radians(-45)))
    grouped((1.1, -0.3, 0.0), 1.6, lambda: sur_targets("SurB", 1.1, -0.3, m, n=9, yaw=math.radians(-45)))
    hitching_line("Line", (-1.05, -0.55), (0.15, -1.25), m, h=0.18)
    grouped((-0.35, -0.1, 0.0), 1.4, lambda: rack("Bows", -0.35, -0.1, m, yaw=math.radians(-45), kind="bow"))
    for k in range(4):
        cyl(f"Quiver{k}", 0.035, 0.04, 0.18, (-0.1 + k * 0.1, -0.55 - k * 0.05, 0.09), m["leather"], segs=8)
    tug("Mark", 1.25, 1.2, 1.3, m, color="white")
    if t == "imperial":
        ger("Judge", 0.25, 1.1, 0.38, m, t)
        palisade("Back", [(1.45, -1.45), (1.45, 1.45), (-1.45, 1.45)], m, h=0.26, closed=False)
    else:
        fence("Back", [(1.4, -1.4), (1.4, 1.4), (-1.4, 1.4)], m, h=0.15)


def b_stable(t, m):
    ground_pad(3, m, 0.95, "earth_light")
    imperial = t == "imperial"
    corral = [(-1.4, -1.4), (0.5, -1.4), (0.5, 0.15), (-1.4, 0.15)]
    if imperial:
        palisade("Corral", corral, m, h=0.24, gap=((0.5, -0.6), 0.22))
    else:
        fence("Corral", corral, m, closed=True, h=0.16)
    big_horse("HA", -0.9, -0.95, m, yaw=math.radians(20), coat="horse_dun", grazing=True)
    big_horse("HB", -0.2, -0.55, m, yaw=math.radians(-60), coat="horse_bay")
    big_horse("HC", -0.95, -0.25, m, yaw=math.radians(160), coat="horse_grey", grazing=True)
    hitching_line("Uyaa", (0.85, -1.2), (1.3, 0.25), m, h=0.3)
    big_horse("HD", 1.0, -0.75, m, yaw=math.radians(160), coat="horse_bay", saddled=True)
    big_horse("HE", 1.15, -0.15, m, yaw=math.radians(165), coat="horse_dun", saddled=True)
    ger("Herders", -0.6, 0.88, 0.56, m, t)
    sphere("HayStack", 0.3, (0.6, 1.05, 0.15), m["hay"], scale=(1, 1, 0.8))
    box("Trough", (0.5, 0.12, 0.08), (0.05, -1.05, 0.04), m["wood"], rot=(0, 0, math.radians(90)))
    tug("Herd", 1.3, 1.25, 1.3, m, color="white")


def b_tech_center(t, m):
    """Council of elders and scribes: a great council ger, a scribes' ger, hearth and ovoo shrine."""
    ground_pad(3, m, 0.95)
    imperial = t == "imperial"
    z = 0.0
    if imperial:
        z = 0.08
        box("Deck", (2.0, 1.5, 0.08), (0.1, 0.4, 0.04), m["wood"])
    ger("Council", -0.3, 0.35, 0.72, m, t, z=z, royal=imperial)
    ger("Scribes", 0.95, 0.6, 0.48, m, t, z=z)
    grouped((0.9, -0.8, 0.0), 1.35, lambda: ovoo("Ovoo", 0.9, -0.8, m))
    cyl("Hearth", 0.16, 0.18, 0.07, (-0.55, -0.85, 0.035), m["stone"], segs=12)
    sphere("Fire", 0.09, (-0.55, -0.85, 0.09), m["ember"], scale=(1, 1, 0.6))
    big_cart("Scrolls", -1.05, -0.3, m, s=1.2, yaw=math.radians(80), load="chest", length=0.46, width=0.26, wheel_r=0.1)
    tug("Wise", 0.15, -1.2, 1.35, m, color="white")


def b_market(t, m):
    ground_pad(3, m, 0.95, "earth_light")
    stalls = ((-0.65, -0.6), (0.4, -0.85), (-0.85, 0.45))
    cloth = ("team_cloth", "cloth_red", "cloth_ochre")
    for k, (x, y) in enumerate(stalls):
        for dx, dy in ((-0.27, -0.22), (0.27, -0.22), (-0.27, 0.22), (0.27, 0.22)):
            rod(f"Stall{k}_{dx}{dy}", (x + dx, y + dy, 0.0), (x + dx, y + dy, 0.42), 0.013, m["wood_dark"], segs=5)
        box(f"Awning{k}", (0.64, 0.56, 0.025), (x, y, 0.43), m[cloth[k]], rot=(math.radians(8), 0, 0))
        for j in range(3):
            box(f"Bale{k}{j}", (0.15, 0.13, 0.11), (x - 0.16 + j * 0.16, y, 0.055), m["felt_dark" if j % 2 else "cloth_red"])
    ger("Merchant", 0.8, 0.65, 0.56, m, t)
    big_cart("Caravan", 1.05, -0.35, m, s=1.3, yaw=math.radians(-80), load="sacks")
    big_cart("Caravan2", 0.0, 0.45, m, s=1.3, yaw=math.radians(10), load="felt", length=0.5, width=0.28, wheel_r=0.11)
    tug("Trade", -1.25, -1.25, 1.25, m, color="white")
    if t == "imperial":
        palisade("Ring", [(-1.45, 1.45), (1.45, 1.45), (1.45, -1.45)], m, h=0.22, closed=False)


def b_workshop(t, m):
    ground_pad(3, m, 0.95)
    ger("Smiths", -0.6, 0.7, 0.6, m, t)
    fx, fy = 0.5, -0.2
    for dx, dy in ((-0.36, -0.32), (0.36, -0.32), (-0.36, 0.32), (0.36, 0.32)):
        rod(f"Forge_{dx}{dy}", (fx + dx, fy + dy, 0.0), (fx + dx, fy + dy, 0.48), 0.018, m["wood_dark"], segs=5)
    box("Canopy", (0.86, 0.8, 0.035), (fx, fy, 0.49), m["felt_dark"], rot=(math.radians(10), 0, 0))
    box("Hearth", (0.32, 0.26, 0.16), (fx - 0.05, fy + 0.1, 0.08), m["stone"])
    sphere("Coals", 0.09, (fx - 0.05, fy + 0.1, 0.16), m["ember"], scale=(1.2, 1, 0.4))
    box("Anvil", (0.14, 0.07, 0.08), (fx + 0.15, fy - 0.18, 0.12), m["iron"])
    cyl("Stump", 0.055, 0.06, 0.08, (fx + 0.15, fy - 0.18, 0.04), m["wood"], segs=8)
    for k in range(3):
        wheel(f"Spare{k}", -0.85 + k * 0.22, -0.7, 0.15, 0.15, m, math.radians(45))
    big_cart("Frame", 0.75, 0.95, m, s=1.25, yaw=math.radians(-20), load=None, length=0.6, width=0.32)
    woodpile("Timber", -1.1, -0.1, m, n=9, yaw=math.radians(70))
    tug("Craft", 1.25, -1.2, 1.25, m, color="black")


def b_monastery(t, m):
    """Ger-temple of the steppe faith beside an ovoo cairn with blue khadag scarves and prayer flags."""
    ground_pad(3, m, 0.95, "earth_light")
    imperial = t == "imperial"
    z = 0.0
    if imperial:
        z = 0.12
        box("Platform", (1.8, 1.8, 0.12), (0.0, 0.3, 0.06), m["stone"])
    ger("Temple", 0.0, 0.3, 0.8, m, t, z=z, royal=True)
    grouped((-0.95, -0.7, 0.0), 1.4, lambda: ovoo("Ovoo", -0.95, -0.7, m, r=0.28, h=0.38))
    ovoo("Ovoo2", 1.0, -0.9, m, r=0.18, h=0.26)
    for k in range(4):
        x, y = polar(0.0, 0.3, 1.25, math.radians(-150 + k * 40))
        tug(f"Prayer{k}", x, y, 1.05, m, color="white", pennant=False)
        box(f"Flag{k}", (0.012, 0.16, 0.11), (x, y + 0.09, 0.9), m["khadag" if k % 2 else "cloth_ochre"])
    cyl("Censer", 0.08, 0.065, 0.13, (0.55, -0.7, 0.065), m["gold"], segs=12)
    box("Altar", (0.46, 0.22, 0.15), (0.45, -0.5, 0.075), m["door"], rot=(0, 0, math.radians(-30)))


def b_ordu(t, m):
    """The khan's ordu: a golden ger-tergen inside a ring of wagons, the Mongol unique building."""
    ground_pad(3, m, 0.96)
    ger_tergen("Golden", 0.0, 0.2, m, t, scale=1.55)
    for k in range(6):
        a = math.radians(-125 + k * 50)
        x, y = polar(0.0, 0.05, 1.28, a)
        big_cart(f"Ring{k}", x, y, m, s=1.2, yaw=a + math.pi / 2, load="felt" if k % 2 else "chest", length=0.44, width=0.24, wheel_r=0.09)
    tug("Sulde", 0.8, -0.85, 1.55, m, color="black")
    tug("Peace", -0.85, -0.7, 1.4, m, color="white")


def b_tower(t, m):
    ground_pad(2, m, 0.8)
    imperial = t == "imperial"
    h = 1.55 if imperial else 1.3
    leg = 0.42
    for dx, dy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        rod(f"Leg{dx}{dy}", (dx * leg * 1.2, dy * leg * 1.2, 0.0), (dx * leg * 0.85, dy * leg * 0.85, h), 0.04, m["wood"])
    for z in (h * 0.3, h * 0.62):
        sc = leg * (1.2 - 0.35 * z / h)
        corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
        for k in range(4):
            (ax, ay), (bx, by) = corners[k], corners[(k + 1) % 4]
            rod(f"Brace{z:.2f}{k}", (ax * sc, ay * sc, z), (bx * sc, by * sc, z), 0.016, m["wood_dark"], segs=5)
    box("Deck", (0.92, 0.92, 0.06), (0.0, 0.0, h), m["wood"])
    grouped((0.0, 0.0, 0.0), 1.0, lambda: fence("Parapet", [(-0.44, -0.44), (0.44, -0.44), (0.44, 0.44), (-0.44, 0.44)], m,
                                                   h=0.14, closed=True, posts_every=0.12, mat="wicker"))
    for obj in [o for o in bpy.data.objects if o.name.startswith("Parapet")]:
        obj.location.z += h + 0.03
    for dx, dy in ((-0.36, -0.36), (0.36, -0.36), (-0.36, 0.36), (0.36, 0.36)):
        rod(f"RoofPost{dx}{dy}", (dx, dy, h), (dx, dy, h + 0.38), 0.016, m["wood_dark"], segs=5)
    cyl("LookoutRoof", 0.64, 0.11, 0.28, (0.0, 0.0, h + 0.52), m["felt_cap"], segs=32)
    cyl("LookoutBand", 0.65, 0.58, 0.06, (0.0, 0.0, h + 0.41), m["team"], segs=32)
    torus("LookoutCrown", 0.11, 0.02, (0.0, 0.0, h + 0.66), m["wood"])
    tug("Signal", 0.42, -0.42, 0.75, m, color="black", z=h)
    rod("Ladder", (0.75, -0.75, 0.0), (0.42, -0.42, h), 0.016, m["wood"], segs=4)
    if imperial:
        cyl("Drum", 0.1, 0.1, 0.12, (-0.18, 0.12, h + 0.09), m["leather"], segs=16)


def b_fortress(t, m):
    """Great ordu fortress: palisade ring around the khan's ger, timber gate and felt-roofed watch posts."""
    ground_pad(4, m, 0.96)
    s = 1.9
    palisade("Outer", [(-s, -s), (s, -s), (s, s), (-s, s)], m, h=0.5, gap=((0.55, -s), 0.4))
    gate("Gate", 0.55, -s, m, yaw=math.radians(90), w=0.7, h=0.68)
    for k, (x, y) in enumerate(((-s, -s), (s, -s), (s, s), (-s, s))):
        for dx, dy in ((-0.14, -0.14), (0.14, -0.14), (-0.14, 0.14), (0.14, 0.14)):
            rod(f"Post{k}{dx}{dy}", (x + dx, y + dy, 0.0), (x + dx, y + dy, 0.95), 0.03, m["wood"])
        box(f"PostDeck{k}", (0.42, 0.42, 0.05), (x, y, 0.95), m["wood_dark"])
        cyl(f"PostRoof{k}", 0.34, 0.06, 0.22, (x, y, 1.14), m["felt_cap"], segs=24)
        cyl(f"PostBand{k}", 0.35, 0.3, 0.05, (x, y, 1.05), m["team"], segs=24)
    ger("Khan", -0.15, 0.35, 0.98, m, "imperial", royal=True, scale_h=1.08)
    ger("GuardA", 1.1, 1.05, 0.5, m, t)
    ger("GuardB", -1.15, -0.95, 0.5, m, t)
    ger("GuardC", 1.2, -0.55, 0.42, m, t)
    tug("SuldeA", 0.2, -1.2, 1.6, m, color="black")
    tug("SuldeB", -0.4, -1.45, 1.4, m, color="black")
    big_cart("Supply", -1.3, 1.1, m, s=1.3, yaw=math.radians(20), load="chest")


BUILDINGS = {
    "house": (2, b_house),
    "storehouse": (2, b_storehouse),
    "town_center": (3, b_town_center),
    "barracks": (3, b_barracks),
    "archery_range": (3, b_archery_range),
    "stable": (3, b_stable),
    "tech_center": (3, b_tech_center),
    "market": (3, b_market),
    "workshop": (3, b_workshop),
    "monastery": (3, b_monastery),
    "ordu": (3, b_ordu),
    "tower": (2, b_tower),
    "fortress": (4, b_fortress),
}
TIERS = ("camp", "imperial")
MAX_H = {"tower": 2.5, "fortress": 2.0, "town_center": 1.9, "ordu": 1.9}


# ---------------------------------------------------------------------------
# Render
# ---------------------------------------------------------------------------

def shadow_catcher(size):
    bpy.ops.mesh.primitive_plane_add(size=size * 3.0, location=(0.0, 0.0, -0.001))
    plane = bpy.context.active_object
    plane.name = "ShadowCatcher"
    plane.is_shadow_catcher = True
    return plane


def render(key, tier, samples=96):
    size, fn = BUILDINGS[key]
    common.reset_scene()
    hmax = MAX_H.get(key, 1.75)
    res_x = int(128 * size + 96)
    res_y = int(64 * size + common.HEIGHT_PX * PX_SCALE * hmax + 96)
    target_z = hmax * 0.42
    info = common.setup_isometric_render(res_x, res_y, px_scale=PX_SCALE, target_z=target_z, samples=samples)
    scene = info["scene"]
    scene.cycles.use_denoising = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.62, 0.72, 0.86, 1.0)
    random.seed(key + tier)
    mats = materials(tier)
    fn(tier, mats)

    name = f"mongols-{key}-{tier}"
    os.makedirs(OUT_SOURCE, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_SOURCE, name + ".blend"), compress=True)
    backup = os.path.join(OUT_SOURCE, name + ".blend1")
    if os.path.exists(backup):
        os.remove(backup)
    os.makedirs(WORK, exist_ok=True)
    beauty = os.path.join(WORK, name + "_beauty.png")
    mask = os.path.join(WORK, name + "_mask.png")
    scene.render.filepath = beauty
    bpy.ops.render.render(write_still=True)
    scene.cycles.use_denoising = False
    _render_mask(scene, mask)
    common.save_json(os.path.join(WORK, name + "_meta.json"), {
        "id": name, "key": key, "tier": tier, "size": size, "tiles": size * 2,
        "ox": info["ox"], "oy": info["oy"], "px_scale": PX_SCALE, "res_x": res_x, "res_y": res_y,
    })
    print("RENDERED", name)


def _render_mask(scene, mask_path, samples=16):
    hold = common._get_or_make_holdout_mat()
    white = common._get_or_make_team_white_mat()
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        for slot in obj.material_slots:
            slot.material = white if (slot.material and slot.material.get("is_team")) else hold
    scene.cycles.samples = samples
    scene.render.filepath = mask_path
    bpy.ops.render.render(write_still=True)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["all"]
    keys = list(BUILDINGS) if not argv or argv[0] == "all" else [argv[0]]
    tiers = TIERS if len(argv) < 2 else [argv[1]]
    samples = int(argv[2]) if len(argv) > 2 else 96
    for key in keys:
        for tier in tiers:
            render(key, tier, samples)


if __name__ == "__main__":
    main()
