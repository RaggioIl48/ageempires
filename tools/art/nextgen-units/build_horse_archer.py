"""Build, rig, animate, and render the Next-Generation Mongol Horse Archer (oga8):
  - 12th-13th century Mongol Empire steppe horse archer
  - Anatomically proportioned compact Mongolian steppe horse with 3-segment articulated legs
  - True 2-beat diagonal trot (walk) and 4-beat asymmetric gallop (run & charge)
  - Mongol rider with deel coat, lacquered lamellar cuirass, conical helmet + aventail,
    birch-bark quiver with fletched arrows, and asymmetric composite recurve bow
  - Includes stationary horseback 'attack' AND galloping 'charge' (firing on the move)

Usage:
  blender --background --factory-startup --python build_horse_archer.py
  blender --background --factory-startup --python build_horse_archer.py -- --preview
"""

import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
sys.path.insert(0, HERE)

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector
import common

BOX_SIZE = 280
PX_SCALE = 1.24
TARGET_Z = 1.05

# Horse leg segment lengths (upper + cannon + hoof/pastern)
H_UPPER = 0.42
H_LOWER = 0.36
H_HOOF_H = 0.14


def _empty(name: str, parent=None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    if parent:
        obj.parent = parent
    obj.location = loc
    obj.rotation_euler = rot
    return obj


def _solve_horse_leg_ik(hip_pos: Vector, hoof_pos: Vector, bend_sign: float):
    """Solve 2-bone horse leg IK in local YZ plane.
    bend_sign = +1 for front legs (carpus/knee bends slightly backward +Y, or slight forward arc;
    actually horse front knee bends BACKWARD +Y, and hind hock bends BACKWARD +Y while stifle is forward -Y).
    Wait: for front leg, knee is near midpoint and folds BACKWARD (+Y).
    For hind leg, hock is lower and folds BACKWARD (+Y), which means upper femur swings FORWARD (-Y) and tibia swings BACKWARD (+Y)!
    Wait: in _solve_leg_ik, theta - alpha puts knee FORWARD (-Y), theta + alpha puts knee BACKWARD (+Y).
    Actually for a horse:
      - Front knee (carpus): bends BACKWARD (+Y) when lifted! So alpha adds +alpha -> hip_x = theta + alpha, knee_x = -knee_bend.
      - Hind hock: points BACKWARD (+Y), while the thigh goes slightly forward (-Y) to the stifle! So hip_x = theta - alpha, knee_x = +knee_bend (exact same as human knee!).
    """
    d = hoof_pos - hip_pos
    dy = d.y
    # Target the fetlock just above the hoof (Z + H_HOOF_H)
    dz = d.z + H_HOOF_H
    dist = min(H_UPPER + H_LOWER - 0.015, max(0.24, math.hypot(dy, dz)))
    theta_target = math.atan2(dy, -dz)
    cos_hip = max(-1.0, min(1.0, (H_UPPER ** 2 + dist ** 2 - H_LOWER ** 2) / (2.0 * H_UPPER * dist)))
    alpha = math.acos(cos_hip)
    cos_knee = max(-1.0, min(1.0, (H_UPPER ** 2 + H_LOWER ** 2 - dist ** 2) / (2.0 * H_UPPER * H_LOWER)))
    knee_bend = math.pi - math.acos(cos_knee)
    if bend_sign > 0:
        # Front leg: knee bends backward (+Y)
        hip_x = theta_target + alpha
        knee_x = -knee_bend
    else:
        # Hind leg: femur forward (-Y), tibia backward (+Y)
        hip_x = theta_target - alpha
        knee_x = knee_bend
    return hip_x, knee_x


def _build_horse_and_rider_rig(mats: dict):
    """Build articulated Mongolian steppe horse + seated Mongol horse archer."""
    root = _empty("UnitRoot")
    # Horse body center at withers/barrel height ~1.06m
    horse_body = _empty("HorseBody", parent=root, loc=(0.0, 0.0, 1.06))

    # --- Sculpted Horse Barrel (Chest -> Ribcage -> Saddle Back -> Croup -> Rump) ---
    barrel_stations = [
        ((0.0, -0.60, -0.04), 0.16, 0.19),
        ((0.0, -0.44, -0.02), 0.24, 0.28),
        ((0.0, -0.18, -0.03), 0.25, 0.30),
        ((0.0, 0.08, -0.02), 0.23, 0.27),
        ((0.0, 0.36, 0.01), 0.24, 0.28),
        ((0.0, 0.58, -0.01), 0.17, 0.21),
        ((0.0, 0.67, -0.05), 0.07, 0.09),
    ]
    common.add_lofted_tube("HorseBarrel", barrel_stations, 14, mats["horse_bay"], parent=horse_body)

    # --- Horse Neck, Mane, & Sculpted Head ---
    neck = _empty("HorseNeck", parent=horse_body, loc=(0.0, -0.46, 0.10))
    neck_stations = [
        ((0.0, 0.04, -0.06), 0.15, 0.19),
        ((0.0, -0.12, 0.14), 0.12, 0.16),
        ((0.0, -0.24, 0.34), 0.10, 0.13),
        ((0.0, -0.32, 0.48), 0.09, 0.11),
    ]
    common.add_lofted_tube("HorseNeckMesh", neck_stations, 12, mats["horse_bay"], parent=neck)

    # Flowing dark horse mane along dorsal crest of neck
    mane_stations = [
        ((0.03, 0.06, 0.04), 0.04, 0.06),
        ((0.04, -0.08, 0.24), 0.045, 0.07),
        ((0.04, -0.20, 0.42), 0.04, 0.06),
        ((0.03, -0.30, 0.53), 0.03, 0.045),
    ]
    common.add_lofted_tube("HorseMane", mane_stations, 8, mats["horse_mane"], parent=neck)

    head_piv = _empty("HorseHead", parent=neck, loc=(0.0, -0.32, 0.50))
    head_stations = [
        ((0.0, 0.04, 0.02), 0.095, 0.115),
        ((0.0, -0.08, -0.04), 0.092, 0.112),
        ((0.0, -0.24, -0.15), 0.062, 0.076),
        ((0.0, -0.37, -0.24), 0.052, 0.058),
    ]
    common.add_lofted_tube("HorseHeadMesh", head_stations, 10, mats["horse_bay"], parent=head_piv)
    common.add_sphere("HorseMuzzle", 0.056, 10, 8, (0.0, -0.38, -0.25), mats["horse_muzzle"], parent=head_piv, scale=(0.95, 1.1, 0.95))
    # Alert pointed ears + leather bridle + bit rings
    for side in (-1, 1):
        common.add_tapered_box(
            f"HorseEar_{side}", 0.04, 0.045, 0.014, 0.016, 0.11,
            (side * 0.062, 0.01, 0.09), mats["horse_bay"], parent=head_piv,
            rot=(math.radians(-10.0), side * math.radians(14.0), 0.0),
        )
        common.add_cyl(
            f"BridleBit_{side}", 0.022, 0.022, 0.015, 8,
            (side * 0.055, -0.33, -0.22), mats["bronze_trim"], parent=head_piv,
            rot=(0.0, math.radians(90.0), 0.0),
        )
    common.add_cyl("BridleNoseband", 0.066, 0.066, 0.032, 10, (0.0, -0.26, -0.17), mats["leather_steppe"], parent=head_piv, rot=(math.radians(56.0), 0.0, 0.0))
    common.add_cyl("BridleCrown", 0.105, 0.105, 0.028, 10, (0.0, -0.02, 0.03), mats["leather_steppe"], parent=head_piv, rot=(math.radians(58.0), 0.0, 0.0))

    # --- Flowing Articulated Horse Tail (graceful S-curve drape) ---
    tail_base = _empty("HorseTail", parent=horse_body, loc=(0.0, 0.64, 0.06))
    tail_stations = [
        ((0.0, 0.0, 0.0), 0.042, 0.042),
        ((0.0, 0.11, -0.06), 0.056, 0.056),
        ((0.0, 0.21, -0.24), 0.062, 0.058),
        ((0.0, 0.25, -0.48), 0.046, 0.044),
        ((0.0, 0.22, -0.72), 0.018, 0.018),
    ]
    common.add_lofted_tube("HorseTailMesh", tail_stations, 8, mats["horse_mane"], parent=tail_base)

    # Leather bridle reins tucked cleanly along horse jaw/neck (never floating in air)
    for side in (-1, 1):
        rein_st = [
            ((side * 0.058, -0.32, -0.22), 0.009, 0.009),
            ((side * 0.088, -0.15, -0.16), 0.009, 0.009),
            ((side * 0.105, 0.02, -0.05), 0.009, 0.009),
        ]
        common.add_lofted_tube(f"HorseRein_{side}", rein_st, 6, mats["leather_steppe"], parent=head_piv)

    # --- Team-Colored Shabrack (Saddle Blanket) & High-Cantle Mongol Saddle ---
    # Bold draped blanket over barrel flanks so team color reads strongly from all 8 angles
    shabrack_stations = [
        ((0.0, -0.30, -0.08), 0.295, 0.32),
        ((0.0, -0.06, -0.10), 0.290, 0.34),
        ((0.0, 0.22, -0.08), 0.285, 0.31),
    ]
    common.add_lofted_tube("TeamShabrack", shabrack_stations, 14, mats["team_saddle"], parent=horse_body)
    # Leather saddle base + high pommel & cantle
    common.add_box("SaddleSeat", (0.34, 0.42, 0.08), (0.0, -0.05, 0.23), mats["leather_steppe"], parent=horse_body, bevel=0.02)
    common.add_box("SaddlePommel", (0.28, 0.07, 0.16), (0.0, -0.23, 0.30), mats["bronze_trim"], parent=horse_body, rot=(math.radians(-16.0), 0.0, 0.0), bevel=0.015)
    common.add_box("SaddleCantle", (0.30, 0.07, 0.18), (0.0, 0.14, 0.31), mats["leather_steppe"], parent=horse_body, rot=(math.radians(18.0), 0.0, 0.0), bevel=0.015)
    # Belly girth strap
    common.add_cyl("SaddleGirth", 0.262, 0.262, 0.065, 14, (0.0, -0.14, -0.03), mats["leather_steppe"], parent=horse_body, rot=(math.radians(90.0), 0.0, 0.0))

    # --- Four 3-Segment Articulated Horse Legs ---
    legs = {}
    leg_specs = [
        ("fl", (0.16, -0.44, -0.14), +1.0, 0.085),
        ("fr", (-0.16, -0.44, -0.14), +1.0, 0.085),
        ("bl", (0.17, 0.44, -0.12), -1.0, 0.105),
        ("br", (-0.17, 0.44, -0.12), -1.0, 0.105),
    ]
    for key, hip_loc, bend_sign, top_r in leg_specs:
        hip = _empty(f"H_{key}_Hip", parent=horse_body, loc=hip_loc)
        knee = _empty(f"H_{key}_Knee", parent=hip, loc=(0.0, 0.0, -H_UPPER))
        hoof = _empty(f"H_{key}_Hoof", parent=knee, loc=(0.0, 0.0, -H_LOWER))

        # Smooth shoulder/haunch & knee/hock joint spheres to eliminate seam gaps at gallop
        common.add_sphere(f"H_{key}_HipCap", top_r * 1.18, 10, 8, (0.0, 0.0, 0.02), mats["horse_bay"], parent=hip, scale=(0.92, 1.15, 1.12))
        common.add_sphere(f"H_{key}_KneeCap", 0.052, 8, 6, (0.0, 0.0, 0.0), mats["horse_bay"], parent=knee)

        upper_st = [
            ((0.0, 0.0, 0.06), top_r * 1.05, top_r * 1.22),
            ((0.0, 0.0, -H_UPPER * 0.55), top_r * 0.72, top_r * 0.80),
            ((0.0, 0.0, -H_UPPER), 0.048, 0.052),
        ]
        common.add_lofted_tube(f"H_{key}_UpperMesh", upper_st, 10, mats["horse_bay"], parent=hip)

        lower_st = [
            ((0.0, 0.0, 0.02), 0.046, 0.050),
            ((0.0, 0.0, -H_LOWER * 0.6), 0.036, 0.040),
            ((0.0, 0.0, -H_LOWER), 0.040, 0.044),
        ]
        common.add_lofted_tube(f"H_{key}_LowerMesh", lower_st, 8, mats["horse_bay"], parent=knee)

        # Pastern & dark horn hoof grounded cleanly at local Z = -H_HOOF_H
        common.add_cyl(
            f"H_{key}_Pastern", 0.038, 0.044, H_HOOF_H * 0.55, 8,
            (0.0, -0.015, -H_HOOF_H * 0.28), mats["horse_bay"], parent=hoof,
            rot=(math.radians(-12.0), 0.0, 0.0),
        )
        common.add_cyl(
            f"H_{key}_HoofMesh", 0.048, 0.058, H_HOOF_H * 0.52, 10,
            (0.0, -0.030, -H_HOOF_H * 0.74), mats["horse_hoof"], parent=hoof,
        )
        legs[key] = {"hip": hip, "knee": knee, "hoof": hoof, "hip_loc": Vector(hip_loc), "bend": bend_sign}

    # --- Seated Mongol Rider Rig ---
    rider_pelvis = _empty("RiderPelvis", parent=horse_body, loc=(0.0, -0.04, 0.30))
    rider_torso = _empty("RiderTorso", parent=rider_pelvis, loc=(0.0, 0.0, 0.10))
    rider_head = _empty("RiderHead", parent=rider_torso, loc=(0.0, 0.0, 0.46))

    # Seated legs wrapping horse barrel + stirrups
    for side, sx in [("L", 1.0), ("R", -1.0)]:
        r_hip = _empty(f"R_{side}_Hip", parent=rider_pelvis, loc=(sx * 0.17, 0.0, -0.02), rot=(math.radians(-42.0), sx * math.radians(-16.0), 0.0))
        r_knee = _empty(f"R_{side}_Knee", parent=r_hip, loc=(0.0, 0.0, -0.34), rot=(math.radians(56.0), 0.0, 0.0))
        common.add_cyl(f"R_{side}_Thigh", 0.095, 0.078, 0.34, 10, (0, 0, -0.17), mats["team_fabric"], parent=r_hip)
        common.add_cyl(f"R_{side}_Boot", 0.070, 0.056, 0.34, 10, (0, 0, -0.17), mats["leather_steppe"], parent=r_knee)
        common.add_box(f"R_{side}_BootFoot", (0.09, 0.18, 0.065), (0, -0.04, -0.34), mats["leather_steppe"], parent=r_knee, bevel=0.01)
        common.add_box(f"R_{side}_Stirrup", (0.105, 0.04, 0.08), (0, -0.02, -0.34), mats["steel_mongol"], parent=r_knee)

    # Team-colored Deel wrap coat + fur trim + waist sash
    common.add_cyl("DeelSkirt", 0.24, 0.19, 0.28, 12, (0, 0, -0.03), mats["team_fabric"], parent=rider_pelvis)
    common.add_cyl("DeelSash", 0.20, 0.20, 0.075, 12, (0, 0, 0.08), mats["deel_trim"], parent=rider_pelvis)
    common.add_cyl("TorsoDeel", 0.185, 0.225, 0.43, 12, (0, 0, 0.20), mats["team_fabric"], parent=rider_torso)

    # Lacquered Lamellar Cuirass (chest/back armor over the deel) + shoulder lames
    common.add_cyl("LamellarCuirass", 0.198, 0.235, 0.34, 12, (0, 0, 0.21), mats["lamellar_dark"], parent=rider_torso)
    # Visible team-colored overlapping deel collar & chest lapel strip
    common.add_box("DeelLapel", (0.16, 0.045, 0.24), (-0.05, -0.215, 0.25), mats["team_fabric"], parent=rider_torso, rot=(0.0, math.radians(-18.0), 0.0))
    common.add_cyl("FurCollar", 0.20, 0.18, 0.07, 12, (0, 0.01, 0.41), mats["fur_steppe"], parent=rider_torso)

    # Birch-bark & leather Quiver (Saadak) with white-fletched arrows on right hip (-X)
    quiver = _empty("Quiver", parent=rider_pelvis, loc=(-0.22, 0.06, 0.08), rot=(math.radians(-26.0), math.radians(16.0), 0.0))
    common.add_tapered_box("QuiverBody", 0.08, 0.11, 0.10, 0.13, 0.36, (0, 0, -0.14), mats["quiver_birch"], parent=quiver)
    common.add_box("QuiverRim", (0.11, 0.14, 0.045), (0, 0, 0.22), mats["leather_steppe"], parent=quiver)
    for ia in range(4):
        ax_o = -0.025 + ia * 0.018
        ay_o = -0.02 + (ia % 2) * 0.035
        common.add_cyl(f"QArrow_{ia}", 0.008, 0.008, 0.22, 6, (ax_o, ay_o, 0.28), mats["bow_wood"], parent=quiver)
        common.add_box(f"QFletch_{ia}", (0.028, 0.012, 0.08), (ax_o, ay_o, 0.37), mats["fletching"], parent=quiver)

    # Bowcase (Gorytos) on left hip (+X)
    common.add_box("Bowcase", (0.06, 0.18, 0.28), (0.21, 0.06, -0.02), mats["leather_steppe"], parent=rider_pelvis, rot=(math.radians(-18.0), math.radians(-12.0), 0.0), bevel=0.01)

    # Rider Head + Conical Iron Mongol Helmet with upturned brim, neck-guard & team tuft
    common.add_cyl("R_Neck", 0.064, 0.072, 0.12, 10, (0, 0, 0.03), mats["skin_steppe"], parent=rider_head)
    common.add_sphere("R_Skull", 0.128, 12, 10, (0, -0.01, 0.13), mats["skin_steppe"], parent=rider_head, scale=(0.98, 1.0, 1.08))
    common.add_box("R_Mustache", (0.095, 0.035, 0.03), (0, -0.125, 0.08), mats["hair_dark"], parent=rider_head)

    helm_st = [
        ((0.0, 0.0, 0.14), 0.144, 0.150),
        ((0.0, 0.0, 0.22), 0.124, 0.130),
        ((0.0, 0.0, 0.30), 0.074, 0.078),
        ((0.0, 0.0, 0.36), 0.018, 0.018),
    ]
    common.add_lofted_tube("MongolHelmBowl", helm_st, 14, mats["steel_mongol"], parent=rider_head)
    # Upturned fur/bronze brow brim + open-front lamellar neck-guard (aventail) revealing face
    common.add_cyl("MongolHelmBrim", 0.156, 0.145, 0.048, 14, (0, -0.012, 0.155), mats["fur_steppe"], parent=rider_head)
    common.add_box("MongolHelmVisor", (0.14, 0.050, 0.030), (0, -0.142, 0.145), mats["bronze_trim"], parent=rider_head)
    # 3-piece back & side aventail flaps leaving the front face cleanly visible
    common.add_box("MongolAventailBack", (0.24, 0.055, 0.155), (0.0, 0.125, 0.065), mats["lamellar_dark"], parent=rider_head, bevel=0.01)
    for side in (-1, 1):
        common.add_box(f"MongolAventailSide_{side}", (0.050, 0.165, 0.155), (side * 0.132, 0.035, 0.065), mats["lamellar_dark"], parent=rider_head, bevel=0.01)
    # Tall finial spike + bold team-colored horsehair tuft on helmet apex
    common.add_cyl("MongolFinial", 0.018, 0.008, 0.09, 8, (0, 0, 0.39), mats["bronze_trim"], parent=rider_head)
    common.add_tapered_box("MongolHelmTuft", 0.065, 0.065, 0.032, 0.032, 0.13, (0, 0.01, 0.41), mats["team_fabric"], parent=rider_head, rot=(math.radians(14.0), 0, 0))

    # --- Rider Arms ---
    l_sh = _empty("R_L_Shoulder", parent=rider_torso, loc=(0.22, 0.0, 0.38))
    l_el = _empty("R_L_Elbow", parent=l_sh, loc=(0.02, 0.0, -0.25))
    l_ha = _empty("R_L_Hand", parent=l_el, loc=(0.0, 0.0, -0.23))

    r_sh = _empty("R_R_Shoulder", parent=rider_torso, loc=(-0.22, 0.0, 0.38))
    r_el = _empty("R_R_Elbow", parent=r_sh, loc=(-0.02, 0.0, -0.25))
    r_ha = _empty("R_R_Hand", parent=r_el, loc=(0.0, 0.0, -0.23))

    for side, sh, el, ha in [("L", l_sh, l_el, l_ha), ("R", r_sh, r_el, r_ha)]:
        common.add_box(f"R_{side}_ShoulderLame", (0.13, 0.15, 0.075), (0.01 if side == "L" else -0.01, 0, 0.01), mats["lamellar_iron"], parent=sh, bevel=0.01)
        common.add_cyl(f"R_{side}_UpperArm", 0.066, 0.056, 0.24, 10, (0, 0, -0.12), mats["team_fabric"], parent=sh)
        common.add_cyl(f"R_{side}_Forearm", 0.056, 0.044, 0.22, 10, (0, 0, -0.11), mats["leather_steppe"], parent=el)
        common.add_sphere(f"R_{side}_HandMesh", 0.046, 8, 6, (0, 0, 0), mats["skin_steppe"], parent=ha)

    # --- Composite Recurve Bow (parented to L_Hand) ---
    # Classic Mongol double-curved recurve profile in local YZ plane of L_Hand, facing forward (-Y)
    bow = _empty("CompositeBow", parent=l_ha, loc=(0.0, 0.0, 0.0))
    bow_stations = [
        ((0.0, 0.14, 0.56), 0.014, 0.016),   # Upper siyah tip
        ((0.0, 0.02, 0.44), 0.020, 0.024),   # Upper kasan recurve bend
        ((0.0, -0.11, 0.26), 0.022, 0.028),  # Upper working limb belly
        ((0.0, -0.02, 0.00), 0.024, 0.032),  # Grip handle
        ((0.0, -0.11, -0.26), 0.022, 0.028), # Lower working limb belly
        ((0.0, 0.02, -0.44), 0.020, 0.024),  # Lower kasan recurve bend
        ((0.0, 0.14, -0.56), 0.014, 0.016),  # Lower siyah tip
    ]
    common.add_lofted_tube("BowBody", bow_stations, 8, mats["bow_horn"], parent=bow)
    # Pale birch siyah tip highlights so bow silhouette reads cleanly against dark coats
    common.add_cyl("BowTopSiyah", 0.015, 0.011, 0.17, 6, (0.0, 0.08, 0.50), mats["bow_wood"], parent=bow, rot=(math.radians(-42.0), 0.0, 0.0))
    common.add_cyl("BowBotSiyah", 0.015, 0.011, 0.17, 6, (0.0, 0.08, -0.50), mats["bow_wood"], parent=bow, rot=(math.radians(42.0), 0.0, 0.0))

    # Static braced bowstring (hidden during active draw, or dynamically positioned via string_top/bot)
    # Use two articulated string halves pivoted at top/bottom siyahs so draw pulls string cleanly!
    str_top = _empty("BowStringTop", parent=bow, loc=(0.0, 0.14, 0.56))
    common.add_cyl("StrTopMesh", 0.004, 0.004, 0.56, 6, (0.0, 0.0, -0.28), mats["bow_string"], parent=str_top)
    str_bot = _empty("BowStringBot", parent=bow, loc=(0.0, 0.14, -0.56))
    common.add_cyl("StrBotMesh", 0.004, 0.004, 0.56, 6, (0.0, 0.0, 0.28), mats["bow_string"], parent=str_bot)

    # Knocked Arrow (parented to bow, scaled/aimed during draw; hidden when holstered/released)
    arrow_root = _empty("ActiveArrow", parent=bow, loc=(0.0, 0.0, 0.04))
    common.add_cyl("ArrowShaft", 0.007, 0.007, 0.72, 6, (0.0, -0.22, 0.0), mats["bow_wood"], parent=arrow_root, rot=(math.radians(90.0), 0.0, 0.0))
    common.add_tapered_box("ArrowHead", 0.026, 0.010, 0.004, 0.004, 0.08, (0.0, -0.58, 0.0), mats["steel_mongol"], parent=arrow_root, rot=(math.radians(90.0), 0.0, 0.0))
    common.add_box("ArrowFletch", (0.030, 0.095, 0.018), (0.0, 0.10, 0.0), mats["fletching"], parent=arrow_root)

    return {
        "root": root,
        "body": horse_body,
        "neck": neck,
        "head": head_piv,
        "tail": tail_base,
        "legs": legs,
        "r_pelvis": rider_pelvis,
        "r_torso": rider_torso,
        "r_head": rider_head,
        "l_sh": l_sh,
        "l_el": l_el,
        "l_ha": l_ha,
        "r_sh": r_sh,
        "r_el": r_el,
        "r_ha": r_ha,
        "bow": bow,
        "str_top": str_top,
        "str_bot": str_bot,
        "arrow": arrow_root,
    }


def _trot_hoof(phase: float, stride: float, lift: float):
    p = phase % 1.0
    if p < 0.5:
        t = p / 0.5
        return (-0.5 + t) * stride, 0.0
    t = (p - 0.5) / 0.5
    return (0.5 - t) * stride, math.sin(t * math.pi) * lift


def _gallop_hoof(phase: float, stride: float, lift: float):
    """4-beat gallop hoof trajectory: shorter ground stance [0..0.34) for fast stride sweep,
    high expressive arc during [0.34..1.0)."""
    p = phase % 1.0
    stance_frac = 0.36
    if p < stance_frac:
        t = p / stance_frac
        return (-0.5 + t) * stride, 0.0
    t = (p - stance_frac) / (1.0 - stance_frac)
    return (0.5 - t) * stride, math.sin(t * math.pi) * lift


def _set_bow_draw(rig: dict, draw_amount: float, show_arrow: bool):
    """Adjust bowstring angle & arrow visibility cleanly for draw_amount in [0..1]."""
    rig["arrow"].hide_render = not show_arrow
    for ch in rig["arrow"].children:
        ch.hide_render = not show_arrow
    # Pull angle on string halves (0 = braced vertical, 1 = pulled back ~0.34m)
    ang = math.radians(draw_amount * 31.0)
    scale_len = 1.0 / max(0.75, math.cos(ang))
    rig["str_top"].rotation_euler = (-ang, 0.0, 0.0)
    rig["str_top"].scale = (1.0, 1.0, scale_len)
    rig["str_bot"].rotation_euler = (ang, 0.0, 0.0)
    rig["str_bot"].scale = (1.0, 1.0, scale_len)
    rig["arrow"].location = (0.0, draw_amount * 0.30, 0.04)


def _set_pose(rig: dict, pose_fn, phase: float):
    p = pose_fn(phase)
    body_loc = Vector(p["body_loc"])
    rig["body"].location = body_loc
    rig["body"].rotation_euler = p.get("body_rot", (0.0, 0.0, 0.0))
    rig["neck"].rotation_euler = p.get("neck_rot", (0.0, 0.0, 0.0))
    rig["head"].rotation_euler = p.get("head_rot", (0.0, 0.0, 0.0))
    rig["tail"].rotation_euler = p.get("tail_rot", (0.0, 0.0, 0.0))

    if "horse_leg_angles" in p:
        for k, angs in p["horse_leg_angles"].items():
            rig["legs"][k]["hip"].rotation_euler = angs["hip"]
            rig["legs"][k]["knee"].rotation_euler = angs["knee"]
            rig["legs"][k]["hoof"].rotation_euler = angs.get("hoof", (0.0, 0.0, 0.0))
    else:
        body_rot_mat = Euler(rig["body"].rotation_euler, "XYZ").to_matrix()
        for k, leg in rig["legs"].items():
            hoof_world = Vector(p["hoofs"][k])
            hip_world = body_loc + body_rot_mat @ leg["hip_loc"]
            # Convert difference to body local plane (mostly YZ)
            hx, kx = _solve_horse_leg_ik(hip_world, hoof_world, leg["bend"])
            # Compensate for body pitch
            pitch_x = rig["body"].rotation_euler[0]
            leg["hip"].rotation_euler = (hx - pitch_x, 0.0, 0.0)
            leg["knee"].rotation_euler = (kx, 0.0, 0.0)
            leg["hoof"].rotation_euler = (-(hx + kx) * 0.72, 0.0, 0.0)

    # Rider transforms
    rig["r_pelvis"].location = p.get("r_pelvis_loc", (0.0, -0.04, 0.30))
    rig["r_pelvis"].rotation_euler = p.get("r_pelvis_rot", (0.0, 0.0, 0.0))
    rig["r_torso"].rotation_euler = p.get("r_torso_rot", (0.0, 0.0, 0.0))
    rig["r_head"].rotation_euler = p.get("r_head_rot", (0.0, 0.0, 0.0))

    rig["l_sh"].rotation_euler = p["l_sh"]
    rig["l_el"].rotation_euler = p["l_el"]
    rig["l_ha"].rotation_euler = p.get("l_ha", (0.0, 0.0, 0.0))
    rig["bow"].rotation_euler = p.get("bow_rot", (0.0, 0.0, 0.0))

    rig["r_sh"].rotation_euler = p["r_sh"]
    rig["r_el"].rotation_euler = p["r_el"]
    rig["r_ha"].rotation_euler = p.get("r_ha", (0.0, 0.0, 0.0))

    _set_bow_draw(rig, p.get("draw", 0.0), p.get("show_arrow", False))


def _pose_idle(phase: float):
    b = math.sin(phase * 2.0 * math.pi)
    return {
        "body_loc": (0.0, 0.0, 1.06 + b * 0.008),
        "body_rot": (0.0, 0.0, 0.0),
        "neck_rot": (math.radians(b * 2.5), 0.0, math.radians(math.sin(phase * 2.0 * math.pi) * 2.0)),
        "head_rot": (math.radians(-b * 2.0), 0.0, 0.0),
        "tail_rot": (math.radians(4.0 + b * 4.0), math.radians(b * 4.0), 0.0),
        "hoofs": {
            "fl": (0.16, -0.46, 0.0),
            "fr": (-0.16, -0.42, 0.0),
            "bl": (0.17, 0.42, 0.0),
            "br": (-0.17, 0.47, 0.0),
        },
        "r_torso_rot": (math.radians(4.0 + b * 1.5), 0.0, math.radians(10.0)),
        "r_head_rot": (0.0, 0.0, math.radians(-10.0)),
        "l_sh": (math.radians(-38.0), math.radians(12.0), math.radians(-12.0)),
        "l_el": (math.radians(-42.0), 0.0, 0.0),
        "bow_rot": (math.radians(48.0), math.radians(16.0), math.radians(12.0)),
        "r_sh": (math.radians(-18.0 + b * 2.0), math.radians(-14.0), math.radians(14.0)),
        "r_el": (math.radians(-52.0), 0.0, 0.0),
        "draw": 0.0,
        "show_arrow": False,
    }


def _pose_walk(phase: float):
    """2-beat diagonal trot: (FL + BR) vs (FR + BL). Calibrated 0.72m sweep -> ~0.72 tiles/cycle."""
    stride = 0.72
    lift = 0.16
    y_a, z_a = _trot_hoof(phase, stride, lift)
    y_b, z_b = _trot_hoof(phase + 0.5, stride, lift)
    bob = abs(math.sin(phase * 2.0 * math.pi)) * 0.042
    pitch = math.cos(phase * 2.0 * math.pi) * 2.5
    return {
        "body_loc": (0.0, 0.0, 1.035 + bob),
        "body_rot": (math.radians(pitch), 0.0, 0.0),
        "neck_rot": (math.radians(6.0 - pitch * 0.7), 0.0, 0.0),
        "head_rot": (math.radians(-4.0), 0.0, 0.0),
        "tail_rot": (math.radians(14.0 + bob * 100.0), 0.0, 0.0),
        "hoofs": {
            "fl": (0.16, -0.44 + y_a, z_a),
            "br": (-0.17, 0.44 + y_a, z_a),
            "fr": (-0.16, -0.44 + y_b, z_b),
            "bl": (0.17, 0.44 + y_b, z_b),
        },
        "r_torso_rot": (math.radians(8.0), 0.0, math.radians(12.0)),
        "r_head_rot": (math.radians(-4.0), 0.0, math.radians(-10.0)),
        "l_sh": (math.radians(-42.0), math.radians(12.0), math.radians(-12.0)),
        "l_el": (math.radians(-46.0), 0.0, 0.0),
        "bow_rot": (math.radians(52.0), math.radians(18.0), math.radians(10.0)),
        "r_sh": (math.radians(-18.0 + bob * 120.0), math.radians(-16.0), math.radians(14.0)),
        "r_el": (math.radians(-58.0), 0.0, 0.0),
        "draw": 0.0,
        "show_arrow": False,
    }


def _gallop_horse_state(phase: float):
    """Shared 4-beat gallop kinematics for both 'run' and 'charge' (firing at a gallop)."""
    stride = 1.72
    lift = 0.28
    y_br, z_br = _gallop_hoof(phase + 0.00, stride, lift)
    y_bl, z_bl = _gallop_hoof(phase + 0.16, stride, lift)
    y_fr, z_fr = _gallop_hoof(phase + 0.48, stride, lift)
    y_fl, z_fl = _gallop_hoof(phase + 0.64, stride, lift)
    cyc = math.sin(phase * 2.0 * math.pi)
    cyc2 = math.cos(phase * 2.0 * math.pi)
    return {
        "body_loc": (0.0, 0.0, 1.00 + max(0.0, cyc2) * 0.085),
        "body_rot": (math.radians(cyc * 7.5), 0.0, 0.0),
        "neck_rot": (math.radians(16.0 - cyc * 9.0), 0.0, 0.0),
        "head_rot": (math.radians(-8.0 + cyc * 4.0), 0.0, 0.0),
        "tail_rot": (math.radians(46.0 + cyc * 10.0), 0.0, 0.0),
        "hoofs": {
            "br": (-0.17, 0.42 + y_br, z_br),
            "bl": (0.17, 0.42 + y_bl, z_bl),
            "fr": (-0.16, -0.44 + y_fr, z_fr),
            "fl": (0.16, -0.44 + y_fl, z_fl),
        },
        "cyc": cyc,
    }


def _pose_run(phase: float):
    """Dynamic 4-beat gallop with rider leaning forward in stirrups."""
    g = _gallop_horse_state(phase)
    return {
        **g,
        "r_pelvis_loc": (0.0, -0.05, 0.32),
        "r_torso_rot": (math.radians(18.0 - g["cyc"] * 3.0), 0.0, math.radians(14.0)),
        "r_head_rot": (math.radians(-12.0), 0.0, math.radians(-12.0)),
        "l_sh": (math.radians(-48.0), math.radians(14.0), math.radians(-14.0)),
        "l_el": (math.radians(-40.0), 0.0, 0.0),
        "bow_rot": (math.radians(52.0), math.radians(20.0), math.radians(12.0)),
        "r_sh": (math.radians(-14.0 + g["cyc"] * 8.0), math.radians(-18.0), math.radians(14.0)),
        "r_el": (math.radians(-64.0), 0.0, 0.0),
        "draw": 0.0,
        "show_arrow": False,
    }


def _archery_upper_body(phase: float, hit_phase: float):
    """Shared archery upper-body draw/release envelope:
      0.0 -> hit_phase-0.08: raise bow & draw string to full draw (0 -> 1)
      hit_phase: release! string snaps forward, arrow loosed
      hit_phase -> 1.0: smooth follow-through & return
    """
    draw_peak = hit_phase - 0.06
    if phase < 0.15:
        t = phase / 0.15
        raise_k = t
        draw_k = 0.0
        show_arrow = True
    elif phase < draw_peak:
        t = (phase - 0.15) / max(0.01, draw_peak - 0.15)
        raise_k = 1.0
        draw_k = math.sin(t * math.pi * 0.5)
        show_arrow = True
    elif phase < hit_phase + 0.06:
        raise_k = 1.0
        draw_k = 0.05
        show_arrow = False
    else:
        t = (phase - (hit_phase + 0.06)) / max(0.01, 1.0 - (hit_phase + 0.06))
        raise_k = 1.0 - t * 0.85
        draw_k = 0.0
        show_arrow = False

    # Bow arm (Left) extends straight toward -Y; bow_rot cancels arm pitch so bow stands upright & aims forward!
    l_sh_x = -42.0 - raise_k * 46.0
    l_el_x = -42.0 + raise_k * 36.0
    l_sh = (math.radians(l_sh_x), math.radians(10.0 * (1.0 - raise_k)), math.radians(-14.0 * (1.0 - raise_k)))
    l_el = (math.radians(l_el_x), 0.0, 0.0)
    # When at rest (raise_k=0), bow tilts naturally downward; when aiming (raise_k=1), bow stands upright with 16° nomadic cant!
    bow_rx = -(l_sh_x + l_el_x) * raise_k + 45.0 * (1.0 - raise_k)
    bow_ry = 14.0 * (1.0 - raise_k) + raise_k * 16.0
    bow_rz = 10.0 * (1.0 - raise_k)
    bow_rot = (math.radians(bow_rx), math.radians(bow_ry), math.radians(bow_rz))

    # Draw arm (Right) reaches forward toward bow grip then draws back to cheek
    r_sh = (math.radians(-30.0 - raise_k * 52.0 + draw_k * 48.0), math.radians(-16.0 - raise_k * 44.0), math.radians(14.0 + raise_k * 16.0))
    r_el = (math.radians(-52.0 + raise_k * 14.0 - draw_k * 66.0), 0.0, 0.0)
    return {
        "r_torso_rot": (math.radians(6.0), 0.0, math.radians(12.0 + raise_k * 22.0)),
        "r_head_rot": (math.radians(-4.0), 0.0, math.radians(-12.0 - raise_k * 22.0)),
        "l_sh": l_sh,
        "l_el": l_el,
        "bow_rot": bow_rot,
        "r_sh": r_sh,
        "r_el": r_el,
        "draw": draw_k,
        "show_arrow": show_arrow,
    }


def _pose_attack(phase: float):
    """8-frame stationary horseback archery (hit at frame 5 -> phase = 5/8 = 0.625)."""
    b = math.sin(phase * 2.0 * math.pi)
    arch = _archery_upper_body(phase, hit_phase=0.625)
    return {
        "body_loc": (0.0, 0.0, 1.055 + b * 0.012),
        "body_rot": (math.radians(b * 1.2), 0.0, 0.0),
        "neck_rot": (math.radians(b * 2.0), 0.0, 0.0),
        "head_rot": (math.radians(-b * 1.5), 0.0, 0.0),
        "tail_rot": (math.radians(8.0 + b * 4.0), 0.0, 0.0),
        "hoofs": {
            "fl": (0.16, -0.47, 0.0),
            "fr": (-0.16, -0.42, 0.0),
            "bl": (0.17, 0.42, 0.0),
            "br": (-0.17, 0.48, 0.0),
        },
        **arch,
    }


def _pose_charge(phase: float):
    """12-frame firing on the move at a full gallop (hit at frame 7 -> phase = 7/12 = 0.583)."""
    g = _gallop_horse_state(phase)
    arch = _archery_upper_body(phase, hit_phase=7.0 / 12.0)
    return {
        **g,
        **arch,
        "r_pelvis_loc": (0.0, -0.04, 0.32),
    }


def _pose_die(phase: float):
    """Coordinated horse collapse and rider unseating onto the ground plane (Z >= 0.05)."""
    t = min(1.0, phase * 1.15)
    ease = 1.0 - (1.0 - t) ** 2
    return {
        "body_loc": (0.18 * ease, 0.06 * ease, 1.06 * (1.0 - ease) + 0.28 * ease),
        "body_rot": (math.radians(14.0 * ease), math.radians(-78.0 * ease), math.radians(12.0 * ease)),
        "neck_rot": (math.radians(28.0 * ease), math.radians(-14.0 * ease), 0.0),
        "head_rot": (math.radians(12.0 * ease), 0.0, 0.0),
        "tail_rot": (math.radians(24.0 * ease), 0.0, 0.0),
        "horse_leg_angles": {
            "fl": {"hip": (math.radians(-46.0 * ease), 0.0, math.radians(12.0 * ease)), "knee": (math.radians(-86.0 * ease), 0.0, 0.0)},
            "fr": {"hip": (math.radians(-32.0 * ease), 0.0, math.radians(-8.0 * ease)), "knee": (math.radians(-72.0 * ease), 0.0, 0.0)},
            "bl": {"hip": (math.radians(26.0 * ease), 0.0, math.radians(10.0 * ease)), "knee": (math.radians(68.0 * ease), 0.0, 0.0)},
            "br": {"hip": (math.radians(18.0 * ease), 0.0, math.radians(-6.0 * ease)), "knee": (math.radians(56.0 * ease), 0.0, 0.0)},
        },
        "r_pelvis_loc": (0.52 * ease, 0.22 * ease, 0.30 * (1.0 - ease) - 0.12 * ease),
        "r_pelvis_rot": (math.radians(72.0 * ease), math.radians(-12.0 * ease), math.radians(32.0 * ease)),
        "r_torso_rot": (math.radians(16.0 * ease), 0.0, math.radians(10.0)),
        "r_head_rot": (math.radians(12.0 * ease), 0.0, 0.0),
        "l_sh": (math.radians(-24.0 + 44.0 * ease), math.radians(20.0 * ease), 0.0),
        "l_el": (math.radians(-30.0), 0.0, 0.0),
        "bow_rot": (math.radians(10.0), math.radians(15.0), 0.0),
        "r_sh": (math.radians(-16.0 + 48.0 * ease), math.radians(-24.0 * ease), 0.0),
        "r_el": (math.radians(-35.0), 0.0, 0.0),
        "draw": 0.0,
        "show_arrow": False,
    }


ANIMS = [
    ("idle", 6, 4, True, _pose_idle),
    ("walk", 10, 11, True, _pose_walk),
    ("run", 12, 16, True, _pose_run),
    ("attack", 8, 12, True, _pose_attack),
    ("charge", 12, 16, True, _pose_charge),
    ("die", 8, 10, False, _pose_die),
]


def render_horse_archer(preview: bool = False):
    common.reset_scene()
    info = common.setup_isometric_render(BOX_SIZE, BOX_SIZE, px_scale=PX_SCALE, target_z=TARGET_Z, samples=26)
    mats = common.create_mongol_materials()
    rig = _build_horse_and_rider_rig(mats)

    # Save source .blend in SE idle pose
    rig["root"].rotation_euler = (0.0, 0.0, math.radians(90.0))
    _set_pose(rig, _pose_idle, 0.0)
    blend_path = os.path.join(ROOT, "art-pilots/nextgen-units/source/mongols-horse_archer.blend")
    common.save_blend(blend_path)

    if preview:
        prev_dir = os.path.join(HERE, ".work/preview-horse_archer")
        os.makedirs(prev_dir, exist_ok=True)
        samples_list = [
            ("idle_S", _pose_idle, 0.0, 0),
            ("idle_SE", _pose_idle, 0.0, 1),
            ("idle_E", _pose_idle, 0.0, 2),
            ("idle_NW", _pose_idle, 0.0, 5),
            ("walk_E", _pose_walk, 0.25, 2),
            ("run_E", _pose_run, 0.33, 2),
            ("attack_draw_SE", _pose_attack, 0.50, 1),
            ("charge_draw_E", _pose_charge, 0.42, 2),
            ("die_end_SE", _pose_die, 1.0, 1),
        ]
        for label, fn, ph, d in samples_list:
            _set_pose(rig, fn, ph)
            rig["root"].rotation_euler = (0.0, 0.0, math.radians(((d + 1) % 8) * 45.0))
            common.render_beauty_and_mask(
                info["scene"],
                os.path.join(prev_dir, f"{label}_beauty.png"),
                os.path.join(prev_dir, f"{label}_mask.png"),
                mask_samples=6,
            )
        print("HORSE_ARCHER_PREVIEW_DONE")
        return

    work_dir = os.path.join(HERE, ".work/mongols-horse_archer")
    os.makedirs(work_dir, exist_ok=True)
    ax = int(round(info["ox"]))
    ay = int(round(info["oy"]))
    meta = {
        "id": "pilot-mongols-horse_archer-3d",
        "unit": "mongols/horse_archer",
        "fs": BOX_SIZE,
        "ax": ax,
        "ay": ay,
        "scale": 0.4,
        "anims": {},
    }

    for anim_name, n_frames, fps, loop, pose_fn in ANIMS:
        hit_info = {"hit": 5} if anim_name == "attack" else ({"hit": 7} if anim_name == "charge" else {})
        meta["anims"][anim_name] = {
            "n": n_frames,
            "fps": fps,
            "loop": loop,
            **hit_info,
        }
        for f in range(n_frames):
            phase = f / (n_frames if loop else max(1, n_frames - 1))
            _set_pose(rig, pose_fn, phase)
            for d in range(8):
                rig["root"].rotation_euler = (0.0, 0.0, math.radians(((d + 1) % 8) * 45.0))
                b_path = os.path.join(work_dir, f"{anim_name}_d{d}_f{f}_beauty.png")
                m_path = os.path.join(work_dir, f"{anim_name}_d{d}_f{f}_mask.png")
                common.render_beauty_and_mask(info["scene"], b_path, m_path, mask_samples=8)

    common.save_json(os.path.join(work_dir, "meta.json"), meta)
    print("HORSE_ARCHER_RENDER_DONE")


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = "--preview" in args
    render_horse_archer(preview=preview)


if __name__ == "__main__":
    main()
