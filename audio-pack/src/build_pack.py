#!/usr/bin/env python3
"""Build the Classroom Empires audio pack: synthesise -> level -> encode (ogg + mp3) -> manifest.

Usage (from audio-pack/):  python src/build_pack.py [--only id1,id2] [--no-music]
Requires: numpy, scipy (see requirements.txt) and ffmpeg/ffprobe on PATH.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import re
import subprocess
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))

import ambience as A  # noqa: E402
import combat as C  # noqa: E402
import dsp  # noqa: E402
import music as M  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
WAV = ROOT / "build" / "wav"
ASSETS = ROOT / "assets"

LIC = "CC0-1.0"
PROV = "Original procedural synthesis (numpy/scipy) in audio-pack/src; no third-party samples."


def variants(prefix, fn, n, cat, **kw):
    return [dict(id=f"{prefix}_{i + 1:02d}", fn=fn, cat=cat, **kw) for i in range(n)]


R = []  # registry
# kind: amb (leveled by RMS) | sfx (peak) | music
R += [
    dict(id="amb_forest_loop", fn=A.forest, cat="ambience", kind="amb", loop=True, tags=["forest", "birds", "wind"], events=["ambient:forest"],
         desc="Forest bed: layered wind, leaf rustle and sparse bird calls (original synthesized calls, not real species)."),
    dict(id="amb_river_loop", fn=A.river, cat="ambience", kind="amb", loop=True, tags=["water", "river"], events=["ambient:water"],
         desc="Running water bed with soft droplets."),
    dict(id="amb_village_loop", fn=A.village, cat="ambience", kind="amb", loop=True, tags=["village", "crowd", "work"], events=["ambient:village"],
         desc="Distant human activity: murmur, chopping, light hammering, clay and a cart creak. No intelligible speech."),
    dict(id="amb_forge_loop", fn=A.forge, cat="ambience", kind="amb", loop=True, tags=["forge", "anvil", "fire"], events=["building:blacksmith"],
         desc="Smithy: hammer on anvil in a heavy/light pattern, fire crackle, bellows and quench hiss. Positional: attach to the building."),
    dict(id="amb_field_loop", fn=A.field, cat="ambience", kind="amb", loop=True, tags=["field", "grass", "crickets"], events=["ambient:open_field"],
         desc="Open country: broad wind, grass hiss, crickets and a few distant birds."),
]
S = dict(cat="combat", kind="sfx", loop=False)
R += variants("sfx_sword_clash", C.sword_clash, 4, tags=["sword", "melee"], events=["clash"], desc="Blade on blade, short metallic ring.", **S)
R += variants("sfx_shield_block", C.shield_block, 3, tags=["shield", "melee"], events=["block"], desc="Blow absorbed by a wooden shield.", **S)
R += variants("sfx_sword_swing", C.sword_swing, 2, tags=["sword", "melee"], events=[], desc="Air whoosh of a blade swing.", **S)
R += variants("sfx_body_fall", C.body_fall, 3, tags=["death", "melee"], events=["death"], desc="Soldier falls: dull thud and armour rattle.", **S)
R += variants("sfx_arrow_shot", C.arrow_shot, 3, tags=["arrow", "ranged"], events=["arrow:launch"], desc="Bowstring twang and arrow launch.", **S)
R += variants("sfx_arrow_flyby", C.arrow_flyby, 3, tags=["arrow", "ranged"], events=["arrow:flight"], desc="Arrow passing overhead.", **S)
R += variants("sfx_arrow_hit_flesh", C.arrow_hit_flesh, 3, tags=["arrow", "impact"], events=["arrow:hit_unit"], desc="Arrow hits a unit.", **S)
R += variants("sfx_arrow_hit_wood", C.arrow_hit_wood, 3, tags=["arrow", "impact"], events=["arrow:hit_shield", "arrow:hit_building"], desc="Arrow sticks in wood or a shield.", **S)
R += [dict(id="sfx_arrow_volley_01", fn=C.arrow_volley, tags=["arrow", "volley"], events=["arrow:volley"], desc="Mass volley: release, flight and impacts over ~2.6 s.", **S)]
R += [
    dict(id="sfx_footsteps_march_loop", fn=C.footsteps_march, cat="combat", kind="sfx", loop=True, tags=["troops", "march"], events=["unit:move_group"], desc="Column of ~9 hobnailed soldiers marching (110 bpm)."),
    dict(id="sfx_footsteps_run_loop", fn=C.footsteps_run, cat="combat", kind="sfx", loop=True, tags=["troops", "run"], events=["unit:charge_group"], desc="Same column at a jog/charge pace."),
]
R += variants("sfx_footstep_single", C.footstep_single, 3, tags=["troops"], events=["unit:step"], desc="Single armoured footstep on dirt.", **S)
R += [
    dict(id="sfx_cavalry_gallop_loop", fn=C.cavalry_gallop, cat="combat", kind="sfx", loop=True, tags=["cavalry", "horse"], events=["unit:move_cavalry"], desc="Small troop of horses at a gallop, with tack jingle."),
    dict(id="sfx_cavalry_charge_01", fn=C.cavalry_charge, tags=["cavalry", "charge"], events=["charge"], desc="Charge that builds from a few to many horses (4.5 s).", **S),
    dict(id="sfx_horse_snort_01", fn=C.horse_snort, tags=["cavalry", "horse"], events=["unit:select_cavalry"], desc="Horse snort.", **S),
]
R += variants("sfx_building_hit_wood", C.building_hit_wood, 3, tags=["building", "siege"], events=["building:hit_wood"], desc="Heavy blow on timber: boom, crack, splinters.", **S)
R += variants("sfx_building_hit_stone", C.building_hit_stone, 3, tags=["building", "siege"], events=["building:hit_stone"], desc="Heavy blow on masonry: boom and falling rubble.", **S)
R += [
    dict(id="sfx_building_collapse_01", fn=C.building_collapse, tags=["building", "siege"], events=["building:destroyed"], desc="Structure collapses (4 s).", **S),
    dict(id="sfx_horn_alert_01", fn=C.horn_alert, tags=["horn", "alert"], events=["alert", "battle:start"], desc="Bronze horn: urgent triple blast, then a long note.", **S),
    dict(id="sfx_horn_retreat_01", fn=C.horn_retreat, tags=["horn", "retreat"], events=["retreat"], desc="Bronze horn: three falling drawn-out notes.", **S),
    dict(id="sfx_horn_rally_01", fn=C.horn_rally, tags=["horn", "rally"], events=["rally"], desc="Bronze horn: open rising call.", **S),
]
R += [
    dict(id="mus_peace_pax_in_agris", fn=M.peace, cat="music", kind="music", loop=False, tags=["peace", "development", "D Dorian", "76 bpm"], events=["music:peace"],
         desc="'Pax in Agris' - original peaceful theme: lyre arpeggios, wooden flute, drone, soft frame drum. Ends on the tonic; game should crossfade/loop at the integrator's discretion."),
    dict(id="mus_conflict_sub_signis", fn=M.conflict, cat="music", kind="music", loop=False, tags=["conflict", "battle", "E Phrygian", "108 bpm"], events=["music:conflict"],
         desc="'Sub Signis' - original conflict theme: low lyre ostinato, layered frame drums, bronze horn signal motif, grim flute line."),
]


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, check=True)


def encode(wav: pathlib.Path, dst_dir: pathlib.Path, kind: str):
    dst_dir.mkdir(parents=True, exist_ok=True)
    stem = wav.stem
    q = "3" if kind != "music" else "4"
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "libvorbis", "-q:a", q, str(dst_dir / f"{stem}.ogg")])
    br = {"amb": "80k", "sfx": "80k", "music": "128k"}[kind]
    ch = []
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", br, *ch, str(dst_dir / f"{stem}.mp3")])


def measure(path: pathlib.Path) -> dict:
    probe = json.loads(run(["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate,channels:format=duration,size", "-of", "json", str(path)]).stdout)
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    txt = r.stderr
    lufs = (re.findall(r"I:\s+(-?[\d.]+) LUFS", txt) or [None])[-1]
    peak = re.search(r"Peak:\s+(-?[\d.]+) dBFS", txt)
    return dict(
        duration_s=round(float(probe["format"]["duration"]), 3),
        bytes=int(probe["format"]["size"]),
        sample_rate=int(probe["streams"][0]["sample_rate"]),
        channels=int(probe["streams"][0]["channels"]),
        loudness_lufs=float(lufs) if lufs else None,
        true_peak_dbfs=float(peak.group(1)) if peak else None,
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--no-music", action="store_true")
    ap.add_argument("--manifest-only", action="store_true")
    args = ap.parse_args()
    only = set(filter(None, args.only.split(",")))
    WAV.mkdir(parents=True, exist_ok=True)
    out_entries = []
    for a in R:
        if args.no_music and a["kind"] == "music":
            continue
        if only and a["id"] not in only:
            continue
        cat_dir = ASSETS / a["cat"]
        if not args.manifest_only:
            dsp.seed(a["id"])
            x = dsp.finish(a["fn"](), a["kind"])
            if a["kind"] == "sfx" and not a["loop"]:
                x = dsp.fade(x, 0.0005, 0.01)
            wav = WAV / f"{a['id']}.wav"
            dsp.write_wav(wav, x)
            encode(wav, cat_dir, a["kind"])
            print("built", a["id"], flush=True)
        ogg = cat_dir / f"{a['id']}.ogg"
        mp3 = cat_dir / f"{a['id']}.mp3"
        m_ogg = measure(ogg)
        m_mp3 = measure(mp3)
        rel = lambda p: p.relative_to(ROOT).as_posix()  # noqa: E731
        out_entries.append({
            "id": a["id"],
            "category": a["cat"],
            "description": a["desc"],
            "tags": a["tags"],
            "loop": a["loop"],
            "loop_note": ("Seamless in the Ogg Vorbis file (equal-power crossfaded / circular). MP3 has encoder padding: prefer Ogg for looping." if a["loop"] else None),
            "suggested_events": a["events"],
            "files": {
                "ogg": {"path": rel(ogg), **m_ogg},
                "mp3": {"path": rel(mp3), **m_mp3},
            },
            "license": LIC,
            "provenance": PROV,
            "attribution": "None required.",
            "status": "ready",
        })
    if only or args.no_music:
        print("partial run: manifest not written")
        return
    manifest = {
        "schema": "classroom-empires/audio-manifest@1",
        "schema_note": "Proposed by T2A. The Claude playback-system spec was not available in this repository when this pack was produced; integrator should map fields as needed.",
        "pack": "classroom-empires-audio-t2a-v0.1",
        "generated_by": "audio-pack/src/build_pack.py",
        "default_license": LIC,
        "assets": out_entries,
        "voices": json.loads((ROOT / "voices" / "roman_voices.json").read_text(encoding="utf-8")),
    }
    (ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    (ROOT / "viewer" / "manifest.js").write_text("window.AUDIO_MANIFEST = " + json.dumps(manifest, ensure_ascii=False) + ";\n", encoding="utf-8")
    tot = sum(e["files"]["ogg"]["bytes"] for e in out_entries)
    print(f"manifest: {len(out_entries)} assets, ogg total {tot/1024:.0f} KiB")


if __name__ == "__main__":
    main()
