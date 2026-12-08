"""Build and render the Roman Castrum (Castrum Legionis) for Classroom Empires.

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


def _add_crenellated_wall(prefix: str, length: float, thickness: float, height: float, loc, mats: dict, parent, rot_z: float, merlons: int = 5):
    grp = bpy.data.objects.new(prefix, None)
    bpy.context.scene.collection.objects.link(grp)
    grp.parent = parent
    grp.location = loc
    grp.rotation_euler = (0.0, 0.0, rot_z)

    # Battered plinth + main ashlar wall
    common.add_tapered_box(
        f"{prefix}_Plinth", length, thickness + 0.08, length, thickness, 0.16,
        (0.0, 0.0, 0.0), mats["dark_stone"], parent=grp
    )
    common.add_box(
        f"{prefix}_Body", (length, thickness, height - 0.16),
        (0.0, 0.0, 0.16 + (height - 0.16) * 0.5), mats["travertine_warm"], parent=grp
    )
    # Stone stringcourse molding
    common.add_box(
        f"{prefix}_Ledge", (length + 0.02, thickness + 0.04, 0.05),
        (0.0, 0.0, height + 0.025), mats["travertine"], parent=grp
    )
    # Distinct merlons (pinnae) along outer edge
    mw = (length * 0.84) / (merlons * 1.6)
    for i in range(merlons):
        mx = -length * 0.40 + (i / max(1, merlons - 1)) * (length * 0.80)
        common.add_box(
            f"{prefix}_Merlon_{i}", (mw, thickness * 0.42, 0.15),
            (mx, -thickness * 0.28, height + 0.125), mats["travertine"], parent=grp
        )
        common.add_box(
            f"{prefix}_MerlonCap_{i}", (mw + 0.02, thickness * 0.48, 0.03),
            (mx, -thickness * 0.28, height + 0.215), mats["marble"], parent=grp
        )
    # Inner timber sentry catwalk (strictly INSIDE the courtyard: +Y when front wall faces -Y!)
    common.add_box(
        f"{prefix}_Catwalk", (length * 0.92, 0.20, 0.045),
        (0.0, thickness * 0.5 + 0.09, height - 0.14), mats["wood_oak"], parent=grp
    )
    # Stone buttresses along the outer wall face for architectural rhythm
    for ib in range(3):
        bx = -length * 0.32 + ib * (length * 0.32)
        common.add_box(
            f"{prefix}_Buttress_{ib}", (0.10, 0.06, height * 0.82),
            (bx, -thickness * 0.5 - 0.02, height * 0.41), mats["travertine"], parent=grp
        )
    return grp


def _add_corner_tower(prefix: str, loc, mats: dict, parent, has_pennant: bool = False):
    grp = bpy.data.objects.new(prefix, None)
    bpy.context.scene.collection.objects.link(grp)
    grp.parent = parent
    grp.location = loc

    w = 0.58
    stone_h = 0.92
    timber_h = 0.30
    common.add_tapered_box(f"{prefix}_Base", w + 0.08, w + 0.08, w, w, 0.18, (0, 0, 0), mats["dark_stone"], parent=grp)
    common.add_box(f"{prefix}_Shaft", (w, w, stone_h - 0.18), (0, 0, 0.18 + (stone_h - 0.18) * 0.5), mats["travertine"], parent=grp)
    # Ashlar stringcourse band + corner timber framing
    common.add_box(f"{prefix}_MidBand", (w + 0.04, w + 0.04, 0.05), (0, 0, 0.54), mats["travertine_warm"], parent=grp)
    common.add_box(f"{prefix}_Cornice", (w + 0.07, w + 0.07, 0.06), (0, 0, stone_h + 0.03), mats["travertine_warm"], parent=grp)
    # Timber upper watch gallery
    common.add_box(f"{prefix}_Gallery", (w + 0.02, w + 0.02, timber_h), (0, 0, stone_h + 0.06 + timber_h * 0.5), mats["wood_oak"], parent=grp)
    # Dark observation slots on visible faces
    for side in (-1, 1):
        common.add_box(f"{prefix}_SlotX_{side}", (0.03, 0.16, 0.16), (side * (w * 0.5 + 0.01), 0, stone_h + 0.20), mats["dark_interior"], parent=grp)
        common.add_box(f"{prefix}_SlotY_{side}", (0.16, 0.03, 0.16), (0, side * (w * 0.5 + 0.01), stone_h + 0.20), mats["dark_interior"], parent=grp)
    # Terracotta pyramidal roof + bronze finial
    roof_z = stone_h + 0.06 + timber_h
    common.add_pyramid_roof(f"{prefix}_Roof", w + 0.20, w + 0.20, 0.38, (0, 0, roof_z), mats["terracotta"], parent=grp)
    common.add_sphere(f"{prefix}_Finial", 0.04, 8, 6, (0, 0, roof_z + 0.40), mats["bronze_gold"], parent=grp, scale=(1.0, 1.0, 1.5))
    if has_pennant:
        common.add_cyl(f"{prefix}_FlagPole", 0.014, 0.012, 0.36, 6, (0, 0, roof_z + 0.56), mats["bronze_gold"], parent=grp)
        common.add_box(f"{prefix}_Flag", (0.24, 0.02, 0.14), (0.12, 0.0, roof_z + 0.65), mats["team_fabric"], parent=grp)
    return grp


def build_castrum():
    common.reset_scene()
    res_x, res_y = 640, 560
    px_scale = 2.0
    target_z = 0.85
    info = common.setup_isometric_render(res_x, res_y, px_scale=px_scale, target_z=target_z, samples=64)
    mats = common.create_roman_materials()

    root = bpy.data.objects.new("RomanCastrum", None)
    bpy.context.scene.collection.objects.link(root)

    # 1. Fortified courtyard earth/stone base (strictly inside [-1.42, 1.42])
    common.add_tapered_box(
        "CastrumPlinth", 2.82, 2.82, 2.74, 2.74, 0.10, (0, 0, 0), mats["dark_stone"], parent=root
    )
    common.add_box(
        "CourtyardGround", (2.46, 2.46, 0.05), (0, 0, 0.125), mats["courtyard_gravel"], parent=root
    )
    # Paved stone Via Praetoria walkway from front gate (-Y) to Principia
    common.add_box(
        "ViaPraetoria", (0.56, 1.32, 0.025), (0.0, -0.68, 0.155), mats["travertine_warm"], parent=root
    )

    # 2. Four corner towers (Turres) — front towers carry team pennants
    tc = 1.08
    for name, (tx, ty), flag in [
        ("Tower_SW", (-tc, -tc), True),
        ("Tower_SE", (tc, -tc), True),
        ("Tower_NW", (-tc, tc), False),
        ("Tower_NE", (tc, tc), False),
    ]:
        _add_corner_tower(name, (tx, ty, 0.10), mats, root, has_pennant=flag)

    # 3. Perimeter defensive walls (rot_z puts outer merlons facing outward, catwalk strictly inside courtyard!)
    # Local -Y = outward, local +Y = inward courtyard:
    #   Wall_S (-Y side): rot_z = 0
    #   Wall_E (+X side): local -Y must map to +X -> rot_z = +90 deg (+pi/2)
    #   Wall_N (+Y side): local -Y must map to +Y -> rot_z = 180 deg (pi)
    #   Wall_W (-X side): local -Y must map to -X -> rot_z = -90 deg (-pi/2)
    wall_h = 0.68
    wall_t = 0.22
    _add_crenellated_wall("Wall_N", 1.62, wall_t, wall_h, (0.0, tc, 0.10), mats, root, math.pi, merlons=5)
    _add_crenellated_wall("Wall_W", 1.62, wall_t, wall_h, (-tc, 0.0, 0.10), mats, root, -math.pi * 0.5, merlons=5)
    _add_crenellated_wall("Wall_E", 1.62, wall_t, wall_h, (tc, 0.0, 0.10), mats, root, math.pi * 0.5, merlons=5)

    # Front (-Y) flanking wall stubs left & right of gatehouse
    _add_crenellated_wall("Wall_S_L", 0.48, wall_t, wall_h, (-0.58, -tc, 0.10), mats, root, 0.0, merlons=2)
    _add_crenellated_wall("Wall_S_R", 0.48, wall_t, wall_h, (0.58, -tc, 0.10), mats, root, 0.0, merlons=2)

    # 4. Monumental Porta Praetoria Gatehouse on front (-Y) wall
    gate_y = -1.12
    gate_h = 0.92
    common.add_arched_wall_segment(
        "PortaPraetoria",
        width=0.84,
        thickness=0.34,
        height=gate_h,
        arch_w=0.44,
        arch_h=0.62,
        loc=(0.0, gate_y, 0.10),
        mat_wall=mats["travertine"],
        mat_arch_trim=mats["marble"],
        mat_interior=mats["dark_interior"],
        parent=root,
    )
    # Iron-studded oak gate doors slightly recessed
    common.add_box("GateDoors", (0.38, 0.05, 0.54), (0.0, gate_y + 0.05, 0.37), mats["wood_oak"], parent=root)
    common.add_box("GateBarH", (0.38, 0.06, 0.04), (0.0, gate_y + 0.045, 0.30), mats["iron_dark"], parent=root)
    common.add_box("GateBarH2", (0.38, 0.06, 0.04), (0.0, gate_y + 0.045, 0.46), mats["iron_dark"], parent=root)
    # Marble SPQR / legionary plaque & gatehouse battlements
    common.add_box("GatePlaque", (0.54, 0.05, 0.13), (0.0, gate_y - 0.17, 0.84), mats["marble"], parent=root)
    common.add_box("GateEagleMedallion", (0.14, 0.06, 0.10), (0.0, gate_y - 0.18, 0.84), mats["bronze_gold"], parent=root)
    common.add_box("GateLedge", (0.90, 0.38, 0.05), (0.0, gate_y, 0.10 + gate_h + 0.025), mats["travertine_warm"], parent=root)
    for gm in range(4):
        gx = -0.34 + gm * (0.68 / 3.0)
        common.add_box(f"GateMerlon_{gm}", (0.13, 0.12, 0.14), (gx, gate_y - 0.12, 0.10 + gate_h + 0.12), mats["travertine"], parent=root)
    # Twin team-colored shields mounted on gatehouse parapet + 2 on East wall + flanking vexilla
    for side in (-1, 1):
        common.add_curved_shield(
            f"GateShield_{side}",
            width=0.20, height=0.26, curve_radius=0.22, thickness=0.022,
            mats=mats, parent=root,
            loc=(side * 0.30, gate_y - 0.20, 0.68),
        )
        common.add_curved_shield(
            f"EastWallShield_{side}",
            width=0.22, height=0.28, curve_radius=0.24, thickness=0.022,
            mats=mats, parent=root,
            loc=(tc + 0.15, side * 0.34, 0.54),
            rot=(0.0, 0.0, math.pi * 0.5),
        )
    common.add_vexillum("GateVexillum_L", (-0.54, -1.32, 0.10), 1.18, 0.30, 0.40, mats, parent=root)
    common.add_vexillum("GateVexillum_R", (0.54, -1.32, 0.10), 1.18, 0.30, 0.40, mats, parent=root)

    # 5. Central Principia (Command HQ) inside courtyard (offset slightly toward +Y)
    hq_x, hq_y, hq_z = 0.0, 0.40, 0.15
    hq_w, hq_d, hq_h = 1.24, 0.88, 0.78
    common.add_tapered_box(
        "PrincipiaPodium", hq_w + 0.14, hq_d + 0.14, hq_w + 0.08, hq_d + 0.08, 0.14,
        (hq_x, hq_y, hq_z), mats["travertine_warm"], parent=root
    )
    hz = hq_z + 0.14
    common.add_box("PrincipiaBody", (hq_w, hq_d - 0.18, hq_h), (hq_x, hq_y + 0.09, hz + hq_h * 0.5), mats["travertine"], parent=root)
    common.add_box("PrincipiaDoor", (0.34, 0.06, 0.52), (hq_x, hq_y - 0.26, hz + 0.26), mats["dark_interior"], parent=root)
    # Colonnaded porch along -Y front of Principia
    for ic in range(4):
        cx = hq_x - 0.46 + ic * (0.92 / 3.0)
        common.add_roman_column(f"PrincipiaCol_{ic}", 0.042, hq_h, (cx, hq_y - 0.38, hz), mats, parent=root)
    common.add_box("PrincipiaArchitrave", (hq_w + 0.08, hq_d + 0.08, 0.08), (hq_x, hq_y, hz + hq_h + 0.04), mats["marble"], parent=root)
    # Ribbed terracotta roof (core inset so it never pokes through!)
    common.add_gable_prism(
        "PrincipiaRoofCore", hq_d - 0.08, hq_w - 0.08, 0.28,
        (hq_x, hq_y, hz + hq_h + 0.07),
        mats["travertine_warm"],
        parent=root,
        rot=(0.0, 0.0, math.pi * 0.5),
    )
    common.add_terracotta_gable_roof(
        "PrincipiaRoof",
        width_x=hq_d + 0.14,
        len_y=hq_w + 0.14,
        height_z=0.36,
        loc=(hq_x, hq_y, hz + hq_h + 0.08),
        mats=mats,
        parent=root,
        rot_z=math.pi * 0.5,
        rib_step=0.09,
    )
    common.add_aquila("PrincipiaAquila", (hq_x, hq_y, hz + hq_h + 0.48), 0.56, mats, parent=root, rot_z=-math.pi * 0.25)

    # 6. Team-colored Command Tent / Pavilion (Praetorium canopy) & shield racks in front yard
    tent_x, tent_y, tent_z = 0.52, -0.38, 0.15
    for sx in (-0.24, 0.24):
        for sy in (-0.22, 0.22):
            common.add_cyl(f"TentPost_{sx}_{sy}", 0.018, 0.016, 0.44, 6, (tent_x + sx, tent_y + sy, tent_z + 0.22), mats["wood_oak"], parent=root)
    common.add_pyramid_roof("CommandTentRoof", 0.62, 0.58, 0.24, (tent_x, tent_y, tent_z + 0.42), mats["team_fabric"], parent=root)
    common.add_sphere("CommandTentFinial", 0.032, 8, 6, (tent_x, tent_y, tent_z + 0.68), mats["bronze_gold"], parent=root)

    # Weapon & shield rack on left side of courtyard
    rack_x, rack_y = -0.58, -0.44
    common.add_box("ShieldRackFrame", (0.48, 0.12, 0.05), (rack_x, rack_y, tent_z + 0.24), mats["wood_oak"], parent=root)
    for ir in range(3):
        common.add_curved_shield(
            f"RackScutum_{ir}",
            width=0.14, height=0.22, curve_radius=0.18, thickness=0.02,
            mats=mats, parent=root,
            loc=(rack_x - 0.15 + ir * 0.15, rack_y - 0.06, tent_z + 0.16),
            rot=(math.radians(-12.0), 0.0, 0.0),
        )

    # Draped team banner along the Principia porch frieze
    common.add_box(
        "PrincipiaBanner",
        (0.76, 0.025, 0.22),
        (hq_x, hq_y - 0.43, hz + hq_h - 0.04),
        mats["team_fabric"],
        parent=root,
    )

    # Save .blend source
    blend_path = os.path.join(ROOT, "art-pilots/roman-revamp/source/romans-castrum.blend")
    common.save_blend(blend_path)

    # Render beauty & team mask
    work_dir = os.path.join(HERE, ".work")
    os.makedirs(work_dir, exist_ok=True)
    beauty_path = os.path.join(work_dir, "romans-castrum_beauty.png")
    mask_path = os.path.join(work_dir, "romans-castrum_mask.png")
    common.render_beauty_and_mask(info["scene"], beauty_path, mask_path, mask_samples=24)
    common.save_json(
        os.path.join(work_dir, "romans-castrum_meta.json"),
        {
            "id": "pilot-romans-castrum",
            "tiles_2x": 6,
            "tiles_1x": 3,
            "ox": info["ox"],
            "oy": info["oy"],
            "px_scale": px_scale,
            "res_x": res_x,
            "res_y": res_y,
        },
    )
    print("CASTRUM_RENDER_DONE")


if __name__ == "__main__":
    build_castrum()
