"""Cut the baked-in frame and stat chips out of each rarity background.

The source card paints the portrait over the base image, which hides the white
stat labels.  We rebuild the chips as transparent overlays so the app can draw:
base -> portrait -> stat chips -> values.  This keeps the original artwork while
fixing the layer order.

The mask uses the fact that the chip art is white/black while the city backdrop
is a saturated purple/gold/red.  Enclosed holes (the coloured value tanks) are
filled, and tiny background specks are discarded.
"""

from __future__ import annotations

import os
from collections import deque

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'assets')
STATS_REGION = (50, 350, 365, 705)  # left, top, right, bottom
HEADER_REGION = (0, 0, 886, 345)


def flood_components(mask: np.ndarray):
    """Yield (touches_border, pixels) for 4-connected True components."""
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    for y in range(h):
        for x in range(w):
            if not mask[y, x] or seen[y, x]:
                continue
            queue = deque([(y, x)])
            seen[y, x] = True
            pixels = []
            touches = False
            while queue:
                cy, cx = queue.popleft()
                pixels.append((cy, cx))
                if cy == 0 or cx == 0 or cy == h - 1 or cx == w - 1:
                    touches = True
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        queue.append((ny, nx))
            yield touches, pixels


def build_overlay(base_path: str, output_path: str, region=STATS_REGION, allow_border=False, min_area=800):
    image = Image.open(base_path).convert('RGB')
    left, top, right, bottom = region
    crop = np.asarray(image.crop(region)).astype(np.float32) / 255.0
    maximum = crop.max(axis=2)
    minimum = crop.min(axis=2)
    saturation = np.where(maximum > 0, (maximum - minimum) / np.maximum(maximum, 1e-6), 0)

    # Ink = white fill, black outline, or very dark shadow.
    ink = (saturation < 0.20) | (maximum < 0.22)

    # Fill holes that are enclosed by chip outlines (these are the coloured
    # value tanks and any small enclosed shadows).
    holes = ~ink
    for touches_border, pixels in flood_components(holes):
        if not touches_border:
            ys = [p[0] for p in pixels]
            xs = [p[1] for p in pixels]
            ink[ys, xs] = True

    # Drop background specks by keeping only ink components that do not touch
    # the crop border and are large enough to be a chip.
    keep = np.zeros_like(ink, dtype=bool)
    for touches_border, pixels in flood_components(ink):
        if (allow_border or not touches_border) and len(pixels) > min_area:
            ys = [p[0] for p in pixels]
            xs = [p[1] for p in pixels]
            keep[ys, xs] = True

    alpha = Image.fromarray((keep * 255).astype(np.uint8), 'L')
    alpha = alpha.filter(ImageFilter.GaussianBlur(0.55))

    rgba = Image.new('RGBA', image.size, (0, 0, 0, 0))
    rgba.paste(image.crop(region), (left, top), alpha)
    rgba.save(output_path, optimize=True)
    print('wrote', output_path, 'alpha pixels', int((keep).sum()))


def main():
    for name, filename in [
        ('sr', 'bg.png'),
        ('ssr', 'bg_2.png'),
        ('ur', 'bg_3.png'),
    ]:
        base = os.path.join(ASSETS, filename)
        build_overlay(base, os.path.join(ASSETS, f'stats_overlay_{name}.png'))
        build_overlay(
            base,
            os.path.join(ASSETS, f'header_overlay_{name}.png'),
            region=HEADER_REGION,
            allow_border=True,
            min_area=800,
        )


if __name__ == '__main__':
    main()
