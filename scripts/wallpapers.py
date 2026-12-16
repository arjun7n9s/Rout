"""Renders Rout's marble wallpapers (Katana style): domain-warped "liquid" bands with thin veins.

    python scripts/wallpapers.py            # all themes into src/renderer/src/assets
    python scripts/wallpapers.py lapis      # just one

Needs numpy, scipy and pillow. Each theme is a palette (dark to light), a vein colour and a seed.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ASSETS = Path(__file__).resolve().parent.parent / "src" / "renderer" / "src" / "assets"
POSITIONS = [0.0, 0.28, 0.52, 0.74, 0.9, 1.0]

THEMES = {
    "ronin": dict(seed=21, vein="#f0bd57", stops=["#0f0207", "#320610", "#5a0c17", "#7f1520", "#a5262f", "#c95048"]),
    "lapis": dict(seed=34, vein="#e8be5a", stops=["#040a22", "#0b1c5a", "#14318f", "#2148b8", "#3f6ad8", "#8fb0ff"]),
    "kintsugi": dict(seed=47, vein="#f5b335", stops=["#08080a", "#141417", "#222228", "#33333b", "#4b4b56", "#6e6e7c"], vein_amount=1.0, region=(0.42, 0.62)),
    "sakura": dict(seed=58, vein="#fff1f6", stops=["#14060f", "#3b1030", "#66204f", "#944070", "#c76e98", "#f0b3cc"], glow=0.35),
    "obsidian": dict(seed=63, vein="#a6e3ff", stops=["#030304", "#0b0b12", "#15142a", "#231f42", "#3a3364", "#6b5fa3"], glow=0.55),
    "amethyst": dict(seed=77, vein="#ffd9a0", stops=["#0b0514", "#23103f", "#3d1c6b", "#5e2f9c", "#8a52cf", "#c49bf2"]),
}


def rgb(hex_color):
    value = hex_color.lstrip("#")
    return np.array([int(value[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def smoothstep(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def stretch(a, lo=0.5, hi=99.5):
    p1, p2 = np.percentile(a, [lo, hi])
    return np.clip((a - p1) / (p2 - p1 + 1e-6), 0, 1)


def value_noise(shape, cells, rng):
    gy, gx = cells
    grid = rng.random((gy + 4, gx + 4)).astype(np.float32)
    zy, zx = shape[0] / gy, shape[1] / gx
    up = ndimage.zoom(grid, (zy, zx), order=3, mode="reflect")
    oy, ox = int(round(2 * zy)), int(round(2 * zx))
    return up[oy:oy + shape[0], ox:ox + shape[1]]


def fbm(shape, base, octaves, rng, gain=0.5):
    total = np.zeros(shape, np.float32)
    amp, norm, cells = 1.0, 0.0, np.array(base, float)
    for _ in range(octaves):
        total += amp * value_noise(shape, (max(1, int(cells[0])), max(1, int(cells[1]))), rng)
        norm += amp
        amp *= gain
        cells *= 2.0
    return total / norm


def sample(texture, yy, xx):
    return ndimage.map_coordinates(texture, [yy, xx], order=1, mode="mirror")


def marble(width, height, seed, stops, vein, vein_amount=0.9, glow=0.42, region=(0.5, 0.68), bands=5, vein_bands=6, vein_width=0.042):
    rng = np.random.default_rng(seed)
    shape = (height, width)
    aspect = width / height
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)

    def noise(base, octaves, gain=0.5):
        return fbm(shape, (base, max(1, int(base * aspect))), octaves, rng, gain)

    # three rounds of domain warping make the swirls
    q1, q2 = noise(2, 4), noise(2, 4)
    wy, wx = yy + (q1 - 0.5) * height * 0.8, xx + (q2 - 0.5) * height * 0.8
    a1, a2 = noise(3, 4), noise(3, 4)
    r1, r2 = sample(a1, wy, wx), sample(a2, wy, wx)
    wy2, wx2 = yy + (r1 - 0.5) * height * 1.1, xx + (r2 - 0.5) * height * 1.1
    b1, b2 = noise(3, 5, 0.45), noise(3, 5, 0.45)
    s1, s2 = sample(b1, wy2, wx2), sample(b2, wy2, wx2)
    wy3, wx3 = yy + (s1 - 0.5) * height * 0.6, xx + (s2 - 0.5) * height * 0.6
    v = stretch(ndimage.gaussian_filter(sample(noise(2, 5, 0.48), wy3, wx3), 0.8))

    # soft layers, mapped through the palette
    t = v * bands
    frac = t - np.floor(t)
    tone = 0.72 * v + 0.28 * (np.floor(t) + smoothstep(0.15, 0.85, frac)) / bands
    colors = np.array([rgb(c) for c in stops])
    image = np.stack([np.interp(tone, POSITIONS, colors[:, c]) for c in range(3)], axis=-1).astype(np.float32)

    # a little relief so the layers read as depth
    gy, gx = np.gradient(ndimage.gaussian_filter(tone, 2.2))
    image *= np.clip(1.0 + (gx * -0.7 + gy * -1.0) * 21, 0.9, 1.1)[..., None]

    # veins follow the marble's own contours, in a few regions only
    level = (v * vein_bands + 0.35 * s1) % 1.0
    veins = np.clip(np.exp(-((level - 0.5) / vein_width) ** 2) * smoothstep(*region, noise(2, 3)) * vein_amount, 0, 1)
    color = rgb(vein)
    image = image * (1 - veins[..., None] * 0.92) + color * veins[..., None] * 0.92
    image += color * (ndimage.gaussian_filter(veins, 2.5) * glow)[..., None] * 0.5

    # vignette and grain
    radius = np.sqrt((xx / width - 0.5) ** 2 + (yy / height - 0.5) ** 2)
    image *= (1.0 - 0.2 * smoothstep(0.3, 0.78, radius))[..., None]
    image += rng.normal(0, 0.01, image.shape).astype(np.float32)
    return Image.fromarray((np.clip(image, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB")


def main():
    names = sys.argv[1:] or list(THEMES)
    for name in names:
        spec = dict(THEMES[name])
        picture = marble(1920, 1200, spec.pop("seed"), spec.pop("stops"), spec.pop("vein"), **spec)
        target = ASSETS / f"wallpaper-{name}.jpg"
        picture.save(target, "JPEG", quality=86, optimize=True, progressive=True)
        print(f"{name}: {target.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
