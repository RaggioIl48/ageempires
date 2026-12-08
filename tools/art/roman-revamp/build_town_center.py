"""Build and render the Roman Town Center (Forum & Curia Romana) for Classroom Empires.

Footprint: 3x3 tiles (u in [-1.45, 1.45], v in [-1.45, 1.45]), rendered at 2x HiDPI
(px_scale = 2.0 -> tiles = 6 in SpriteDef, or downsampled 2x -> tiles = 3).
"""

import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
sys.path.insert(0, HERE)

import bpy
import common


def build_town_center():
    common.reset_scene()
    res_x, res_y = 640, 560
    px_scale = 2.0
    target_z = 0.85
    info = common.setup_isometric_render(res_x, res_y, px_scale=px_scale, target_z=target_z, samples=64)
    mats = common.create_roman_materials()

    root = bpy.data.objects.new("RomanTownCenter", None)
    bpy.context.scene.collection.objects.link(root)

    # 1. Stepped stone plaza & travertine podium (strictly inside [-1.42, 1.42])
    common.add_tapered_box(
        "PlazaBase", 2.84, 2.84, 2.78, 2.78, 0.09, (0.0, 0.0, 0.0), mats["dark_stone"], parent=root
    )
    common.add_tapered_box(
        "PlazaPaving", 2.68, 2.68, 2.64, 2.64, 0.05, (0.0, 0.0, 0.09), mats["travertine_warm"], parent=root
    )
    # Decorative stepped plaza paving slabs in front of the portico (-Y side)
    common.add_box(
        "FrontMarbleApron", (1.65, 0.82, 0.03), (-0.22, -0.88, 0.145), mats["travertine"], parent=root
    )
    for ip in range(5):
        common.add_box(
            f"PlazaStrip_{ip}", (0.04, 0.78, 0.008), (-0.90 + ip * 0.34, -0.88, 0.163), mats["dark_stone"], parent=root
        )

    # Stepped podium under main Basilica/Curia hall
    common.add_tapered_box(
        "CuriaPodium", 1.62, 1.98, 1.56, 1.92, 0.24, (-0.22, 0.14, 0.14), mats["travertine"], parent=root
    )
    # Monumental front steps descending toward -Y (alternating travertine/marble risers for crisp lines)
    for s in range(4):
        step_w = 1.38 + s * 0.06
        step_d = 0.10
        step_h = 0.055
        common.add_box(
            f"FrontStep_{s}",
            (step_w, step_d, step_h),
            (-0.22, -0.78 - s * 0.095, 0.35 - s * 0.055),
            mats["marble"] if s % 2 == 0 else mats["travertine"],
            parent=root,
        )
    # Flanking cheek walls (parapets) beside the stairs
    for side in (-1, 1):
        common.add_box(
            f"StairCheek_{side}",
            (0.12, 0.42, 0.26),
            (-0.22 + side * 0.75, -0.92, 0.27),
            mats["travertine"],
            parent=root,
        )
        # Bronze tripod braziers at stair base
        bx, by = -0.22 + side * 0.75, -1.16
        common.add_cyl(f"BrazierBase_{side}", 0.09, 0.07, 0.16, 10, (bx, by, 0.22), mats["dark_stone"], parent=root)
        common.add_cyl(f"BrazierBowl_{side}", 0.06, 0.11, 0.09, 12, (bx, by, 0.34), mats["bronze_gold"], parent=root)

    # 2. Main Basilica / Curia body (set back from portico)
    hall_x, hall_y, hall_z = -0.22, 0.34, 0.38
    hall_w, hall_d, hall_h = 1.46, 1.42, 1.05
    common.add_box(
        "CuriaBody", (hall_w, hall_d, hall_h), (hall_x, hall_y, hall_z + hall_h * 0.5), mats["travertine"], parent=root
    )
    # Molded classical entablature cornice around hall
    common.add_box(
        "CuriaArchitrave", (hall_w + 0.06, hall_d + 0.06, 0.08), (hall_x, hall_y, hall_z + hall_h + 0.04), mats["marble"], parent=root
    )
    common.add_box(
        "CuriaCornice", (hall_w + 0.14, hall_d + 0.14, 0.07), (hall_x, hall_y, hall_z + hall_h + 0.11), mats["travertine"], parent=root
    )

    # Pilasters & recessed arched clerestory windows along both X flanks & rear
    for side in (-1, 1):
        px = hall_x + side * (hall_w * 0.5 + 0.015)
        for iy in range(4):
            wy = hall_y - 0.52 + iy * 0.35
            common.add_box(f"Pilaster_{side}_{iy}", (0.045, 0.085, hall_h), (px, wy, hall_z + hall_h * 0.5), mats["marble"], parent=root)
        for iw in range(3):
            wy = hall_y - 0.345 + iw * 0.35
            common.add_box(
                f"ClerestoryWin_{side}_{iw}",
                (0.03, 0.14, 0.28),
                (hall_x + side * (hall_w * 0.5 + 0.005), wy, hall_z + 0.72),
                mats["dark_interior"],
                parent=root,
            )
            common.add_cyl(
                f"ClerestoryArch_{side}_{iw}",
                0.07, 0.07, 0.035, 10,
                (hall_x + side * (hall_w * 0.5 + 0.005), wy, hall_z + 0.86),
                mats["dark_interior"],
                parent=root,
                rot=(0.0, math.pi / 2.0, 0.0),
            )

    # Recessed monumental doorway in front wall (-Y face of Curia body)
    door_y = hall_y - hall_d * 0.5
    common.add_box("DoorRecess", (0.52, 0.08, 0.74), (hall_x, door_y + 0.01, hall_z + 0.37), mats["dark_interior"], parent=root)
    common.add_box("DoorFrameTop", (0.64, 0.09, 0.09), (hall_x, door_y - 0.02, hall_z + 0.77), mats["marble"], parent=root)
    common.add_box("DoorLeaves", (0.44, 0.04, 0.68), (hall_x, door_y + 0.03, hall_z + 0.34), mats["wood_oak"], parent=root)
    # Twin vertical team banners flanking the portico doorway
    for side in (-1, 1):
        common.add_box(
            f"DoorBanner_{side}",
            (0.14, 0.025, 0.56),
            (hall_x + side * 0.44, door_y - 0.02, hall_z + 0.56),
            mats["team_fabric"],
            parent=root,
        )
        common.add_box(
            f"DoorBannerTrim_{side}",
            (0.16, 0.03, 0.04),
            (hall_x + side * 0.44, door_y - 0.025, hall_z + 0.84),
            mats["bronze_gold"],
            parent=root,
        )

    # 3. Hexastyle Classical Portico extending forward (-Y)
    portico_y = -0.68
    col_h = hall_h - 0.02
    for ic in range(6):
        cx = hall_x - 0.62 + ic * (1.24 / 5.0)
        common.add_roman_column(f"PorticoCol_{ic}", 0.056, col_h, (cx, portico_y, hall_z), mats, parent=root)

    # Portico entablature & triangular classical pediment
    portico_center_y = -0.14
    portico_span_d = 1.18
    roof_base_z = hall_z + hall_h + 0.14
    common.add_box(
        "PorticoFrieze", (hall_w + 0.10, 0.32, 0.15), (hall_x, portico_y + 0.06, hall_z + hall_h + 0.065), mats["marble"], parent=root
    )
    # Recessed crimson tympanum + golden laurel wreath
    ped_h = 0.44
    common.add_gable_prism(
        "TympanumRed", hall_w - 0.14, 0.08, ped_h - 0.08,
        (hall_x, portico_y - 0.08, roof_base_z - 0.01),
        mats["tympanum_red"],
        parent=root,
    )
    common.add_cyl(
        "TympanumWreath", 0.11, 0.11, 0.04, 14,
        (hall_x, portico_y - 0.12, roof_base_z + 0.17),
        mats["bronze_gold"], parent=root, rot=(math.pi * 0.5, 0.0, 0.0)
    )
    # Pediment outer marble frame beams (slightly lower than roof slab so terracotta never clips)
    hx = (hall_w + 0.12) * 0.5
    slope_len = math.hypot(hx, ped_h)
    slope_ang = math.atan2(ped_h, hx)
    for side in (-1, 1):
        common.add_box(
            f"PedimentRaking_{side}",
            (slope_len + 0.04, 0.12, 0.06),
            (hall_x + side * hx * 0.5, portico_y - 0.12, roof_base_z + ped_h * 0.5 - 0.02),
            mats["marble"],
            parent=root,
            rot=(0.0, side * slope_ang, 0.0),
        )
    common.add_box(
        "PedimentHorizontal",
        (hall_w + 0.18, 0.16, 0.06),
        (hall_x, portico_y - 0.10, roof_base_z - 0.02),
        mats["marble"],
        parent=root,
    )
    # Crimson & gold frieze band below pediment
    common.add_box(
        "PorticoCrimsonBand",
        (hall_w + 0.06, 0.04, 0.07),
        (hall_x, portico_y - 0.11, hall_z + hall_h + 0.065),
        mats["tympanum_red"],
        parent=root,
    )
    # Gilded Aquila crowning the pediment apex + side acroteria
    common.add_aquila("ApexAquila", (hall_x, portico_y - 0.10, roof_base_z + ped_h + 0.04), 0.78, mats, parent=root)
    for side in (-1, 1):
        common.add_sphere(
            f"Acroterion_{side}", 0.045, 8, 6,
            (hall_x + side * (hx + 0.01), portico_y - 0.10, roof_base_z + 0.05),
            mats["bronze_gold"],
            parent=root,
            scale=(1.0, 1.0, 1.5),
        )

    # Full ribbed terracotta gable roof spanning portico + main hall (core inset so it never pokes through!)
    total_roof_len = 1.98
    roof_center_y = 0.14
    common.add_gable_prism(
        "MainRoofCore", hall_w - 0.14, total_roof_len - 0.14, ped_h - 0.10,
        (hall_x, roof_center_y, roof_base_z - 0.02),
        mats["travertine_warm"],
        parent=root,
    )
    common.add_terracotta_gable_roof(
        "MainRoof",
        width_x=hall_w + 0.16,
        len_y=total_roof_len,
        height_z=ped_h,
        loc=(hall_x, roof_center_y, roof_base_z),
        mats=mats,
        parent=root,
        rib_step=0.09,
    )

    # 4. Asymmetric East/SE Colonnaded Civic Arcade Wing (+X side) for unmistakable RTS silhouette
    wing_x, wing_y, wing_z = 0.90, 0.24, 0.14
    wing_w, wing_d, wing_h = 0.84, 1.82, 0.78
    common.add_tapered_box(
        "WingPodium", wing_w + 0.08, wing_d + 0.08, wing_w + 0.04, wing_d + 0.04, 0.12,
        (wing_x, wing_y, wing_z), mats["travertine_warm"], parent=root
    )
    wz = wing_z + 0.12
    # Back inner core of wing (recessed dark arcade interior)
    common.add_box(
        "WingInnerWall", (0.44, wing_d - 0.16, wing_h), (wing_x - 0.14, wing_y, wz + wing_h * 0.5), mats["travertine"], parent=root
    )
    common.add_box(
        "WingArcadeShadow", (0.28, wing_d - 0.24, wing_h * 0.85), (wing_x + 0.10, wing_y, wz + wing_h * 0.425), mats["dark_interior"], parent=root
    )
    # Arched colonnade facing +X (down-right camera face)
    arch_xs = wing_x + 0.31
    for ia in range(4):
        ay = wing_y - 0.64 + ia * 0.425
        common.add_arched_wall_segment(
            f"WingArch_{ia}",
            width=0.425,
            thickness=0.11,
            height=wing_h,
            arch_w=0.26,
            arch_h=0.52,
            loc=(arch_xs, ay, wz),
            mat_wall=mats["travertine"],
            mat_arch_trim=mats["marble"],
            parent=root,
            rot_z=math.pi / 2.0,
        )
    # Wing cornice & sloped lean-to terracotta roof
    common.add_box("WingCornice", (wing_w + 0.06, wing_d + 0.06, 0.06), (wing_x, wing_y, wz + wing_h + 0.03), mats["marble"], parent=root)
    wing_slope_len = 0.94
    wing_slope_ang = math.radians(22.0)
    common.add_box(
        "WingRoofSlab",
        (wing_slope_len, wing_d + 0.10, 0.055),
        (wing_x + 0.02, wing_y, wz + wing_h + 0.18),
        mats["terracotta"],
        parent=root,
        rot=(0.0, wing_slope_ang, 0.0),
    )
    for ir in range(14):
        ry = wing_y - wing_d * 0.47 + (ir / 13.0) * (wing_d * 0.94)
        common.add_cyl(
            f"WingRib_{ir}",
            0.02, 0.02, wing_slope_len, 6,
            (wing_x + 0.02, ry, wz + wing_h + 0.21),
            mats["terracotta_ridge"],
            parent=root,
            rot=(0.0, math.pi / 2.0 + wing_slope_ang, 0.0),
            smooth=False,
        )

    # Team-colored imperial awning (velarium) along the SE arcade wing
    common.add_box(
        "ArcadeVelarium",
        (0.32, 1.32, 0.03),
        (wing_x + 0.44, wing_y - 0.06, wz + 0.56),
        mats["team_fabric"],
        parent=root,
        rot=(0.0, math.radians(26.0), 0.0),
    )
    for ip in range(3):
        py = wing_y - 0.64 + ip * 0.58
        common.add_cyl(
            f"VelariumPole_{ip}", 0.015, 0.015, 0.62, 6,
            (wing_x + 0.54, py, wz + 0.30),
            mats["bronze_gold"],
            parent=root,
        )

    # 5. Twin tall Roman Vexilla standards flanking the main front stairs (-Y)
    common.add_vexillum("Vexillum_L", (-1.12, -1.10, 0.14), 1.24, 0.34, 0.46, mats, parent=root, rot_z=math.radians(8.0))
    common.add_vexillum("Vexillum_R", (0.68, -1.10, 0.14), 1.24, 0.34, 0.46, mats, parent=root, rot_z=math.radians(-8.0))

    # Save .blend source
    blend_path = os.path.join(ROOT, "art-pilots/roman-revamp/source/romans-town_center.blend")
    common.save_blend(blend_path)

    # Render beauty & team mask
    work_dir = os.path.join(HERE, ".work")
    os.makedirs(work_dir, exist_ok=True)
    beauty_path = os.path.join(work_dir, "romans-town_center_beauty.png")
    mask_path = os.path.join(work_dir, "romans-town_center_mask.png")
    common.render_beauty_and_mask(info["scene"], beauty_path, mask_path, mask_samples=24)
    common.save_json(
        os.path.join(work_dir, "romans-town_center_meta.json"),
        {
            "id": "pilot-romans-town_center",
            "tiles_2x": 6,
            "tiles_1x": 3,
            "ox": info["ox"],
            "oy": info["oy"],
            "px_scale": px_scale,
            "res_x": res_x,
            "res_y": res_y,
        },
    )
    print("TOWN_CENTER_RENDER_DONE")


if __name__ == "__main__":
    build_town_center()
