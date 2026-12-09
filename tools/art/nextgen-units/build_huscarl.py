"""Build, rig, animate, and render the Next-Generation Viking Huscarl (oga8):
  - Late-Viking / Anglo-Danish Huscarl (10th-11th century)
  - Iron nasal conical spangenhelm (NO horns) + chainmail aventail
  - Knee-length chainmail hauberk over team-colored wool tunic + draped shoulder cloak
  - Large round painted Viking shield slung on back
  - Long-hafted two-handed Petersen Type M Dane Axe with true 2-handed arm IK cleave

Usage:
  blender --background --factory-startup --python build_huscarl.py
  blender --background --factory-startup --python build_huscarl.py -- --preview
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

BOX_SIZE = 224
PX_SCALE = 1.24
TARGET_Z = 0.88
HIP_Z = 0.88
THIGH_L = 0.44
SHIN_L = 0.44
UPPER_ARM_L = 0.27
FOREARM_L = 0.25


def _empty(name: str, parent=None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    if parent:
        obj.parent = parent
    obj.location = loc
    obj.rotation_euler = rot
    return obj


def _solve_leg_ik(hip_pos: Vector, foot_pos: Vector):
    """Return (hip_pitch_x, knee_pitch_x) in local rig coords (front = -Y, up = +Z)."""
    d = foot_pos - hip_pos
    dy = d.y
    dz = d.z
    dist = min(THIGH_L + SHIN_L - 0.015, max(0.18, math.hypot(dy, dz)))
    theta_target = math.atan2(dy, -dz)
    cos_hip = max(-1.0, min(1.0, (THIGH_L ** 2 + dist ** 2 - SHIN_L ** 2) / (2.0 * THIGH_L * dist)))
    alpha = math.acos(cos_hip)
    hip_x = theta_target - alpha
    cos_knee = max(-1.0, min(1.0, (THIGH_L ** 2 + SHIN_L ** 2 - dist ** 2) / (2.0 * THIGH_L * SHIN_L)))
    knee_bend = math.pi - math.acos(cos_knee)
    return hip_x, knee_bend


def _solve_limb_2bone_world(root_pos: Vector, target_pos: Vector, l1: float, l2: float, pole_dir: Vector):
    """Compute world-space elbow and hand positions for a 2-bone limb from root_pos to target_pos."""
    diff = target_pos - root_pos
    dist = diff.length
    if dist < 1e-4:
        return root_pos + pole_dir.normalized() * l1, target_pos
    max_reach = l1 + l2 - 0.012
    min_reach = abs(l1 - l2) + 0.02
    clamped = min(max_reach, max(min_reach, dist))
    dir_v = diff / dist
    end_pos = root_pos + dir_v * clamped
    cos_a = max(-1.0, min(1.0, (l1 * l1 + clamped * clamped - l2 * l2) / (2.0 * l1 * clamped)))
    adj_len = math.cos(math.acos(cos_a)) * l1
    opp_len = math.sin(math.acos(cos_a)) * l1
    bend_dir = pole_dir - dir_v * pole_dir.dot(dir_v)
    if bend_dir.length < 1e-4:
        bend_dir = Vector((0.0, 1.0, 0.0)).cross(dir_v)
    bend_dir.normalize()
    joint_pos = root_pos + dir_v * adj_len + bend_dir * opp_len
    return joint_pos, end_pos


def _aim_bone_euler(bone_obj, target_world_dir: Vector, up_hint=Vector((0.0, -1.0, 0.0))):
    """Orient a child object whose parent's world matrix is updated so local -Z points along target_world_dir."""
    parent_rot_inv = bone_obj.parent.matrix_world.to_3x3().inverted()
    local_dir = (parent_rot_inv @ target_world_dir).normalized()
    z_axis = -local_dir
    local_hint = (parent_rot_inv @ up_hint).normalized()
    x_axis = local_hint.cross(z_axis)
    if x_axis.length < 1e-4:
        x_axis = Vector((1.0, 0.0, 0.0)).cross(z_axis)
    x_axis.normalize()
    y_axis = z_axis.cross(x_axis).normalized()
    rot_mat = Matrix((x_axis, y_axis, z_axis)).transposed()
    bone_obj.rotation_euler = rot_mat.to_euler("XYZ")


def _build_rig():
    """Create hierarchical Viking Huscarl rig (facing -Y, left = +X, right = -X)."""
    root = _empty("UnitRoot")
    pelvis = _empty("Pelvis", parent=root, loc=(0.0, 0.0, HIP_Z))
    torso = _empty("Torso", parent=pelvis, loc=(0.0, 0.0, 0.10))
    head = _empty("Head", parent=torso, loc=(0.0, 0.0, 0.52))

    l_shoulder = _empty("L_Shoulder", parent=torso, loc=(0.25, 0.0, 0.42))
    l_elbow = _empty("L_Elbow", parent=l_shoulder, loc=(0.0, 0.0, -UPPER_ARM_L))
    l_hand = _empty("L_Hand", parent=l_elbow, loc=(0.0, 0.0, -FOREARM_L))

    r_shoulder = _empty("R_Shoulder", parent=torso, loc=(-0.25, 0.0, 0.42))
    r_elbow = _empty("R_Elbow", parent=r_shoulder, loc=(0.0, 0.0, -UPPER_ARM_L))
    r_hand = _empty("R_Hand", parent=r_elbow, loc=(0.0, 0.0, -FOREARM_L))

    l_hip = _empty("L_Hip", parent=pelvis, loc=(0.115, 0.0, 0.0))
    l_knee = _empty("L_Knee", parent=l_hip, loc=(0.0, 0.0, -THIGH_L))
    l_foot = _empty("L_Foot", parent=l_knee, loc=(0.0, 0.0, -SHIN_L))

    r_hip = _empty("R_Hip", parent=pelvis, loc=(-0.115, 0.0, 0.0))
    r_knee = _empty("R_Knee", parent=r_hip, loc=(0.0, 0.0, -THIGH_L))
    r_foot = _empty("R_Foot", parent=r_knee, loc=(0.0, 0.0, -SHIN_L))

    return {
        "root": root,
        "pelvis": pelvis,
        "torso": torso,
        "head": head,
        "l_shoulder": l_shoulder,
        "l_elbow": l_elbow,
        "l_hand": l_hand,
        "r_shoulder": r_shoulder,
        "r_elbow": r_elbow,
        "r_hand": r_hand,
        "l_hip": l_hip,
        "l_knee": l_knee,
        "l_foot": l_foot,
        "r_hip": r_hip,
        "r_knee": r_knee,
        "r_foot": r_foot,
    }


def _add_dane_axe(parent_hand, mats: dict):
    """Build a long-hafted Petersen Type M Dane Axe parented to R_Hand."""
    axe = _empty("DaneAxe", parent=parent_hand, loc=(0.0, 0.0, 0.0))
    # Ash wood shaft (1.42m total: butt at +0.34, head socket at -0.98)
    common.add_cyl(
        "AxeShaft", 0.025, 0.029, 1.44, 10,
        (0.0, -0.34, 0.0), mats["wood_ash"], parent=axe,
        rot=(math.radians(90.0), 0.0, 0.0), smooth=True,
    )
    common.add_cyl(
        "AxeButtCap", 0.031, 0.025, 0.09, 8,
        (0.0, 0.36, 0.0), mats["iron_forged"], parent=axe,
        rot=(math.radians(90.0), 0.0, 0.0), smooth=True,
    )
    common.add_box("AxeSocket", (0.074, 0.115, 0.090), (0.0, -0.96, 0.0), mats["iron_forged"], parent=axe, bevel=0.008)

    # Broad sculpted Petersen Type M bearded crescent blade extending in -Z
    bm = bmesh.new()
    z_levels = [
        (-0.04, -0.045, 0.045, 0.025),
        (-0.11, -0.085, 0.075, 0.019),
        (-0.19, -0.145, 0.120, 0.014),
        (-0.26, -0.195, 0.155, 0.009),
        (-0.305, -0.215, 0.172, 0.004),
    ]
    rows_l = []
    rows_r = []
    for z, y_fwd, y_back, half_x in z_levels:
        n_pts = 5
        rl = []
        rr = []
        for i in range(n_pts):
            t = i / (n_pts - 1)
            y = y_fwd + t * (y_back - y_fwd)
            z_cur = z - math.sin(t * math.pi) * (0.025 if z < -0.22 else 0.006)
            rl.append(bm.verts.new((-half_x, -0.96 + y, z_cur)))
            rr.append(bm.verts.new((half_x, -0.96 + y, z_cur)))
        rows_l.append(rl)
        rows_r.append(rr)

    nz = len(z_levels)
    ny = 5
    for iz in range(nz - 1):
        for iy in range(ny - 1):
            bm.faces.new((rows_l[iz][iy], rows_l[iz][iy + 1], rows_l[iz + 1][iy + 1], rows_l[iz + 1][iy]))
            bm.faces.new((rows_r[iz][iy], rows_r[iz + 1][iy], rows_r[iz + 1][iy + 1], rows_r[iz][iy + 1]))
    for iz in range(nz - 1):
        bm.faces.new((rows_l[iz][0], rows_l[iz + 1][0], rows_r[iz + 1][0], rows_r[iz][0]))
        bm.faces.new((rows_l[iz][ny - 1], rows_r[iz][ny - 1], rows_r[iz + 1][ny - 1], rows_l[iz + 1][ny - 1]))
    for iy in range(ny - 1):
        bm.faces.new((rows_l[0][iy], rows_r[0][iy], rows_r[0][iy + 1], rows_l[0][iy + 1]))
        bm.faces.new((rows_l[nz - 1][iy], rows_l[nz - 1][iy + 1], rows_r[nz - 1][iy + 1], rows_r[nz - 1][iy]))

    common._finalize_bm(bm, "AxeBlade", mats["steel_blade"], parent=axe, smooth=False)
    common.add_box("AxeCheek", (0.046, 0.115, 0.12), (0.0, -0.96, -0.11), mats["iron_forged"], parent=axe)
    return axe


def build_huscarl(mats: dict):
    """Assemble the complete Viking Huscarl model."""
    rig = _build_rig()

    # --- Head, Bearded Face, & Smooth Conical Nasal Spangenhelm (NO HORNS!) ---
    h = rig["head"]
    common.add_cyl("Neck", 0.072, 0.080, 0.14, 10, (0, 0, 0.03), mats["skin"], parent=h)
    common.add_sphere("Skull", 0.138, 14, 10, (0, -0.01, 0.145), mats["skin"], parent=h, scale=(0.95, 1.02, 1.12))
    common.add_box("Nose", (0.032, 0.042, 0.055), (0, -0.138, 0.135), mats["skin"], parent=h)

    common.add_tapered_box(
        "BeardMain", 0.16, 0.12, 0.21, 0.15, 0.16,
        (0.0, -0.055, -0.025), mats["beard_norse"], parent=h, rot=(math.radians(8.0), 0.0, 0.0),
    )
    common.add_box("BeardChinPoint", (0.095, 0.075, 0.09), (0.0, -0.105, -0.025), mats["beard_norse"], parent=h, bevel=0.015)

    # Smooth conical iron Spangenhelm dome + contour-hugging spangen ribs
    helmet_stations = [
        ((0.0, 0.0, 0.155), 0.154, 0.162),
        ((0.0, 0.0, 0.235), 0.134, 0.142),
        ((0.0, 0.0, 0.315), 0.082, 0.086),
        ((0.0, 0.0, 0.388), 0.020, 0.020),
    ]
    common.add_lofted_tube("SpangenhelmCone", helmet_stations, 16, mats["iron_forged"], parent=h)
    common.add_cyl("HelmBrowBand", 0.162, 0.158, 0.048, 16, (0.0, 0.0, 0.175), mats["steel_blade"], parent=h)
    common.add_box("HelmNasalGuard", (0.036, 0.034, 0.135), (0.0, -0.162, 0.125), mats["steel_blade"], parent=h, bevel=0.005)
    # Contour-hugging sagittal & lateral spangen straps (elliptical rings fitted to cone!)
    rib_fore_aft = [
        ((0.0, 0.0, 0.165), 0.022, 0.168),
        ((0.0, 0.0, 0.240), 0.020, 0.146),
        ((0.0, 0.0, 0.320), 0.018, 0.090),
        ((0.0, 0.0, 0.390), 0.016, 0.025),
    ]
    common.add_lofted_tube("HelmRibForeAft", rib_fore_aft, 8, mats["steel_blade"], parent=h)
    rib_side = [
        ((0.0, 0.0, 0.165), 0.160, 0.022),
        ((0.0, 0.0, 0.240), 0.138, 0.020),
        ((0.0, 0.0, 0.320), 0.086, 0.018),
        ((0.0, 0.0, 0.390), 0.024, 0.016),
    ]
    common.add_lofted_tube("HelmRibSide", rib_side, 8, mats["steel_blade"], parent=h)
    common.add_sphere("HelmApexButton", 0.028, 8, 6, (0.0, 0.0, 0.395), mats["steel_blade"], parent=h)
    # Chainmail aventail draping around back & sides of neck
    common.add_cyl("MailAventail", 0.156, 0.176, 0.160, 14, (0.0, 0.036, 0.075), mats["chainmail"], parent=h)

    # --- Torso, Team-Colored Tunic & Draped Shoulder Cloak/Surcoat, Chainmail Hauberk ---
    common.add_cyl("TunicSkirt", 0.240, 0.198, 0.34, 14, (0, 0, -0.065), mats["team_fabric"], parent=rig["pelvis"])
    common.add_cyl("MailHauberkSkirt", 0.222, 0.200, 0.24, 14, (0, 0, 0.01), mats["chainmail"], parent=rig["pelvis"])
    common.add_cyl("HeavyBelt", 0.212, 0.212, 0.080, 14, (0, 0, 0.105), mats["leather_dark"], parent=rig["pelvis"])
    common.add_box("BeltBuckle", (0.085, 0.045, 0.075), (0, -0.208, 0.105), mats["bronze_fittings"], parent=rig["pelvis"])
    common.add_box("BeltPouch", (0.085, 0.070, 0.115), (-0.175, -0.06, 0.05), mats["leather_strap"], parent=rig["pelvis"], bevel=0.012)

    common.add_cyl("TorsoTunic", 0.190, 0.235, 0.45, 14, (0, 0, 0.22), mats["team_fabric"], parent=rig["torso"])
    common.add_cyl("TorsoMail", 0.202, 0.244, 0.41, 14, (0, 0, 0.22), mats["chainmail"], parent=rig["torso"])

    # Tailored team-colored diagonal shoulder sash / mantle hugging chest cleanly (no boxy slab)
    sash_stations = [
        ((0.18, -0.02, 0.44), 0.065, 0.115),
        ((0.08, -0.14, 0.32), 0.095, 0.125),
        ((-0.05, -0.14, 0.19), 0.110, 0.125),
        ((-0.17, -0.03, 0.08), 0.085, 0.110),
    ]
    common.add_lofted_tube("TeamShoulderSash", sash_stations, 10, mats["team_fabric"], parent=rig["torso"])
    common.add_cyl("FurCollar", 0.225, 0.205, 0.080, 14, (0.0, 0.015, 0.44), mats["fur_wolf"], parent=rig["torso"])
    for side in (-1, 1):
        common.add_cyl(
            f"CloakBrooch_{side}", 0.036, 0.036, 0.025, 10,
            (side * 0.15, -0.22, 0.40), mats["bronze_fittings"], parent=rig["torso"],
            rot=(math.radians(80.0), 0.0, 0.0),
        )

    # Large round painted Viking shield slung diagonally across back on leather guige strap
    common.add_round_viking_shield(
        "HuscarlBackShield",
        radius=0.41, thickness=0.038, mats=mats, parent=rig["torso"],
        loc=(0.06, 0.255, 0.20),
        rot=(math.radians(10.0), math.radians(-16.0), math.radians(172.0)),
    )
    common.add_box("ShieldGuigeStrap", (0.052, 0.44, 0.042), (0.12, 0.0, 0.34), mats["leather_strap"], parent=rig["torso"], rot=(0.0, math.radians(-38.0), 0.0))

    # --- Arms (Chainmail upper sleeves + Team Tunic forearms + Leather bracers) ---
    for side, sh, el, ha in [
        ("L", rig["l_shoulder"], rig["l_elbow"], rig["l_hand"]),
        ("R", rig["r_shoulder"], rig["r_elbow"], rig["r_hand"]),
    ]:
        common.add_sphere(f"{side}_MailShoulder", 0.092, 10, 8, (0, 0, 0), mats["chainmail"], parent=sh)
        common.add_cyl(f"{side}_UpperArmMail", 0.082, 0.072, UPPER_ARM_L * 0.92, 10, (0, 0, -UPPER_ARM_L * 0.48), mats["chainmail"], parent=sh)
        common.add_cyl(f"{side}_ForearmTunic", 0.070, 0.060, FOREARM_L * 0.62, 10, (0, 0, -FOREARM_L * 0.30), mats["team_fabric"], parent=el)
        common.add_cyl(f"{side}_Bracer", 0.064, 0.052, FOREARM_L * 0.54, 10, (0, 0, -FOREARM_L * 0.70), mats["leather_dark"], parent=el)
        common.add_sphere(f"{side}_HandMesh", 0.056, 8, 6, (0, 0, 0), mats["skin"], parent=ha, scale=(0.95, 1.05, 1.15))

    # --- Legs (Wool Trousers, Winingas Calf Wraps, & Grounded Leather Turnshoes) ---
    for side, hp, kn, ft in [
        ("L", rig["l_hip"], rig["l_knee"], rig["l_foot"]),
        ("R", rig["r_hip"], rig["r_knee"], rig["r_foot"]),
    ]:
        common.add_cyl(f"{side}_Thigh", 0.098, 0.080, THIGH_L, 10, (0, 0, -THIGH_L * 0.5), mats["wool_dark"], parent=hp)
        common.add_cyl(f"{side}_Winingas", 0.076, 0.056, SHIN_L * 0.92, 10, (0, 0, -SHIN_L * 0.48), mats["wool_wrap"], parent=kn)
        common.add_box(f"{side}_BootSole", (0.115, 0.24, 0.085), (0, -0.06, 0.043), mats["leather_dark"], parent=ft, bevel=0.015)
        common.add_cyl(f"{side}_BootAnkle", 0.062, 0.058, 0.11, 8, (0, 0, 0.095), mats["leather_dark"], parent=ft)

    rig["axe"] = _add_dane_axe(rig["r_hand"], mats)
    return rig


def _set_pose(rig: dict, pose_fn, phase: float):
    p = pose_fn(phase)
    pelvis_loc = Vector(p["pelvis_loc"])
    rig["pelvis"].location = pelvis_loc
    rig["pelvis"].rotation_euler = p.get("pelvis_rot", (0.0, 0.0, 0.0))
    rig["torso"].rotation_euler = p.get("torso_rot", (0.0, 0.0, 0.0))
    rig["head"].rotation_euler = p.get("head_rot", (0.0, 0.0, 0.0))

    if "leg_angles" in p:
        la = p["leg_angles"]
        rig["l_hip"].rotation_euler = la["l_hip"]
        rig["l_knee"].rotation_euler = la["l_knee"]
        rig["l_foot"].rotation_euler = la.get("l_foot", (0.0, 0.0, 0.0))
        rig["r_hip"].rotation_euler = la["r_hip"]
        rig["r_knee"].rotation_euler = la["r_knee"]
        rig["r_foot"].rotation_euler = la.get("r_foot", (0.0, 0.0, 0.0))
    else:
        for side, foot_vec in [("l", p["l_foot_world"]), ("r", p["r_foot_world"])]:
            hip_x_off = 0.115 if side == "l" else -0.115
            hip_world = pelvis_loc + Vector((hip_x_off, 0.0, 0.0))
            hx, kx = _solve_leg_ik(hip_world, Vector(foot_vec))
            rig[f"{side}_hip"].rotation_euler = (hx, 0.0, 0.0)
            rig[f"{side}_knee"].rotation_euler = (kx, 0.0, 0.0)
            rig[f"{side}_foot"].rotation_euler = (-(hx + kx) * 0.88, 0.0, 0.0)

    rig["r_shoulder"].rotation_euler = p["r_shoulder"]
    rig["r_elbow"].rotation_euler = p["r_elbow"]
    rig["r_hand"].rotation_euler = p.get("r_hand", (0.0, 0.0, 0.0))
    rig["axe"].rotation_euler = p.get("axe_rot", (0.0, 0.0, 0.0))

    bpy.context.view_layer.update()

    if "l_shoulder" in p:
        rig["l_shoulder"].rotation_euler = p["l_shoulder"]
        rig["l_elbow"].rotation_euler = p["l_elbow"]
        rig["l_hand"].rotation_euler = p.get("l_hand", (0.0, 0.0, 0.0))
    else:
        grip_y = p.get("l_grip_y", -0.34)
        target_world = rig["axe"].matrix_world @ Vector((0.0, grip_y, 0.0))
        l_sh_world = rig["l_shoulder"].matrix_world.translation
        pole = Vector(p.get("l_pole", (0.55, 0.45, -0.35)))
        elbow_world, hand_world = _solve_limb_2bone_world(l_sh_world, target_world, UPPER_ARM_L, FOREARM_L, pole)
        _aim_bone_euler(rig["l_shoulder"], elbow_world - l_sh_world, up_hint=Vector((0.0, -1.0, 0.0)))
        bpy.context.view_layer.update()
        _aim_bone_euler(rig["l_elbow"], hand_world - elbow_world, up_hint=Vector((0.0, -1.0, 0.0)))
        rig["l_hand"].rotation_euler = (0.0, 0.0, 0.0)


def _pose_idle(phase: float):
    b = math.sin(phase * 2.0 * math.pi)
    # Compact diagonal guard: Dane axe rises cleanly front-left across chest, blade clearly silhouetted
    return {
        "pelvis_loc": (0.0, 0.0, HIP_Z - 0.02 + b * 0.008),
        "pelvis_rot": (0.0, 0.0, math.radians(10.0)),
        "torso_rot": (math.radians(4.0 + b * 1.5), 0.0, math.radians(-8.0)),
        "head_rot": (math.radians(-2.0), 0.0, math.radians(-2.0)),
        "r_shoulder": (math.radians(-22.0 + b * 2.5), math.radians(-12.0), math.radians(18.0)),
        "r_elbow": (math.radians(-78.0), 0.0, math.radians(38.0)),
        "r_hand": (math.radians(42.0), math.radians(-18.0), math.radians(36.0)),
        "axe_rot": (math.radians(14.0), math.radians(-12.0), math.radians(22.0)),
        "l_grip_y": -0.34,
        "l_pole": (0.65, 0.35, -0.25),
        "l_foot_world": (0.14, -0.11, 0.0),
        "r_foot_world": (-0.14, 0.11, 0.0),
    }


def _locomotion_foot(phase: float, stride: float, lift: float):
    p = phase % 1.0
    if p < 0.5:
        t = p / 0.5
        return (-0.5 + t) * stride, 0.0
    t = (p - 0.5) / 0.5
    return (0.5 - t) * stride, math.sin(t * math.pi) * lift


def _pose_walk(phase: float):
    stride = 0.68
    lift = 0.16
    ly, lz = _locomotion_foot(phase, stride, lift)
    ry, rz = _locomotion_foot(phase + 0.5, stride, lift)
    sway = math.sin(phase * 2.0 * math.pi)
    bob = abs(math.cos(phase * 2.0 * math.pi)) * 0.028
    return {
        "pelvis_loc": (0.0, 0.0, HIP_Z - 0.045 + bob),
        "pelvis_rot": (0.0, 0.0, math.radians(sway * 5.0)),
        "torso_rot": (math.radians(8.0), 0.0, math.radians(-sway * 7.0)),
        "head_rot": (math.radians(-4.0), 0.0, math.radians(sway * 2.0)),
        "r_shoulder": (math.radians(-20.0 + sway * 6.0), math.radians(-12.0), math.radians(16.0)),
        "r_elbow": (math.radians(-76.0), 0.0, math.radians(36.0)),
        "r_hand": (math.radians(38.0), math.radians(-16.0), math.radians(34.0)),
        "axe_rot": (math.radians(12.0), math.radians(-10.0), math.radians(20.0)),
        "l_grip_y": -0.34,
        "l_pole": (0.65, 0.35, -0.25),
        "l_foot_world": (0.125, ly, lz),
        "r_foot_world": (-0.125, ry, rz),
    }


def _pose_run(phase: float):
    stride = 1.08
    lift = 0.23
    ly, lz = _locomotion_foot(phase, stride, lift)
    ry, rz = _locomotion_foot(phase + 0.5, stride, lift)
    sway = math.sin(phase * 2.0 * math.pi)
    bob = abs(math.cos(phase * 2.0 * math.pi)) * 0.052
    return {
        "pelvis_loc": (0.0, 0.0, HIP_Z - 0.095 + bob),
        "pelvis_rot": (0.0, 0.0, math.radians(sway * 8.0)),
        "torso_rot": (math.radians(20.0), 0.0, math.radians(-sway * 10.0)),
        "head_rot": (math.radians(-11.0), 0.0, math.radians(sway * 3.0)),
        "r_shoulder": (math.radians(-26.0 + sway * 8.0), math.radians(-14.0), math.radians(18.0)),
        "r_elbow": (math.radians(-84.0), 0.0, math.radians(38.0)),
        "r_hand": (math.radians(28.0), math.radians(-14.0), math.radians(36.0)),
        "axe_rot": (math.radians(8.0), math.radians(-10.0), math.radians(20.0)),
        "l_grip_y": -0.35,
        "l_pole": (0.65, 0.35, -0.25),
        "l_foot_world": (0.125, ly, lz),
        "r_foot_world": (-0.125, ry, rz),
    }


def _pose_attack(phase: float):
    """8-frame two-handed Dane Axe cleave peaking cleanly forward at frame 4 (phase = 0.5).
    Negative X shoulder rotation raises/swings forward (-Y); positive X chops downward.
    """
    if phase < 0.32:
        w = math.sin((phase / 0.32) * (math.pi * 0.5))
        s = 0.0
    elif phase < 0.54:
        t = (phase - 0.32) / 0.22
        w = max(0.0, 1.0 - t * 1.35)
        s = min(1.0, t)
    else:
        t = (phase - 0.54) / 0.46
        w = 0.0
        s = 1.0 - t

    # Guard -> Windup (high over right shoulder: sh_x = -124) -> Strike (cleave forward-down in front of torso)
    r_sh_x = -22.0 + w * (-102.0) + s * (-34.0)
    r_sh_y = -12.0 + w * (-14.0) + s * (10.0)
    r_sh_z = 18.0 + w * (-26.0) + s * (-4.0)

    r_el_x = -78.0 + w * (-12.0) + s * (58.0)
    r_el_z = 38.0 + w * (-22.0) + s * (-32.0)

    r_ha_x = 42.0 + w * (-26.0) + s * (-38.0)
    r_ha_z = 36.0 + w * (-18.0) + s * (-32.0)

    axe_rx = 14.0 + w * (-8.0) + s * (-12.0)
    axe_ry = -12.0 + w * (12.0) + s * (42.0)
    axe_rz = 22.0 + w * (-14.0) + s * (-14.0)

    return {
        "pelvis_loc": (0.0, -s * 0.14 + w * 0.04, HIP_Z - 0.05 - s * 0.06),
        "pelvis_rot": (0.0, 0.0, math.radians(12.0 - w * 24.0 + s * 28.0)),
        "torso_rot": (math.radians(6.0 - w * 12.0 + s * 24.0), 0.0, math.radians(-8.0 - w * 20.0 + s * 28.0)),
        "head_rot": (math.radians(-5.0 + w * 4.0 - s * 10.0), 0.0, math.radians(w * 12.0 - s * 14.0)),
        "r_shoulder": (math.radians(r_sh_x), math.radians(r_sh_y), math.radians(r_sh_z)),
        "r_elbow": (math.radians(r_el_x), 0.0, math.radians(r_el_z)),
        "r_hand": (math.radians(r_ha_x), math.radians(-14.0), math.radians(r_ha_z)),
        "axe_rot": (math.radians(axe_rx), math.radians(axe_ry), math.radians(axe_rz)),
        "l_grip_y": -0.34,
        "l_pole": (0.55, 0.45, -0.25),
        "l_foot_world": (0.145, -0.18 - s * 0.22, 0.0),
        "r_foot_world": (-0.145, 0.20 + w * 0.06, 0.0),
    }


def _pose_die(phase: float):
    """Heavy collapse backward-left onto the ground without clipping below Z=0."""
    t = min(1.0, phase * 1.15)
    ease = 1.0 - (1.0 - t) ** 2
    fall_x = math.radians(82.0 * ease)
    hip_z = HIP_Z * (1.0 - ease) + 0.17 * ease
    y_shift = 0.26 * ease
    return {
        "pelvis_loc": (0.0, y_shift, hip_z),
        "pelvis_rot": (fall_x, 0.0, math.radians(14.0 * ease)),
        "torso_rot": (math.radians(8.0 * ease), 0.0, math.radians(-10.0 * ease)),
        "head_rot": (math.radians(12.0 * ease), 0.0, 0.0),
        "r_shoulder": (math.radians(-22.0 + 58.0 * ease), math.radians(-28.0 * ease), math.radians(24.0)),
        "r_elbow": (math.radians(-70.0 + 44.0 * ease), 0.0, math.radians(18.0 * (1.0 - ease))),
        "r_hand": (math.radians(32.0 - 24.0 * ease), 0.0, math.radians(16.0)),
        "l_shoulder": (math.radians(-24.0 + 54.0 * ease), math.radians(24.0 * ease), math.radians(-22.0)),
        "l_elbow": (math.radians(-58.0 + 36.0 * ease), 0.0, 0.0),
        "leg_angles": {
            "l_hip": (math.radians(-16.0 * ease), 0.0, math.radians(8.0 * ease)),
            "l_knee": (math.radians(20.0 * (1.0 - ease * 0.5)), 0.0, 0.0),
            "r_hip": (math.radians(-10.0 * ease), 0.0, math.radians(-10.0 * ease)),
            "r_knee": (math.radians(26.0 * (1.0 - ease * 0.6)), 0.0, 0.0),
        },
    }


ANIMS = [
    ("idle", 6, 4, True, _pose_idle),
    ("walk", 10, 12, True, _pose_walk),
    ("run", 10, 15, True, _pose_run),
    ("attack", 8, 12, True, _pose_attack),
    ("die", 8, 10, False, _pose_die),
]


def render_huscarl(preview: bool = False):
    common.reset_scene()
    info = common.setup_isometric_render(BOX_SIZE, BOX_SIZE, px_scale=PX_SCALE, target_z=TARGET_Z, samples=26)
    mats = common.create_viking_materials()
    rig = build_huscarl(mats)

    rig["root"].rotation_euler = (0.0, 0.0, math.radians(90.0))
    _set_pose(rig, _pose_idle, 0.0)
    blend_path = os.path.join(ROOT, "art-pilots/nextgen-units/source/vikings-huscarl.blend")
    common.save_blend(blend_path)

    if preview:
        prev_dir = os.path.join(HERE, ".work/preview-huscarl")
        os.makedirs(prev_dir, exist_ok=True)
        samples_list = [
            ("idle_S", _pose_idle, 0.0, 0),
            ("idle_SE", _pose_idle, 0.0, 1),
            ("idle_E", _pose_idle, 0.0, 2),
            ("idle_NW", _pose_idle, 0.0, 5),
            ("walk_SE", _pose_walk, 0.2, 1),
            ("run_SE", _pose_run, 0.2, 1),
            ("attack_wind_SE", _pose_attack, 0.25, 1),
            ("attack_hit_SE", _pose_attack, 0.50, 1),
            ("attack_hit_E", _pose_attack, 0.50, 2),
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
        print("HUSCARL_PREVIEW_DONE")
        return

    work_dir = os.path.join(HERE, ".work/vikings-huscarl")
    os.makedirs(work_dir, exist_ok=True)
    ax = int(round(info["ox"]))
    ay = int(round(info["oy"]))
    meta = {
        "id": "pilot-vikings-huscarl-3d",
        "unit": "vikings/huscarl",
        "fs": BOX_SIZE,
        "ax": ax,
        "ay": ay,
        "scale": 0.4,
        "anims": {},
    }

    for anim_name, n_frames, fps, loop, pose_fn in ANIMS:
        meta["anims"][anim_name] = {
            "n": n_frames,
            "fps": fps,
            "loop": loop,
            **({"hit": 4} if anim_name == "attack" else {}),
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
    print("HUSCARL_RENDER_DONE")


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = "--preview" in args
    render_huscarl(preview=preview)


if __name__ == "__main__":
    main()
