"""Build, rig, animate, and render Roman pilot infantry units in 8 directions (oga8):
  - romans-legionary (Imperial Roman Legionary: lorica segmentata, scutum, gladius, crested galea)
  - romans-triarius  (Veteran Roman Triarius: gilded lorica squamata, tall arched plume, sagum cape, hasta spear, oval shield)

Usage:
  blender --background --factory-startup --python build_units.py -- [legionary|triarius|all]
"""

import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
sys.path.insert(0, HERE)

import bpy
import bmesh
from mathutils import Euler, Vector
import common

BOX_SIZE = 224
PX_SCALE = 1.24
TARGET_Z = 0.88
HIP_Z = 0.88
THIGH_L = 0.44
SHIN_L = 0.44


def _empty(name: str, parent=None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    if parent:
        obj.parent = parent
    obj.location = loc
    obj.rotation_euler = rot
    return obj


def _solve_leg_ik(hip_pos: Vector, foot_pos: Vector):
    """Return (hip_pitch_x, knee_pitch_x) in local rig coords (front = -Y, up = +Z).
    Positive X rotation swings thigh forward toward -Y? Check right-hand rule around +X:
      Rotating (0, 0, -1) by +alpha around +X:
        y' = -(-1)*sin(alpha) = +sin(alpha)  (backward!)
        z' = (-1)*cos(alpha) = -cos(alpha)
      So NEGATIVE X rotation swings thigh FORWARD toward -Y!
      And POSITIVE X rotation bends shin BACKWARD toward +Y (natural knee bend)!
    """
    d = foot_pos - hip_pos
    dy = d.y  # negative is forward
    dz = d.z  # negative is down
    dist = min(THIGH_L + SHIN_L - 0.015, max(0.18, math.hypot(dy, dz)))
    # Angle from straight down (0, -1) in (y, z) plane: forward (-y) means positive angle_to_fwd
    # Specifically, straight down is (0, -1); rotating by theta around +X gives (sin(theta), -cos(theta)).
    # So theta_target = atan2(dy, -dz): negative when foot is forward (-Y).
    theta_target = math.atan2(dy, -dz)
    cos_hip = max(-1.0, min(1.0, (THIGH_L ** 2 + dist ** 2 - SHIN_L ** 2) / (2.0 * THIGH_L * dist)))
    alpha = math.acos(cos_hip)
    # Knee bends backward (+Y), so thigh leans slightly more forward (more negative theta):
    hip_x = theta_target - alpha
    cos_knee = max(-1.0, min(1.0, (THIGH_L ** 2 + SHIN_L ** 2 - dist ** 2) / (2.0 * THIGH_L * SHIN_L)))
    knee_bend = math.pi - math.acos(cos_knee)  # positive bends shin backward (+Y)
    return hip_x, knee_bend


def _build_base_rig(mats: dict):
    """Create hierarchical character rig (facing -Y, left = +X, right = -X)."""
    root = _empty("UnitRoot")
    pelvis = _empty("Pelvis", parent=root, loc=(0.0, 0.0, HIP_Z))
    torso = _empty("Torso", parent=pelvis, loc=(0.0, 0.0, 0.10))
    head = _empty("Head", parent=torso, loc=(0.0, 0.0, 0.50))

    l_shoulder = _empty("L_Shoulder", parent=torso, loc=(0.24, 0.0, 0.40))
    l_elbow = _empty("L_Elbow", parent=l_shoulder, loc=(0.03, 0.0, -0.27))
    l_hand = _empty("L_Hand", parent=l_elbow, loc=(0.0, 0.0, -0.24))

    r_shoulder = _empty("R_Shoulder", parent=torso, loc=(-0.25, 0.0, 0.40))
    r_elbow = _empty("R_Elbow", parent=r_shoulder, loc=(-0.03, 0.0, -0.27))
    r_hand = _empty("R_Hand", parent=r_elbow, loc=(0.0, 0.0, -0.24))

    l_hip = _empty("L_Hip", parent=pelvis, loc=(0.11, 0.0, 0.0))
    l_knee = _empty("L_Knee", parent=l_hip, loc=(0.0, 0.0, -THIGH_L))
    l_foot = _empty("L_Foot", parent=l_knee, loc=(0.0, 0.0, -SHIN_L))

    r_hip = _empty("R_Hip", parent=pelvis, loc=(-0.11, 0.0, 0.0))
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


def _populate_human_base(rig: dict, mats: dict, is_veteran: bool):
    """Attach heroized RTS human anatomy, tunic, belt, and leather sandals."""
    # Neck & head
    common.add_cyl("Neck", 0.068, 0.075, 0.14, 10, (0, 0, 0.03), mats["skin"], parent=rig["head"])
    common.add_sphere("Skull", 0.135, 14, 10, (0, -0.01, 0.14), mats["skin"], parent=rig["head"], scale=(0.94, 1.02, 1.12))
    # Nose bridge for subtle facial definition in close-ups
    common.add_box("Nose", (0.032, 0.04, 0.055), (0, -0.135, 0.13), mats["skin"], parent=rig["head"])

    # Pelvis / team-colored Roman tunic skirt
    common.add_cyl("TunicSkirt", 0.21, 0.17, 0.30, 12, (0, 0, -0.04), mats["team_fabric"], parent=rig["pelvis"])
    # Leather cingulum belt & bronze buckle
    common.add_cyl("Cingulum", 0.185, 0.185, 0.075, 12, (0, 0, 0.09), mats["leather"], parent=rig["pelvis"])
    common.add_box("BeltBuckle", (0.08, 0.04, 0.07), (0, -0.18, 0.09), mats["bronze_gold"], parent=rig["pelvis"])
    # Pteruges hanging leather/brass apron strips in front
    for ip in range(5):
        px = -0.10 + ip * 0.05
        common.add_box(f"ApronStrip_{ip}", (0.032, 0.02, 0.22), (px, -0.175, -0.05), mats["leather"], parent=rig["pelvis"])
        common.add_box(f"ApronStud_{ip}", (0.024, 0.024, 0.03), (px, -0.18, -0.14), mats["bronze_gold"], parent=rig["pelvis"])

    # Torso tunic under-layer
    common.add_cyl("TorsoTunic", 0.17, 0.21, 0.44, 12, (0, 0, 0.20), mats["team_fabric"], parent=rig["torso"])

    # Arms (team-colored short tunic sleeves + skin forearms)
    for side, sh, el, ha in [("L", rig["l_shoulder"], rig["l_elbow"], rig["l_hand"]), ("R", rig["r_shoulder"], rig["r_elbow"], rig["r_hand"])]:
        common.add_sphere(f"{side}_ShoulderCap", 0.078, 10, 8, (0, 0, 0), mats["team_fabric"], parent=sh)
        common.add_cyl(f"{side}_UpperArm", 0.068, 0.058, 0.26, 10, (0.01 if side == "L" else -0.01, 0, -0.14), mats["skin"], parent=sh)
        common.add_cyl(f"{side}_Forearm", 0.056, 0.046, 0.24, 10, (0, 0, -0.12), mats["skin"], parent=el)
        common.add_sphere(f"{side}_HandMesh", 0.052, 8, 6, (0, 0, 0), mats["skin"], parent=ha, scale=(0.9, 1.0, 1.15))

    # Legs (skin thighs/calves, optional bronze greaves for Triarius, caligae sandals)
    for side, hp, kn, ft in [("L", rig["l_hip"], rig["l_knee"], rig["l_foot"]), ("R", rig["r_hip"], rig["r_knee"], rig["r_foot"])]:
        common.add_cyl(f"{side}_Thigh", 0.088, 0.072, THIGH_L, 10, (0, 0, -THIGH_L * 0.5), mats["skin"], parent=hp)
        if is_veteran:
            common.add_cyl(f"{side}_Greave", 0.072, 0.056, SHIN_L * 0.86, 10, (0, -0.008, -SHIN_L * 0.46), mats["bronze_gold"], parent=kn)
        else:
            common.add_cyl(f"{side}_Shin", 0.068, 0.050, SHIN_L, 10, (0, 0, -SHIN_L * 0.5), mats["skin"], parent=kn)
        # Caliga sandal (grounded flat bottom at local Z = 0 of foot!)
        common.add_box(f"{side}_FootSandal", (0.105, 0.22, 0.075), (0, -0.055, 0.038), mats["leather"], parent=ft, bevel=0.012)
        common.add_cyl(f"{side}_AnkleWrap", 0.056, 0.052, 0.08, 8, (0, 0, 0.08), mats["leather"], parent=ft)


def build_legionary(mats: dict):
    """Assemble Imperial Roman Legionary (lorica segmentata, galea crest, scutum, gladius)."""
    rig = _build_base_rig(mats)
    _populate_human_base(rig, mats, is_veteran=False)

    # Articulated steel Lorica Segmentata torso bands + brass chest plates
    for ib in range(4):
        z_band = 0.08 + ib * 0.085
        r_b = 0.195 + ib * 0.012
        common.add_cyl(
            f"LoricaBand_{ib}", r_b, r_b + 0.008, 0.078, 14,
            (0, 0, z_band), mats["steel"], parent=rig["torso"],
        )
    # Shoulder armor guards (humeralia) + brass chest clasps
    for side in (-1, 1):
        common.add_box(
            f"ChestPlate_{side}", (0.11, 0.05, 0.14),
            (side * 0.11, -0.185, 0.34), mats["steel"], parent=rig["torso"],
        )
        common.add_box(
            f"BrassClasp_{side}", (0.04, 0.06, 0.06),
            (side * 0.08, -0.195, 0.33), mats["bronze_gold"], parent=rig["torso"],
        )
    for side, sh in [("L", rig["l_shoulder"]), ("R", rig["r_shoulder"])]:
        s = 1 if side == "L" else -1
        for ip in range(2):
            common.add_box(
                f"{side}_Pauldron_{ip}", (0.14, 0.17 - ip * 0.02, 0.06),
                (s * 0.02, 0.0, 0.02 - ip * 0.055), mats["steel"], parent=sh,
                rot=(0.0, s * math.radians(18.0 + ip * 10.0), 0.0),
            )

    # Imperial Galea helmet with cheek guards, neck guard, and bold longitudinal crest
    h = rig["head"]
    common.add_sphere("GaleaBowl", 0.155, 14, 10, (0, 0.0, 0.175), mats["steel"], parent=h, scale=(0.98, 1.05, 0.95))
    common.add_box("GaleaBrowRim", (0.28, 0.14, 0.042), (0, -0.10, 0.19), mats["bronze_gold"], parent=h)
    common.add_box("GaleaNeckGuard", (0.28, 0.15, 0.075), (0, 0.11, 0.08), mats["steel"], parent=h, rot=(math.radians(34.0), 0, 0))
    for side in (-1, 1):
        common.add_box(f"CheekGuard_{side}", (0.032, 0.10, 0.12), (side * 0.132, -0.02, 0.09), mats["bronze_gold"], parent=h)
    # Crest holder + prominent longitudinal team-colored horsehair crista
    common.add_box("CrestStem", (0.038, 0.055, 0.08), (0, 0.0, 0.33), mats["bronze_gold"], parent=h)
    common.add_box("CrestPlume", (0.090, 0.34, 0.165), (0, 0.02, 0.41), mats["team_crest"], parent=h, bevel=0.025)

    # Curved rectangular Scutum standing upright and angled front-left on forearm
    common.add_curved_shield(
        "LegionaryScutum",
        width=0.58, height=0.90, curve_radius=0.38, thickness=0.038,
        mats=mats, parent=rig["l_elbow"],
        loc=(0.13, 0.0, -0.14),
        rot=(math.radians(90.0), math.radians(-45.0), 0.0),
        oval=False,
    )

    # Gladius Hispaniensis in right hand (pointing forward -Y)
    rh = rig["r_hand"]
    common.add_cyl("GladiusGrip", 0.024, 0.024, 0.16, 8, (0, 0, 0), mats["leather"], parent=rh, rot=(math.radians(90.0), 0, 0))
    common.add_sphere("GladiusPommel", 0.040, 8, 6, (0, 0.09, 0), mats["bronze_gold"], parent=rh)
    common.add_box("GladiusGuard", (0.12, 0.040, 0.050), (0, -0.08, 0), mats["bronze_gold"], parent=rh)
    common.add_box("GladiusBlade", (0.078, 0.56, 0.026), (0, -0.37, 0), mats["steel"], parent=rh)
    common.add_tapered_box("GladiusTip", 0.078, 0.026, 0.008, 0.008, 0.14, (0, -0.65, 0), mats["steel"], parent=rh, rot=(math.radians(90.0), 0, 0))

    return rig


def _add_curved_cape(mats: dict, parent, loc):
    """Create a sculpted curved Roman sagum cloak hanging cleanly from the shoulders."""
    bm = bmesh.new()
    nx, nz = 8, 6
    h = 0.86
    grid_f = []
    grid_b = []
    thick = 0.026
    for iz in range(nz + 1):
        fz = iz / nz  # 0 at shoulders, 1 at hem
        z = -fz * h
        w = 0.42 + fz * 0.22
        r_arc = 0.24 + fz * 0.10
        y_drape = 0.14 + fz * 0.16 + math.sin(fz * math.pi) * 0.03
        rf = []
        rb = []
        for ix in range(nx + 1):
            fx = (ix / nx) * 2.0 - 1.0
            ang = fx * (w / r_arc) * 0.5
            x = math.sin(ang) * r_arc
            y = y_drape + (1.0 - math.cos(ang)) * -0.10
            rf.append(bm.verts.new((x, y, z)))
            rb.append(bm.verts.new((x, y + thick, z)))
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
    return common._finalize_bm(bm, "TriariusSagum", mats["team_fabric"], parent=parent, loc=loc, smooth=True)


def build_triarius(mats: dict):
    """Assemble Veteran Roman Triarius (gilded lorica squamata, sweeping plume, sagum cape, long hasta spear, oval shield)."""
    rig = _build_base_rig(mats)
    _populate_human_base(rig, mats, is_veteran=True)

    # Gilded bronze muscular / scale cuirass + shoulder clasps
    common.add_cyl("BronzeCuirass", 0.19, 0.23, 0.42, 14, (0, 0, 0.22), mats["bronze_gold"], parent=rig["torso"])
    for ib in range(3):
        common.add_cyl(
            f"ScaleRow_{ib}", 0.212 - ib * 0.008, 0.205 - ib * 0.008, 0.055, 14,
            (0, 0, 0.10 + ib * 0.075), mats["steel_dark"], parent=rig["torso"],
        )
    # Bronze shoulder pteruges + cloak clasps
    for side, sh in [("L", rig["l_shoulder"]), ("R", rig["r_shoulder"])]:
        s = 1 if side == "L" else -1
        common.add_box(f"{side}_BronzeShoulder", (0.15, 0.17, 0.06), (s * 0.02, 0, 0.02), mats["bronze_gold"], parent=sh, rot=(0, s * math.radians(16), 0))
    for side in (-1, 1):
        common.add_sphere(f"CloakClasp_{side}", 0.038, 8, 6, (side * 0.17, -0.06, 0.42), mats["bronze_gold"], parent=rig["torso"])

    # Flowing sculpted team-colored Sagum cloak hanging cleanly from upper shoulders
    rig["cape"] = _add_curved_cape(mats, rig["torso"], (0.0, 0.0, 0.42))

    # Tall Attic/Montefortino bronze veteran helmet with sweeping tall crest
    h = rig["head"]
    common.add_sphere("VetHelmetBowl", 0.16, 14, 10, (0, 0, 0.18), mats["bronze_gold"], parent=h, scale=(0.98, 1.06, 1.12))
    common.add_box("VetHelmetRim", (0.28, 0.15, 0.045), (0, -0.09, 0.19), mats["bronze_gold"], parent=h)
    for side in (-1, 1):
        common.add_box(f"VetCheek_{side}", (0.032, 0.10, 0.13), (side * 0.135, -0.02, 0.09), mats["bronze_gold"], parent=h)
    # Sweeping tall team plume (distinct silhouette!)
    common.add_cyl("VetPlumeStem", 0.026, 0.022, 0.12, 8, (0, 0.0, 0.36), mats["bronze_gold"], parent=h)
    common.add_sphere("VetPlumeArch", 0.18, 12, 8, (0, 0.05, 0.48), mats["team_crest"], parent=h, scale=(0.30, 1.25, 0.72))
    common.add_box("VetPlumeTail", (0.08, 0.10, 0.26), (0, 0.22, 0.36), mats["team_crest"], parent=h, rot=(math.radians(22.0), 0, 0))

    # Curved oval bronze-rimmed veteran shield upright and angled front-left on forearm
    common.add_curved_shield(
        "TriariusShield",
        width=0.56, height=0.84, curve_radius=0.40, thickness=0.036,
        mats=mats, parent=rig["l_elbow"],
        loc=(0.13, 0.0, -0.14),
        rot=(math.radians(90.0), math.radians(-45.0), 0.0),
        oval=True,
    )

    # Long Hasta Spear (~2.16m) held cleanly outside body in right hand
    rh = rig["r_hand"]
    common.add_cyl("HastaShaft", 0.026, 0.024, 1.88, 8, (0, -0.28, 0), mats["wood_spear"], parent=rh, rot=(math.radians(90.0), 0, 0))
    common.add_tapered_box("HastaHead", 0.082, 0.026, 0.008, 0.008, 0.28, (0, -1.22, 0), mats["steel"], parent=rh, rot=(math.radians(90.0), 0, 0))
    common.add_tapered_box("HastaButtSpike", 0.042, 0.042, 0.008, 0.008, 0.14, (0, 0.66, 0), mats["bronze_gold"], parent=rh, rot=(math.radians(-90.0), 0, 0))
    # Small team pennant just below spearhead
    common.add_box("HastaPennant", (0.020, 0.24, 0.09), (0.02, -1.06, -0.055), mats["team_fabric"], parent=rh)

    return rig


def _set_pose(rig: dict, pose_fn, phase: float, is_veteran: bool):
    p = pose_fn(phase, is_veteran)
    pelvis_loc = Vector(p["pelvis_loc"])
    rig["pelvis"].location = pelvis_loc
    rig["pelvis"].rotation_euler = p.get("pelvis_rot", (0.0, 0.0, 0.0))
    rig["torso"].rotation_euler = p.get("torso_rot", (0.0, 0.0, 0.0))
    rig["head"].rotation_euler = p.get("head_rot", (0.0, 0.0, 0.0))

    rig["l_shoulder"].rotation_euler = p["l_shoulder"]
    rig["l_elbow"].rotation_euler = p["l_elbow"]
    rig["l_hand"].rotation_euler = p.get("l_hand", (0.0, 0.0, 0.0))

    rig["r_shoulder"].rotation_euler = p["r_shoulder"]
    rig["r_elbow"].rotation_euler = p["r_elbow"]
    rig["r_hand"].rotation_euler = p.get("r_hand", (0.0, 0.0, 0.0))

    if "cape" in rig and "cape_rot" in p:
        rig["cape"].rotation_euler = p["cape_rot"]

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
            hip_x_off = 0.11 if side == "l" else -0.11
            hip_world = pelvis_loc + Vector((hip_x_off, 0.0, 0.0))
            hx, kx = _solve_leg_ik(hip_world, Vector(foot_vec))
            rig[f"{side}_hip"].rotation_euler = (hx, 0.0, 0.0)
            rig[f"{side}_knee"].rotation_euler = (kx, 0.0, 0.0)
            # Keep sandal sole level with ground during stance
            rig[f"{side}_foot"].rotation_euler = (-(hx + kx) * 0.85, 0.0, 0.0)


def _pose_idle(phase: float, is_veteran: bool):
    b = math.sin(phase * 2.0 * math.pi)
    return {
        "pelvis_loc": (0.0, 0.0, HIP_Z - 0.02 + b * 0.008),
        "pelvis_rot": (0.0, 0.0, math.radians(10.0)),
        "torso_rot": (math.radians(5.0 + b * 1.5), 0.0, math.radians(-8.0)),
        "head_rot": (0.0, 0.0, math.radians(-2.0)),
        "l_shoulder": (math.radians(-26.0), math.radians(8.0), math.radians(-16.0)),
        "l_elbow": (math.radians(-68.0), 0.0, math.radians(-10.0)),
        "r_shoulder": (math.radians(-20.0 + b * 3.0), math.radians(-16.0), math.radians(14.0)),
        "r_elbow": (math.radians(-64.0 if is_veteran else -54.0), 0.0, 0.0),
        "r_hand": (math.radians(48.0 if is_veteran else 16.0), 0.0, 0.0),
        "cape_rot": (math.radians(6.0 + b * 2.0), 0.0, 0.0),
        "l_foot_world": (0.13, -0.12, 0.0),
        "r_foot_world": (-0.13, 0.12, 0.0),
    }


def _locomotion_foot(phase: float, stride: float, lift: float):
    """Return (y, z) in local coords: flat stance sweep during [0, 0.5), lifted swing during [0.5, 1.0)."""
    p = phase % 1.0
    if p < 0.5:
        t = p / 0.5
        return (-0.5 + t) * stride, 0.0
    t = (p - 0.5) / 0.5
    return (0.5 - t) * stride, math.sin(t * math.pi) * lift


def _pose_walk(phase: float, is_veteran: bool):
    # Calibrated 0.68m foot sweep -> stride.mjs measures ~0.68 tiles (within [0.4, 1.05])
    stride = 0.68
    lift = 0.17
    ly, lz = _locomotion_foot(phase, stride, lift)
    ry, rz = _locomotion_foot(phase + 0.5, stride, lift)
    sway = math.sin(phase * 2.0 * math.pi)
    bob = abs(math.cos(phase * 2.0 * math.pi)) * 0.03
    return {
        "pelvis_loc": (0.0, 0.0, HIP_Z - 0.045 + bob),
        "pelvis_rot": (0.0, 0.0, math.radians(sway * 5.0)),
        "torso_rot": (math.radians(9.0), 0.0, math.radians(-sway * 7.0)),
        "head_rot": (math.radians(-4.0), 0.0, math.radians(sway * 2.0)),
        "l_shoulder": (math.radians(-28.0 - sway * 6.0), math.radians(8.0), math.radians(-14.0)),
        "l_elbow": (math.radians(-70.0), 0.0, math.radians(-8.0)),
        "r_shoulder": (math.radians(-12.0 + sway * 14.0), math.radians(-16.0), math.radians(12.0)),
        "r_elbow": (math.radians(-64.0 if is_veteran else -50.0), 0.0, 0.0),
        "r_hand": (math.radians(50.0 if is_veteran else 12.0), 0.0, 0.0),
        "cape_rot": (math.radians(10.0 + sway * 3.0), 0.0, 0.0),
        "l_foot_world": (0.12, ly, lz),
        "r_foot_world": (-0.12, ry, rz),
    }


def _pose_run(phase: float, is_veteran: bool):
    # Calibrated 1.08m foot sweep -> stride.mjs measures ~1.08 tiles (<14 px/frame, > walk.st)
    stride = 1.08
    lift = 0.24
    ly, lz = _locomotion_foot(phase, stride, lift)
    ry, rz = _locomotion_foot(phase + 0.5, stride, lift)
    sway = math.sin(phase * 2.0 * math.pi)
    bob = abs(math.cos(phase * 2.0 * math.pi)) * 0.055
    return {
        "pelvis_loc": (0.0, 0.0, HIP_Z - 0.095 + bob),
        "pelvis_rot": (0.0, 0.0, math.radians(sway * 8.0)),
        "torso_rot": (math.radians(22.0), 0.0, math.radians(-sway * 10.0)),
        "head_rot": (math.radians(-12.0), 0.0, math.radians(sway * 3.0)),
        "l_shoulder": (math.radians(-34.0 - sway * 8.0), math.radians(8.0), math.radians(-12.0)),
        "l_elbow": (math.radians(-76.0), 0.0, math.radians(-10.0)),
        "r_shoulder": (math.radians(-10.0 + sway * 16.0), math.radians(-16.0), math.radians(10.0)),
        "r_elbow": (math.radians(-72.0 if is_veteran else -55.0), 0.0, 0.0),
        "r_hand": (math.radians(60.0 if is_veteran else 20.0), 0.0, 0.0),
        "cape_rot": (math.radians(18.0 + sway * 5.0), 0.0, 0.0),
        "l_foot_world": (0.12, ly, lz),
        "r_foot_world": (-0.12, ry, rz),
    }


def _pose_attack(phase: float, is_veteran: bool):
    """8-frame strike peaking cleanly at frame 4 (phase = 0.5)."""
    # Smooth windup [0..0.35], sharp lunge/thrust [0.35..0.55], recovery [0.55..1.0]
    if phase < 0.35:
        k = -math.sin((phase / 0.35) * (math.pi * 0.5)) * 0.7  # windup negative
    elif phase < 0.55:
        t = (phase - 0.35) / 0.20
        k = -0.7 + t * 1.7  # snap to +1.0 at hit frame!
    else:
        t = (phase - 0.55) / 0.45
        k = 1.0 - t

    thrust = max(0.0, k)
    wind = max(0.0, -k)
    if is_veteran:
        # Triarius bracing behind oval shield and driving long hasta spear forward
        r_sh = (math.radians(-22.0 + wind * 38.0 - thrust * 46.0), math.radians(-16.0), math.radians(12.0))
        r_el = (math.radians(-78.0 + thrust * 62.0 - wind * 20.0), 0.0, 0.0)
        r_ha = (math.radians(62.0 - thrust * 42.0), 0.0, 0.0)
    else:
        # Legionary punching forward with gladius clearly past braced scutum
        r_sh = (math.radians(-18.0 + wind * 44.0 - thrust * 56.0), math.radians(-18.0), math.radians(14.0))
        r_el = (math.radians(-68.0 + thrust * 56.0 - wind * 25.0), 0.0, 0.0)
        r_ha = (math.radians(24.0 - thrust * 18.0), 0.0, 0.0)

    return {
        "pelvis_loc": (0.0, -thrust * 0.10, HIP_Z - 0.06 - thrust * 0.05),
        "pelvis_rot": (0.0, 0.0, math.radians(16.0 - thrust * 24.0 + wind * 14.0)),
        "torso_rot": (math.radians(8.0 + thrust * 18.0 - wind * 8.0), 0.0, math.radians(-10.0 + thrust * 18.0 - wind * 12.0)),
        "head_rot": (math.radians(-6.0), 0.0, math.radians(-4.0)),
        "l_shoulder": (math.radians(-34.0 - thrust * 10.0), math.radians(10.0), math.radians(-12.0)),
        "l_elbow": (math.radians(-72.0), 0.0, math.radians(-8.0)),
        "r_shoulder": r_sh,
        "r_elbow": r_el,
        "r_hand": r_ha,
        "cape_rot": (math.radians(12.0 + thrust * 10.0), 0.0, 0.0),
        "l_foot_world": (0.14, -0.22 - thrust * 0.14, 0.0),
        "r_foot_world": (-0.14, 0.24, 0.0),
    }


def _pose_die(phase: float, is_veteran: bool):
    """Collapse backward onto the ground cleanly within the 200x200 frame."""
    t = min(1.0, phase * 1.15)
    ease = 1.0 - (1.0 - t) ** 2
    fall_x = math.radians(84.0 * ease)
    hip_z = HIP_Z * (1.0 - ease) + 0.14 * ease
    y_shift = 0.28 * ease
    return {
        "pelvis_loc": (0.0, y_shift, hip_z),
        "pelvis_rot": (fall_x, 0.0, math.radians(12.0 * ease)),
        "torso_rot": (math.radians(10.0 * ease), 0.0, math.radians(-10.0 * ease)),
        "head_rot": (math.radians(14.0 * ease), 0.0, 0.0),
        "l_shoulder": (math.radians(-20.0 + 48.0 * ease), math.radians(22.0 * ease), math.radians(-20.0)),
        "l_elbow": (math.radians(-50.0 + 25.0 * ease), 0.0, 0.0),
        "r_shoulder": (math.radians(-18.0 + 60.0 * ease), math.radians(-28.0 * ease), math.radians(18.0)),
        "r_elbow": (math.radians(-45.0 + 25.0 * ease), 0.0, 0.0),
        "r_hand": (math.radians(25.0), 0.0, 0.0),
        "cape_rot": (math.radians(-6.0), 0.0, 0.0),
        "leg_angles": {
            "l_hip": (math.radians(-18.0 * ease), 0.0, math.radians(6.0 * ease)),
            "l_knee": (math.radians(22.0 * (1.0 - ease * 0.5)), 0.0, 0.0),
            "r_hip": (math.radians(-10.0 * ease), 0.0, math.radians(-8.0 * ease)),
            "r_knee": (math.radians(28.0 * (1.0 - ease * 0.6)), 0.0, 0.0),
        },
    }


ANIMS = [
    ("idle", 6, 4, True, _pose_idle),
    ("walk", 10, 12, True, _pose_walk),
    ("run", 10, 15, True, _pose_run),
    ("attack", 8, 12, True, _pose_attack),
    ("die", 8, 10, False, _pose_die),
]


def render_unit(unit_key: str):
    is_veteran = unit_key == "triarius"
    common.reset_scene()
    info = common.setup_isometric_render(BOX_SIZE, BOX_SIZE, px_scale=PX_SCALE, target_z=TARGET_Z, samples=24)
    mats = common.create_roman_materials()

    rig = build_triarius(mats) if is_veteran else build_legionary(mats)

    # Save source .blend in neutral idle SE pose
    rig["root"].rotation_euler = (0.0, 0.0, math.radians(90.0))
    _set_pose(rig, _pose_idle, 0.0, is_veteran)
    blend_path = os.path.join(ROOT, f"art-pilots/roman-revamp/source/romans-{unit_key}.blend")
    common.save_blend(blend_path)

    work_dir = os.path.join(HERE, f".work/romans-{unit_key}")
    os.makedirs(work_dir, exist_ok=True)
    ax = int(round(info["ox"]))
    ay = int(round(info["oy"]))
    meta = {
        "id": f"pilot-romans-{unit_key}-3d",
        "unit": f"romans/{unit_key}",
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
            _set_pose(rig, pose_fn, phase, is_veteran)
            for d in range(8):
                # OGA8 angle: front (-Y) rotated by (d + 1) * 45 deg around +Z
                rig["root"].rotation_euler = (0.0, 0.0, math.radians(((d + 1) % 8) * 45.0))
                b_path = os.path.join(work_dir, f"{anim_name}_d{d}_f{f}_beauty.png")
                m_path = os.path.join(work_dir, f"{anim_name}_d{d}_f{f}_mask.png")
                common.render_beauty_and_mask(info["scene"], b_path, m_path, mask_samples=8)

    common.save_json(os.path.join(work_dir, "meta.json"), meta)
    print(f"UNIT_RENDER_DONE:{unit_key}")


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["all"]
    target = args[0] if args else "all"
    targets = ["legionary", "triarius"] if target == "all" else [target]
    for u in targets:
        render_unit(u)


if __name__ == "__main__":
    main()
