"""Two original music proposals, synthesised with acoustic-style instrument models.

Instruments (all modelled, none sampled): lyre/kithara-style plucked string, aulos-like wooden flute,
bowed-string-like drone, frame drum, bronze horn. Melodies are original compositions; modes are
Dorian (peace) and Phrygian (conflict). Not a reconstruction of ancient Roman music.
"""
from __future__ import annotations

import numpy as np

from combat import brass
from dsp import SR, TWO_PI, T, canvas, expdec, filt, put, reverb, rng, white


def hz(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


def lyre(m, d, vel=0.8):
    f = hz(m)
    t = T(d + 0.1)
    s = np.zeros_like(t)
    for k in range(1, 13):
        if f * k > 11000:
            break
        tau = (2.2 / k**0.85) * (0.7 + 0.6 * (1 - min(1, f / 600)))
        s += (1 / k**1.15) * np.sin(TWO_PI * f * k * (1 + 0.0002 * k * k) * t + rng.uniform(0, 1)) * np.exp(-t / tau)
    click = filt(white(int(0.012 * SR)), "hp", 1800, 1) * expdec(0.012, 0.003)
    s[: len(click)] += click * 0.25
    e = np.where(t < d, 1.0, np.exp(-(t - d) / 0.08))
    return s * e * vel


def flute(m, d, vel=0.8):
    f = hz(m)
    t = T(d + 0.1)
    atk, rel = 0.08, 0.1
    env = np.minimum(1, t / atk) * np.where(t < d, 1.0, np.exp(-(t - d) / (rel / 3)))
    vib = 1 + 0.0045 * np.sin(TWO_PI * 5.1 * t) * np.clip((t - 0.15) / 0.4, 0, 1)
    ph = TWO_PI * np.cumsum(f * vib) / SR
    s = np.sin(ph) + 0.2 * np.sin(2 * ph) + 0.07 * np.sin(3 * ph)
    breath = filt(white(len(t)), "bp", [min(f * 1.5, 9000), min(f * 4, 12000)], 2) * 0.16
    swell = 0.85 + 0.15 * np.sin(TWO_PI * 0.7 * t)
    return (s * 0.6 + breath * (0.4 + np.exp(-t / 0.06))) * env * swell * vel


def drone(m, d):
    f = hz(m)
    t = T(d)
    s = np.zeros_like(t)
    for dt in (-0.003, 0.0, 0.004):
        for k in range(1, 9):
            s += np.sin(TWO_PI * k * f * (1 + dt) * t + rng.uniform(0, 6)) / k**1.5
    s = filt(s, "lp", 650, 2)
    env = np.minimum(1, t / 3.0) * np.minimum(1, (d - t) / 3.0)
    return s * env * (0.85 + 0.15 * np.sin(TWO_PI * 0.12 * t))


def tom(f=80, vel=0.9):
    t = T(0.6)
    ph = TWO_PI * np.cumsum(f * (1 + 0.7 * np.exp(-t / 0.035))) / SR
    s = np.sin(ph) * np.exp(-t / 0.2)
    s += filt(white(len(t)), "lp", 450, 2) * np.exp(-t / 0.02) * 0.6
    return s * vel


def slap(vel=0.7):
    t = T(0.25)
    s = filt(white(len(t)), "bp", [1400, 4200], 2) * np.exp(-t / 0.035)
    s += np.sin(TWO_PI * 200 * t) * np.exp(-t / 0.06) * 0.35
    return s * vel


def shaker(vel=0.3):
    t = T(0.12)
    return filt(white(len(t)), "hp", 6500, 2) * np.exp(-t / 0.03) * vel


class Score:
    def __init__(self, bpm, beats):
        self.bpm, self.beat = bpm, 60.0 / bpm
        self.dur = beats * self.beat + 4.0  # reverb tail
        self.dry = canvas(self.dur)
        self.wet_send = canvas(self.dur)

    def at(self, b):
        return b * self.beat

    def add(self, sig, beat, gain, pan=0.0, send=0.3, humanize=0.008):
        when = max(0.0, self.at(beat) + rng.normal(0, humanize))
        put(self.dry, sig, when, gain, pan)
        put(self.wet_send, sig, when, gain * send, pan)

    def note(self, inst, midi, beat, beats, gain, pan=0.0, send=0.3):
        self.add(inst(midi, beats * self.beat), beat, gain, pan, send)

    def mix(self, tau=1.6, wet=0.5):
        r = reverb(self.wet_send, tau=tau, length=2.8, wet=1.0, damp=4200)
        return self.dry + r * wet


# ====================== A. PEACE — "Pax in Agris" (D Dorian, 76 bpm) ======================
def peace() -> np.ndarray:
    bpm, bars = 76, 24
    sc = Score(bpm, bars * 4)
    chords = {
        "Dm": [50, 57, 62, 65, 69], "C": [48, 55, 60, 64, 67], "G": [43, 55, 59, 62, 67],
        "F": [53, 57, 60, 65, 69], "Am": [45, 57, 60, 64, 69],
    }
    phr_A = ["Dm", "C", "G", "Dm"]
    phr_B = ["F", "C", "G", "Am"]
    structure = [phr_A, phr_A, phr_A, phr_B, phr_A, phr_B]  # 6 phrases x 4 bars
    structure[5] = ["F", "C", "G", "Dm"]
    arp = [0, 2, 3, 4, 3, 2, 3, 1]
    # drone under everything
    total = bars * 4 * sc.beat
    sc.add(drone(38, total), 0, 0.5, -0.1, send=0.2, humanize=0)
    sc.add(drone(45, total), 0, 0.25, 0.1, send=0.2, humanize=0)
    for p, phrase in enumerate(structure):
        for bi, ch in enumerate(phrase):
            b0 = (p * 4 + bi) * 4
            notes = chords[ch]
            sc.note(lyre, notes[0] - 12 if notes[0] > 44 else notes[0], b0, 3.5, 0.5, -0.25)  # bass root
            for e in range(8):
                midi = notes[arp[e]] + (12 if e >= 4 and p % 2 else 0)
                sc.note(lyre, midi, b0 + e * 0.5, 1.6, 0.32 * (1.0 if e % 2 == 0 else 0.75), 0.25 + 0.1 * np.sin(e), 0.35)
    # flute melody phrases: (midi, start beat in phrase, beats)
    A1 = [(74, 0, 1.5), (72, 1.5, .5), (69, 2, 2), (67, 4, 1), (69, 5, 1), (72, 6, 2), (71, 8, 1.5), (69, 9.5, .5), (67, 10, 2), (69, 12, 1), (65, 13, 1), (62, 14, 2)]
    A2 = [(74, 0, 1), (76, 1, 1), (77, 2, 1), (76, 3, 1), (72, 4, 2), (76, 6, 2), (74, 8, 1.5), (71, 9.5, .5), (67, 10, 2), (69, 12, 3.5)]
    B1 = [(69, 0, 1), (72, 1, 1), (77, 2, 2), (76, 4, 1.5), (74, 5.5, .5), (72, 6, 2), (71, 8, 1), (74, 9, 1), (79, 10, 1.5), (77, 11.5, .5), (76, 12, 2), (69, 14, 2)]
    B2 = [(69, 0, 1), (72, 1, 1), (77, 2, 2), (76, 4, 1.5), (74, 5.5, .5), (72, 6, 2), (71, 8, 1), (74, 9, 1), (79, 10, 1.5), (77, 11.5, .5), (74, 12, 3.5)]
    melody = {1: A1, 2: A2, 3: B1, 4: A1, 5: B2}
    for p, mel in melody.items():
        for (m, s, d) in mel:
            if p == 4:  # variation: down an octave for the second statement, with soft doubling
                sc.note(flute, m - 12 + 12 * (m < 66), p * 16 + s, d, 0.18, -0.2, 0.55)
            sc.note(flute, m, p * 16 + s, d, 0.28 if p != 4 else 0.2, 0.15, 0.55)
    # soft frame drum from phrase 2, light shaker from phrase 3
    for p in range(2, 6):
        for bar in range(4):
            b0 = (p * 4 + bar) * 4
            sc.add(tom(95, 0.38), b0, 0.5, -0.1, 0.4)
            sc.add(tom(110, 0.22), b0 + 2.5, 0.4, -0.05, 0.4)
            if p >= 3:
                for e in (1, 3):
                    sc.add(shaker(0.5), b0 + e + 0.5, 0.3, 0.3, 0.2)
    return sc.mix(1.7, 0.5)


# ====================== B. CONFLICT — "Sub Signis" (E Phrygian, 108 bpm) ======================
def conflict() -> np.ndarray:
    bpm, bars = 108, 32
    sc = Score(bpm, bars * 4)
    prog = ["Em", "F", "Em", "D"]
    roots = {"Em": 40, "F": 41, "D": 38}
    fifths = {"Em": 47, "F": 48, "D": 45}
    osti = [0, 0, 1, 0, 0, 0, 2, 1]  # 0 root, 1 fifth, 2 octave
    total = bars * 4 * sc.beat
    sc.add(drone(28, total), 0, 0.6, 0, send=0.2, humanize=0)
    sc.add(drone(35, total), 0, 0.3, 0.1, send=0.2, humanize=0)
    for p in range(8):
        for bi, ch in enumerate(prog):
            b0 = (p * 4 + bi) * 4
            r, f5 = roots[ch], fifths[ch]
            for e in range(8):
                kind = osti[e]
                midi = r if kind == 0 else (f5 if kind == 1 else r + 12)
                acc = 1.0 if e in (0, 3, 6) else 0.65
                sc.note(lyre, midi, b0 + e * 0.5, 0.7, 0.42 * acc, -0.2, 0.2)
    # percussion: builds in layers
    for p in range(8):
        for bar in range(4):
            b0 = (p * 4 + bar) * 4
            if p >= 1:
                for b in (0, 2.5) if p < 3 else (0, 1.5, 2, 3.5):
                    sc.add(tom(72, 0.8 if b == 0 else 0.6), b0 + b, 0.7, -0.15, 0.3)
            if p >= 2:
                for b in (1, 3):
                    sc.add(slap(0.5), b0 + b, 0.45, 0.2, 0.25)
            if p >= 4:
                for e in range(8):
                    sc.add(shaker(0.5), b0 + e * 0.5 + 0.25, 0.25 if e % 2 else 0.15, 0.3, 0.1)
            if bar == 3 and p >= 2:  # drum roll leading into the next phrase
                for k in range(8):
                    sc.add(tom(100 + 3 * k, 0.35 + 0.05 * k), b0 + 2.0 + k * 0.25, 0.55, 0.0, 0.3)
    # bronze horn calls (signal motif), from phrase 2
    motif = [(64, 0, 1), (67, 1, .5), (65, 1.5, .5), (64, 2, 1), (59, 3, 1)]
    for p in (2, 4, 5, 6, 7):
        for (m, s, d) in motif:
            sc.add(brass(hz(m), d * sc.beat, 0.004, 0.08, 0.15), p * 16 + s, 0.55, 0.0, 0.45)
    # low, grim flute line (Phrygian: flat 2nd, flat 6th)
    mel = [(76, 0, .5), (77, .5, .5), (76, 1, 1), (72, 2, 1), (71, 3, 1), (72, 4, .5), (71, 4.5, .5), (69, 5, 1), (71, 6, 2),
           (76, 8, 1), (77, 9, 1), (79, 10, 1), (77, 11, 1), (76, 12, 3.5)]
    for p in (3, 4, 5, 6):
        for (m, s, d) in mel:
            sc.note(flute, m - (12 if p == 3 else 0), p * 16 + s, d, 0.26, 0.15, 0.4)
    # ending: held E on horn + drone
    sc.add(brass(hz(52), 4 * sc.beat, 0.003, 0.15, 0.4), 124, 0.6, 0, 0.5)
    sc.add(tom(60, 1.0), 124, 0.9, 0, 0.4)
    return sc.mix(1.2, 0.4)
