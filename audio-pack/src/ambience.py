"""Ambient loops. Each function returns a seamless stereo loop (n, 2)."""
from __future__ import annotations

import numpy as np

from dsp import (SR, TWO_PI, T, canvas, expdec, filt, loopify, pink, put, reverb, rng, smooth, white)

XF = 2.0  # crossfade seconds used for noise-bed loops


# ---------- shared voices ----------
def chirp(f0, f1, d, harm=(1.0, 0.3, 0.08), shape=1.0, trem=0.0):
    t = T(d)
    f = f0 + (f1 - f0) * (t / d) ** shape
    ph = TWO_PI * np.cumsum(f) / SR
    sig = sum(h * np.sin((k + 1) * ph) for k, h in enumerate(harm))
    env = np.sin(np.pi * t / d) ** 0.7
    if trem:
        env = env * (1 - 0.4 + 0.4 * np.sin(TWO_PI * trem * t))
    return sig * env


def bird_call(kind: str):
    if kind == "whistle":  # two falling notes
        a = chirp(3300, 2500, 0.16, shape=0.8)
        b = chirp(2900, 2100, 0.2, shape=0.8)
        out = np.zeros(int(0.55 * SR))
        out[: len(a)] += a
        out[int(0.24 * SR) : int(0.24 * SR) + len(b)] += b
        return out
    if kind == "trill":  # fast repeated chirps
        n = int(rng.integers(6, 11))
        out = np.zeros(int((n * 0.055 + 0.1) * SR))
        for i in range(n):
            c = chirp(4200 + 60 * i, 5200 + 60 * i, 0.04, harm=(1.0, 0.15))
            out[int(i * 0.055 * SR) : int(i * 0.055 * SR) + len(c)] += c
        return out
    if kind == "warble":  # random melodic phrase
        notes = rng.integers(3, 7)
        out = np.zeros(int((notes * 0.13 + 0.1) * SR))
        for i in range(notes):
            f0 = rng.uniform(2200, 4200)
            c = chirp(f0, f0 * rng.uniform(0.8, 1.3), rng.uniform(0.06, 0.12))
            out[int(i * 0.13 * SR) : int(i * 0.13 * SR) + len(c)] += c
        return out
    # "hoot": soft low two-tone call (dove-like)
    a = chirp(560, 520, 0.28, harm=(1.0, 0.2), trem=6)
    b = chirp(520, 470, 0.4, harm=(1.0, 0.2), trem=6)
    out = np.zeros(int(0.9 * SR))
    out[: len(a)] += a
    out[int(0.38 * SR) : int(0.38 * SR) + len(b)] += b
    return out


def wind_bed(n, lo=300, hi=900, gust_rate=0.12, depth=0.85):
    out = np.zeros((n, 2))
    for c in range(2):
        base = filt(pink(n), "lp", hi, 2)
        gust = smooth(n, gust_rate, 1 - depth, 1.0) ** 1.5
        whoosh = filt(white(n), "bp", [lo, hi * 1.6], 2) * smooth(n, gust_rate * 2, 0.0, 1.0) ** 2
        out[:, c] = base * gust * 0.7 + whoosh * 0.5
    return out


def thud(f=110, tau=0.05, d=0.3):
    t = T(d)
    return np.sin(TWO_PI * f * (1 + 0.5 * np.exp(-t / 0.03)) * t) * np.exp(-t / tau)


def metal_ring(base, d, tau0=0.25, partials=(1, 2.32, 4.25, 6.63, 9.38)):
    t = T(d)
    out = np.zeros_like(t)
    for i, p in enumerate(partials):
        out += (1 / (i + 1) ** 0.6) * np.sin(TWO_PI * base * p * t + rng.uniform(0, 6)) * np.exp(-t / (tau0 / (i + 1) ** 0.5))
    return out


# ---------- the five beds ----------
def forest() -> np.ndarray:
    D = 24.0
    n = int((D + XF) * SR)
    x = wind_bed(n, 250, 700, 0.10) * 1.0
    for c in range(2):
        leaves = filt(white(n), "hp", 3500, 2) * smooth(n, 0.35, 0.0, 1.0) ** 3 * 0.10
        x[:, c] += leaves
    for _ in range(15):
        kind = rng.choice(["whistle", "trill", "warble", "hoot"], p=[0.3, 0.2, 0.35, 0.15])
        s = bird_call(kind) * rng.uniform(0.04, 0.12)
        s = filt(s, "lp", 9000, 1)
        put(x, s, rng.uniform(0.2, D + XF - 1.2), 1.0, rng.uniform(-0.9, 0.9))
    x = reverb(x, tau=1.0, length=1.2, wet=0.18)
    return loopify(x, D, XF)


def river() -> np.ndarray:
    D = 22.0
    n = int((D + XF) * SR)
    x = np.zeros((n, 2))
    for c in range(2):
        low = filt(pink(n), "bp", [120, 700], 2) * smooth(n, 0.3, 0.55, 1.0)
        mid = filt(white(n), "bp", [700, 2400], 2) * smooth(n, 1.2, 0.15, 0.8) * 0.45
        hi = filt(white(n), "hp", 3500, 2) * smooth(n, 2.0, 0.1, 0.7) * 0.14
        x[:, c] = low + mid + hi
    for _ in range(80):  # bubbles / droplets
        f0 = rng.uniform(500, 2400)
        d = rng.uniform(0.03, 0.08)
        t = T(d)
        s = np.sin(TWO_PI * np.cumsum(f0 * (1 + 2.5 * t / d)) / SR) * np.exp(-t / (d / 3))
        put(x, s, rng.uniform(0, D + XF - 0.2), rng.uniform(0.02, 0.07), rng.uniform(-0.9, 0.9))
    x = reverb(x, tau=0.5, length=0.8, wet=0.1)
    return loopify(x, D, XF)


def village() -> np.ndarray:
    D = 28.0
    n = int((D + XF) * SR)
    x = wind_bed(n, 200, 500, 0.08, 0.5) * 0.5
    # distant crowd murmur: formant-filtered noise, syllabic amplitude modulation
    for v in range(6):
        pan = rng.uniform(-0.8, 0.8)
        f1, f2 = rng.uniform(450, 750), rng.uniform(1100, 1700)
        src = filt(white(n), "bp", [f1 * 0.8, f1 * 1.2], 2) + 0.6 * filt(white(n), "bp", [f2 * 0.85, f2 * 1.15], 2)
        am = smooth(n, rng.uniform(2.5, 4.5), 0.0, 1.0) ** 2 * smooth(n, 0.25, 0.1, 1.0)
        put(x, filt(src, "lp", 2600, 2) * am, 0, 0.11, pan)
    # distant work: chopping, hammering, clay pots, cart creak
    for _ in range(18):
        pan = rng.uniform(-0.9, 0.9)
        kind = rng.choice(["chop", "tink", "pot", "creak"], p=[0.35, 0.3, 0.2, 0.15])
        at = rng.uniform(0.3, D + XF - 1.5)
        if kind == "chop":
            for k in range(int(rng.integers(2, 5))):
                s = thud(rng.uniform(150, 210), 0.03, 0.25)
                sn = filt(white(9000), "bp", [800, 2500]) * np.exp(-np.arange(9000) / SR / 0.01)
                s[:9000] += 0.4 * sn
                put(x, filt(s, "lp", 3000, 1), at + k * rng.uniform(0.55, 0.8), 0.22, pan)
        elif kind == "tink":
            for k in range(int(rng.integers(3, 7))):
                s = metal_ring(rng.uniform(1500, 2400), 0.3, 0.07, (1, 2.4, 5.4))
                put(x, s, at + k * rng.uniform(0.35, 0.5), 0.025, pan)
        elif kind == "pot":
            s = metal_ring(rng.uniform(700, 1100), 0.4, 0.06, (1, 2.9, 5.1))
            put(x, s, at, 0.02, pan)
        else:
            d = 1.2
            t = T(d)
            f = 180 + 60 * np.sin(TWO_PI * 0.9 * t + rng.uniform(0, 6)) + 40 * smooth(len(t), 3.0)
            saw = sum(np.sin(TWO_PI * k * np.cumsum(f) / SR) / k for k in (1, 2, 3, 4, 5))
            s = filt(saw * (0.7 + 0.3 * white(len(t)) * 0.2), "bp", [300, 1400], 2) * np.sin(np.pi * t / d) ** 2
            put(x, s, at, 0.05, pan)
    x = reverb(x, tau=1.4, length=1.8, wet=0.28, damp=3500)
    return loopify(x, D, XF)


def forge() -> np.ndarray:
    D = 19.2  # 8 hammer cycles of 2.4 s: hammer pattern wraps without a seam
    cyc = 2.4
    x = canvas(D)
    n = len(x)
    # fire: rumble + crackle
    for c in range(2):
        rumble = filt(pink(n), "lp", 160, 2) * smooth(n, 0.6, 0.4, 1.0)
        flame = filt(white(n), "bp", [300, 1200], 2) * smooth(n, 5.0, 0.0, 0.6) * 0.15
        x[:, c] = rumble * 0.8 + flame
    for _ in range(int(D * 28)):
        d = rng.uniform(0.004, 0.02)
        s = filt(white(int(d * 4 * SR) + 8), "hp", rng.uniform(1500, 4500), 1)
        s = s * np.exp(-np.arange(len(s)) / SR / (d / 2))
        put(x, s, rng.uniform(0, D - 0.1), rng.uniform(0.03, 0.2) * rng.random() ** 2 * 3, rng.uniform(-0.6, 0.6), wrap=True)
    # bellows: slow noise swells
    for k in range(4):
        d = 1.5
        t = T(d)
        s = filt(white(len(t)), "bp", [300, 1100], 2) * np.sin(np.pi * t / d) ** 2
        put(x, s, k * 4.8 + 0.5, 0.22, -0.3, wrap=True)
    # hammer on anvil: heavy / light pattern (time within cycle, gain, pitch ratio)
    pattern = [(0.0, 1.0, 1.0), (0.42, 0.55, 1.18), (0.84, 0.95, 1.0), (1.26, 0.5, 1.18), (1.68, 0.5, 1.18)]
    for k in range(int(D / cyc)):
        for (tt, g, pr) in pattern:
            jitter = rng.normal(0, 0.006)
            base = 1250 * pr * rng.uniform(0.99, 1.01)
            ring = metal_ring(base, 1.1, 0.35)
            tap = filt(white(int(0.03 * SR)), "hp", 1800, 1) * expdec(0.03, 0.006)
            body = thud(240, 0.02, 0.12)
            sig = ring * 0.6
            sig[: len(tap)] += tap * 1.2
            sig[: len(body)] += body * 0.8
            put(x, sig, k * cyc + tt + jitter, 0.2 * g, rng.uniform(-0.1, 0.1) + 0.15, wrap=True)
    # quench hiss twice per loop
    for at in (7.0, 16.5):
        d = 1.4
        s = filt(white(int(d * SR)), "hp", 2500, 2) * expdec(d, 0.45, 0.05)
        put(x, s, at, 0.3, 0.2, wrap=True)
    return reverb(x, tau=0.5, length=0.8, wet=0.15, damp=5000)


def field() -> np.ndarray:
    D = 26.0
    n = int((D + XF) * SR)
    x = wind_bed(n, 180, 900, 0.07, 0.9) * 1.2
    for c in range(2):  # grass hiss
        x[:, c] += filt(white(n), "hp", 4500, 2) * smooth(n, 0.25, 0.0, 1.0) ** 2 * 0.07
    # crickets: pulsed carriers in short groups
    for _ in range(3):
        f = rng.uniform(4300, 5200)
        pan = rng.uniform(-0.9, 0.9)
        t0 = rng.uniform(0, 3)
        while t0 < D + XF - 2:
            d = rng.uniform(0.25, 0.5)
            t = T(d)
            pulse = (np.sin(TWO_PI * rng.uniform(26, 34) * t) > 0).astype(float)
            s = np.sin(TWO_PI * f * t) * pulse * np.sin(np.pi * t / d)
            put(x, s, t0, 0.008, pan)
            t0 += d + rng.uniform(0.3, 1.8)
    for _ in range(4):  # a few distant, sparse birds
        s = filt(bird_call(rng.choice(["whistle", "warble", "hoot"])) * 0.05, "lp", 7000, 1)
        put(x, s, rng.uniform(1, D + XF - 1.5), 1.0, rng.uniform(-1, 1))
    x = reverb(x, tau=1.8, length=2.2, wet=0.22)
    return loopify(x, D, XF)
