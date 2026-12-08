"""Combat one-shots and short loops. One-shots return mono (n,), loops return stereo (n, 2)."""
from __future__ import annotations

import numpy as np

from ambience import metal_ring, thud
from dsp import SR, TWO_PI, T, canvas, expdec, filt, put, reverb, rng, smooth, white


def burst(d, lo, hi, tau, attack=0.001):
    n = int(d * SR)
    return filt(white(n), "bp", [lo, hi], 2) * expdec(d, tau, attack)


# ---------- melee ----------
def sword_clash() -> np.ndarray:
    base = rng.uniform(1100, 1900)
    ring = metal_ring(base, 0.7, rng.uniform(0.18, 0.32), (1, 2.76, 5.4, 8.93, 13.3)) * 0.5
    r2 = 0.35 * metal_ring(base * rng.uniform(1.4, 1.6), 0.5, 0.12, (1, 2.3, 4.1))
    ring[: len(r2)] += r2
    hit = burst(0.06, 1500, 9000, 0.008) * 1.4
    scrape = burst(0.18, 3000, 8000, 0.06, 0.01) * 0.25
    out = np.zeros(int(0.8 * SR))
    out[: len(ring)] += ring
    out[: len(hit)] += hit
    out[int(0.015 * SR) : int(0.015 * SR) + len(scrape)] += scrape
    return reverb(fade(out), 0.4, 0.5, 0.1, extend=False)


def fade(x, fout=0.02):
    from dsp import fade as _f

    return _f(x, 0.0005, fout)


def shield_block() -> np.ndarray:
    out = np.zeros(int(0.5 * SR))
    body = thud(rng.uniform(150, 220), 0.06, 0.45)
    crack = burst(0.05, 900, 3500, 0.01) * 1.0
    wood = metal_ring(rng.uniform(260, 340), 0.25, 0.05, (1, 1.8, 2.9)) * 0.25
    out[: len(body)] += body
    out[: len(crack)] += crack * 0.8
    out[: len(wood)] += wood
    out += 0.0
    return reverb(fade(out), 0.3, 0.4, 0.08)


def sword_swing() -> np.ndarray:
    d = 0.35
    t = T(d)
    s = np.zeros_like(t)
    for lo, hi, pk in ((600, 1500, 0.1), (1200, 3200, 0.14), (2500, 6000, 0.17)):
        s += filt(white(len(t)), "bp", [lo, hi], 2) * np.exp(-((t - pk) ** 2) / (2 * 0.05**2))
    return fade(s * 0.6)


def body_fall() -> np.ndarray:
    out = np.zeros(int(0.6 * SR))
    b = thud(70, 0.08, 0.5)
    out[: len(b)] += b
    c = filt(white(int(0.25 * SR)), "lp", 700, 2) * expdec(0.25, 0.05)
    out[: len(c)] += c * 0.6
    r = metal_ring(rng.uniform(900, 1300), 0.3, 0.07, (1, 2.4, 5.3)) * 0.12  # armour rattle
    out[int(0.04 * SR) : int(0.04 * SR) + len(r)] += r
    return fade(out)


# ---------- archery ----------
def bow_twang() -> np.ndarray:
    t = T(0.5)
    f = rng.uniform(180, 230)
    s = sum((1 / k) * np.sin(TWO_PI * f * k * t) * np.exp(-t / (0.14 / k**0.6)) for k in range(1, 7))
    click = burst(0.02, 2000, 7000, 0.004)
    s[: len(click)] += click * 0.6
    return s


def whoosh(d=0.45, hi_start=4200, hi_end=1400, peak=0.45) -> np.ndarray:
    t = T(d)
    s = np.zeros_like(t)
    bands = np.geomspace(hi_start, hi_end, 6)
    for i, c in enumerate(bands):
        tp = d * (0.15 + 0.15 * i) * (peak / 0.45)
        g = np.exp(-((t - tp) ** 2) / (2 * (d * 0.16) ** 2))
        s += filt(white(len(t)), "bp", [c * 0.7, c * 1.3], 2) * g
    return s * np.sin(np.pi * np.clip(t / d, 0, 1)) ** 0.5


def arrow_shot() -> np.ndarray:
    out = np.zeros(int(0.9 * SR))
    tw = bow_twang()
    out[: len(tw)] += tw * 0.9
    w = whoosh(0.5, 4800, 2000, 0.3)
    out[int(0.05 * SR) : int(0.05 * SR) + len(w)] += w * 0.5
    return fade(out)


def arrow_flyby() -> np.ndarray:
    return fade(whoosh(rng.uniform(0.35, 0.55), 5200, 1500, 0.5) * 1.0)


def arrow_hit_flesh() -> np.ndarray:
    out = np.zeros(int(0.35 * SR))
    th = thud(rng.uniform(95, 130), 0.05, 0.3)
    sq = filt(white(int(0.12 * SR)), "lp", 1100, 2) * expdec(0.12, 0.03)
    out[: len(th)] += th
    out[: len(sq)] += sq * 0.9
    return fade(out)


def arrow_hit_wood() -> np.ndarray:
    out = np.zeros(int(0.6 * SR))
    t = T(0.6)
    tock = metal_ring(rng.uniform(520, 700), 0.2, 0.04, (1, 2.1, 3.7)) * 0.7
    thr = np.sin(TWO_PI * rng.uniform(210, 260) * t) * (1 + 0.5 * np.sin(TWO_PI * 38 * t)) * np.exp(-t / 0.12) * 0.35
    click = burst(0.02, 1500, 6000, 0.005)
    out[: len(tock)] += tock
    out += thr
    out[: len(click)] += click
    return fade(out)


def arrow_volley() -> np.ndarray:
    d = 2.6
    x = canvas(d)
    for _ in range(18):
        at = rng.uniform(0.0, 0.5)
        w = whoosh(rng.uniform(0.7, 1.0), 5000, 1300, 0.55)
        put(x, w, at, rng.uniform(0.15, 0.3), rng.uniform(-0.8, 0.8))
    for _ in range(18):
        at = rng.uniform(0.9, 1.9)
        h = arrow_hit_flesh() if rng.random() < 0.55 else arrow_hit_wood()
        put(x, h, at, rng.uniform(0.15, 0.35), rng.uniform(-0.8, 0.8))
    return reverb(x, 0.6, 0.8, 0.12)


# ---------- troops ----------
def _step(heavy: float = 1.0):
    out = np.zeros(int(0.25 * SR))
    th = thud(rng.uniform(70, 95), 0.045, 0.2)
    out[: len(th)] += th * 0.9
    grav = burst(0.1, 900, 5500, 0.03) * 0.7
    out[: len(grav)] += grav
    jing = metal_ring(rng.uniform(2800, 4200), 0.2, 0.05, (1, 1.7, 2.9)) * 0.05
    out[int(0.02 * SR) : int(0.02 * SR) + len(jing)] += jing
    return out * heavy


def footsteps_loop(beat: float, bars: int, soldiers: int) -> np.ndarray:
    d = beat * bars
    x = canvas(d)
    for b in range(bars):
        for s in range(soldiers):
            j = rng.normal(0, 0.012)
            put(x, _step(rng.uniform(0.6, 1.0)), b * beat + j + 0.012, 0.16, rng.uniform(-0.7, 0.7), wrap=True)
    return reverb(x, 0.35, 0.5, 0.08)


def footsteps_march() -> np.ndarray:
    return footsteps_loop(0.55, 8, 9)


def footsteps_run() -> np.ndarray:
    return footsteps_loop(0.30, 14, 9)


def footstep_single() -> np.ndarray:
    return fade(_step(1.0) * 1.0)


def _hoof():
    out = np.zeros(int(0.25 * SR))
    th = thud(rng.uniform(120, 160), 0.04, 0.2)
    out[: len(th)] += th
    hollow = metal_ring(rng.uniform(380, 520), 0.15, 0.03, (1, 2.2)) * 0.3
    out[: len(hollow)] += hollow
    click = burst(0.025, 2000, 6000, 0.006)
    out[: len(click)] += click * 0.7
    return out


def gallop_cycle(x, t0, cyc, horses, density_gain=1.0, wrap=True):
    hits = [(0.0, 1.0), (0.13, 0.65), (0.26, 0.8), (0.41, 0.95)]
    for h in range(horses):
        off = rng.normal(0, 0.03)
        for (tt, g) in hits:
            put(x, _hoof(), t0 + tt * cyc / 0.6 + off + rng.normal(0, 0.004), 0.17 * g * density_gain * rng.uniform(0.8, 1.0), rng.uniform(-0.7, 0.7), wrap=wrap)


def cavalry_gallop() -> np.ndarray:
    cyc = 0.6
    cycles = 7
    x = canvas(cyc * cycles)
    for k in range(cycles):
        gallop_cycle(x, k * cyc, cyc, 6)
        jing = metal_ring(rng.uniform(3200, 4500), 0.3, 0.06, (1, 1.9, 3.1)) * 0.05
        put(x, jing, k * cyc + 0.02, 1.0, rng.uniform(-0.5, 0.5), wrap=True)
    return reverb(x, 0.4, 0.6, 0.1)


def cavalry_charge() -> np.ndarray:
    d = 4.5
    x = canvas(d)
    cyc = 0.52
    t0 = 0.0
    while t0 < d - 0.6:
        prog = t0 / d
        gallop_cycle(x, t0, cyc, 4 + int(10 * prog), 0.5 + prog, wrap=False)
        t0 += cyc
    rum = filt(white(len(x)), "lp", 130, 2) * (np.linspace(0, 1, len(x)) ** 1.5)
    x[:, 0] += rum * 0.3
    x[:, 1] += rum * 0.3
    return reverb(x * np.linspace(0.5, 1, len(x))[:, None], 0.8, 1.2, 0.15)


def horse_snort() -> np.ndarray:
    d = 0.7
    t = T(d)
    env = np.sin(np.pi * np.clip(t / 0.5, 0, 1)) ** 2 * (t < 0.5)
    s = filt(white(len(t)), "bp", [250, 1400], 2) * env * (1 + 0.5 * np.sin(TWO_PI * 22 * t))
    s += 0.4 * np.sin(TWO_PI * 110 * t) * env
    return fade(s)


# ---------- buildings ----------
def building_hit_wood() -> np.ndarray:
    out = np.zeros(int(1.0 * SR))
    boom = thud(rng.uniform(60, 80), 0.14, 0.9) * 1.1
    out[: len(boom)] += boom
    body = filt(white(int(0.25 * SR)), "lp", 600, 2) * expdec(0.25, 0.07)
    out[: len(body)] += body * 0.8
    crack = burst(0.08, 1200, 5000, 0.015)
    out[: len(crack)] += crack * 1.1
    for _ in range(int(rng.integers(5, 10))):  # splinters
        c = burst(0.02, 1500, 6500, 0.004) * rng.uniform(0.1, 0.35)
        at = int(rng.uniform(0.08, 0.55) * SR)
        out[at : at + len(c)] += c
    return reverb(fade(out, 0.05), 0.5, 0.7, 0.12)


def building_hit_stone() -> np.ndarray:
    out = np.zeros(int(1.4 * SR))
    boom = thud(rng.uniform(48, 62), 0.2, 1.2) * 1.2
    out[: len(boom)] += boom
    imp = burst(0.1, 700, 3500, 0.02)
    out[: len(imp)] += imp * 1.0
    ring = metal_ring(rng.uniform(850, 1250), 0.4, 0.06, (1, 1.6, 2.7)) * 0.1
    out[: len(ring)] += ring
    for _ in range(int(rng.integers(10, 20))):  # rubble
        c = burst(0.025, 2000, 7500, 0.006) * rng.uniform(0.08, 0.3)
        at = int(rng.uniform(0.12, 0.9) * SR)
        out[at : at + len(c)] += c
    return reverb(fade(out, 0.06), 0.7, 1.0, 0.15)


def building_collapse() -> np.ndarray:
    d = 4.0
    t = T(d)
    rum = filt(white(len(t)), "lp", 220, 2) * (np.minimum(1, t / 0.4) * np.exp(-(t / 2.2) ** 2))
    x = canvas(d)
    x[:, 0] += rum * 1.2
    x[:, 1] += rum * 1.2
    for _ in range(120):
        at = rng.uniform(0.0, 3.2) ** 1.0
        c = burst(0.04, 1500, 7500, 0.01) * np.exp(-at / 1.5)
        put(x, c, at, rng.uniform(0.05, 0.3), rng.uniform(-0.8, 0.8))
    for at in (0.0, 0.55, 1.3):
        put(x, thud(rng.uniform(45, 60), 0.2, 1.0), at, 0.6, rng.uniform(-0.3, 0.3))
    return reverb(x, 1.0, 1.6, 0.2)


# ---------- horns (alerts) ----------
def brass(f, d, vib=0.005, atk=0.07, rel=0.12, bright=1.0):
    t = T(d + rel)
    fv = f * (1 + vib * np.sin(TWO_PI * 5.2 * t) * np.minimum(1, t / 0.35))
    ph = TWO_PI * np.cumsum(fv) / SR
    dark = sum(np.sin(k * ph) / k for k in range(1, 4))
    full = sum(np.sin(k * ph + 0.2 * k) / k**1.05 for k in range(1, 17))
    mix = np.clip(t / (atk * 2.5), 0, 1) ** 1.5 * bright
    sig = dark * 0.6 + (full - dark) * mix * 0.5
    breath = filt(white(len(t)), "bp", [f * 1.5, f * 5], 2) * 0.05 * np.exp(-t / 0.15)
    sig = sig + breath
    env = np.minimum(1, t / atk) * np.where(t < d, 1.0, np.exp(-(t - d) / (rel / 3)))
    return sig * env


def _sequence(notes):
    d = max(a + b for a, b, _ in notes) + 0.6
    x = np.zeros(int(d * SR))
    for at, dur, f in notes:
        s = brass(f, dur)
        i = int(at * SR)
        x[i : i + len(s)] += s
    return reverb(x, 1.1, 1.6, 0.22)


def horn_alert() -> np.ndarray:  # urgent: repeated short blasts, rising
    return fade(_sequence([(0.0, 0.28, 294), (0.38, 0.28, 294), (0.76, 0.28, 294), (1.14, 0.9, 392)]), 0.1)


def horn_retreat() -> np.ndarray:  # falling, drawn out
    return fade(_sequence([(0.0, 0.7, 440), (0.85, 0.7, 370), (1.7, 1.3, 294)]), 0.15)


def horn_rally() -> np.ndarray:  # open fifths, steady
    return fade(_sequence([(0.0, 0.4, 294), (0.5, 0.4, 440), (1.0, 0.25, 440), (1.35, 0.9, 587)]), 0.12)
