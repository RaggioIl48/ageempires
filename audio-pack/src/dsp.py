"""Small DSP toolbox for the Classroom Empires audio pack (numpy + scipy only).

Everything here is original synthesis: no samples, no third-party recordings.
"""
from __future__ import annotations

import zlib

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 44100
TWO_PI = 2 * np.pi

rng = np.random.default_rng(0)


def seed(name: str) -> None:
    """Deterministic per-asset seed so every build is reproducible."""
    global rng
    rng = np.random.default_rng(zlib.crc32(name.encode()))


def T(d: float) -> np.ndarray:
    return np.arange(int(d * SR)) / SR


def white(n: int) -> np.ndarray:
    return rng.standard_normal(n)


def filt(x, kind: str, f, order: int = 2):
    btype = {"lp": "low", "hp": "high", "bp": "band"}[kind]
    sos = butter(order, f, btype=btype, fs=SR, output="sos")
    return sosfilt(sos, x)


def pink(n: int) -> np.ndarray:
    spec = np.fft.rfft(white(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    f[0] = f[1]
    spec /= np.sqrt(f / f[1])
    x = np.fft.irfft(spec, n)
    return x / np.std(x)


def smooth(n: int, rate: float, lo: float = 0.0, hi: float = 1.0) -> np.ndarray:
    """Slow random curve in [lo, hi] (linear interpolation of random points)."""
    k = max(3, int(n / SR * rate) + 2)
    pts = rng.random(k)
    x = np.interp(np.linspace(0, k - 1, n), np.arange(k), pts)
    return lo + (hi - lo) * x


def expdec(d: float, tau: float, attack: float = 0.002) -> np.ndarray:
    t = T(d)
    e = np.exp(-t / tau)
    if attack > 0:
        e = e * np.minimum(1.0, t / attack)
    return e


def fade(x: np.ndarray, fin: float = 0.001, fout: float = 0.01) -> np.ndarray:
    x = x.copy()
    a, b = int(fin * SR), int(fout * SR)
    if a > 0:
        x[:a] *= np.linspace(0, 1, a).reshape((-1,) + (1,) * (x.ndim - 1))
    if b > 0:
        x[-b:] *= np.linspace(1, 0, b).reshape((-1,) + (1,) * (x.ndim - 1))
    return x


def canvas(d: float) -> np.ndarray:
    return np.zeros((int(round(d * SR)), 2))


def put(buf, sig, at: float, gain: float = 1.0, pan: float = 0.0, wrap: bool = False) -> None:
    """Mix a mono signal into a stereo buffer at time `at` (seconds); pan in [-1, 1]."""
    i = int(round(at * SR))
    n = len(sig)
    gl = np.cos((pan + 1) * np.pi / 4) * gain
    gr = np.sin((pan + 1) * np.pi / 4) * gain
    if wrap:
        idx = (np.arange(n) + i) % len(buf)
        buf[idx, 0] += sig * gl
        buf[idx, 1] += sig * gr
        return
    if i < 0:
        sig = sig[-i:]
        i = 0
    j = min(len(sig), len(buf) - i)
    if j <= 0:
        return
    buf[i : i + j, 0] += sig[:j] * gl
    buf[i : i + j, 1] += sig[:j] * gr


def reverb(x: np.ndarray, tau: float = 1.2, length: float = 2.0, wet: float = 0.2,
           damp: float = 5000, predelay: float = 0.012, extend: bool = False) -> np.ndarray:
    """Synthetic-IR convolution reverb. Works on mono (n,) or stereo (n,2)."""
    mono = x.ndim == 1
    xs = x[:, None] if mono else x
    nir = int(length * SR)
    tail = nir if extend else 0
    out = np.zeros((len(xs) + tail, xs.shape[1]))
    out[: len(xs)] += xs
    for c in range(xs.shape[1]):
        h = white(nir) * np.exp(-T(length) / tau)[:nir]
        h = filt(h, "lp", damp, 1)
        h[: int(predelay * SR)] = 0
        h /= np.sqrt(np.sum(h**2)) + 1e-9
        padded = np.concatenate([xs[:, c], np.zeros(tail)])
        out[:, c] += wet * fftconvolve(padded, h)[: len(out)]
    return out[:, 0] if mono else out


def loopify(x: np.ndarray, dur: float, xfade: float) -> np.ndarray:
    """Seamless loop from a buffer of length dur + xfade (equal-power crossfade of the tail onto the head)."""
    n, m = int(dur * SR), int(xfade * SR)
    head = x[:n].copy()
    tail = x[n : n + m]
    w = np.linspace(0, 1, m)
    fi, fo = np.sin(w * np.pi / 2), np.cos(w * np.pi / 2)
    if x.ndim == 2:
        fi, fo = fi[:, None], fo[:, None]
    head[:m] = head[:m] * fi + tail * fo
    return head


def to_db(v: float) -> float:
    return 20 * np.log10(max(v, 1e-9))


def finish(x: np.ndarray, kind: str) -> np.ndarray:
    """Level an asset by category and keep it inside digital full scale.

    amb   : RMS -26 dBFS (beds sit under the game)
    sfx   : peak -2 dBFS
    music : RMS -19 dBFS with peak <= -1.5 dBFS
    """
    x = x - np.mean(x, axis=0)
    x = filt(x.T, "hp", 20, 1).T if x.ndim == 2 else filt(x, "hp", 20, 1)
    peak = np.max(np.abs(x)) + 1e-9
    rms = np.sqrt(np.mean(x**2)) + 1e-9
    if kind == "sfx":
        g = 10 ** (-2 / 20) / peak
    elif kind == "amb":
        g = min(10 ** (-26 / 20) / rms, 10 ** (-3 / 20) / peak)
    else:
        g = min(10 ** (-19 / 20) / rms, 10 ** (-1.5 / 20) / peak)
    return x * g


def write_wav(path, x: np.ndarray) -> None:
    import wave

    ch = 1 if x.ndim == 1 else x.shape[1]
    data = (np.clip(x, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(ch)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
