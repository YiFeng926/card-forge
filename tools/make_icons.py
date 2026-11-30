from PIL import Image, ImageDraw, ImageFilter
import os

OUT = r'D:\deepseek\apps\card-forge\icons'
os.makedirs(OUT, exist_ok=True)
S = 1024


def gradient(size, top, bottom):
    im = Image.new('RGB', (size, size), top)
    d = ImageDraw.Draw(im)
    for y in range(size):
        t = y / max(1, size - 1)
        color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        d.line((0, y, size, y), fill=color)
    return im


def star_points(cx, cy, outer, inner, count=5, rotation=-1.5708):
    import math
    pts = []
    for i in range(count * 2):
        radius = outer if i % 2 == 0 else inner
        angle = rotation + i * math.pi / count
        pts.append((cx + math.cos(angle) * radius, cy + math.sin(angle) * radius))
    return pts


def make_icon(maskable=False):
    im = gradient(S, (20, 10, 38), (4, 10, 17)).convert('RGBA')
    d = ImageDraw.Draw(im, 'RGBA')

    # Ambient glow.
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((S * 0.42, -S * 0.18, S * 1.3, S * 0.8), fill=(124, 58, 237, 150))
    gd.ellipse((-S * 0.3, S * 0.52, S * 0.62, S * 1.35), fill=(20, 184, 166, 110))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.11))
    im = Image.alpha_composite(im, glow)
    d = ImageDraw.Draw(im, 'RGBA')

    # Faint grid.
    for i in range(6):
        y = int(S * (0.16 + i * 0.13))
        d.line((0, y, S, y), fill=(255, 255, 255, 10), width=2)
    for i in range(6):
        x = int(S * (0.16 + i * 0.13))
        d.line((x, 0, x, S), fill=(255, 255, 255, 8), width=2)

    # Card shape with a drop shadow.
    card = [(S * 0.27, S * 0.19), (S * 0.69, S * 0.13), (S * 0.79, S * 0.78), (S * 0.35, S * 0.86)]
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.polygon([(x + S * 0.025, y + S * 0.035) for x, y in card], fill=(0, 0, 0, 165))
    shadow = shadow.filter(ImageFilter.GaussianBlur(S * 0.035))
    im = Image.alpha_composite(im, shadow)
    d = ImageDraw.Draw(im, 'RGBA')

    # Card gradient fill using a mask.
    card_mask = Image.new('L', (S, S), 0)
    md = ImageDraw.Draw(card_mask)
    md.polygon(card, fill=255)
    card_grad = gradient(S, (211, 165, 255), (73, 26, 141)).convert('RGBA')
    # Shift second gradient toward teal at bottom.
    for y in range(S):
        t = y / (S - 1)
        color = (int(190 - 100 * t), int(140 - 40 * t), int(255 - 80 * t), 255)
        ImageDraw.Draw(card_grad).line((0, y, S, y), fill=color)
    im.paste(card_grad, (0, 0), card_mask)
    d = ImageDraw.Draw(im, 'RGBA')
    d.polygon(card, outline=(5, 7, 12, 255), width=int(S * 0.022))
    d.polygon([(x + S * 0.003, y + S * 0.003) for x, y in card], outline=(255, 255, 255, 70), width=int(S * 0.006))

    # Inner frame.
    inner = [(S * 0.315, S * 0.255), (S * 0.642, S * 0.205), (S * 0.724, S * 0.725), (S * 0.396, S * 0.792)]
    d.polygon(inner, outline=(255, 255, 255, 100), width=int(S * 0.007))

    # Star.
    d.polygon(star_points(S * 0.515, S * 0.47, S * 0.135, S * 0.058), fill=(255, 255, 255, 238))
    d.polygon(star_points(S * 0.515, S * 0.47, S * 0.082, S * 0.035), fill=(251, 210, 141, 255))

    # Sparkle dots.
    d.ellipse((S * 0.66, S * 0.27, S * 0.685, S * 0.295), fill=(255, 255, 255, 200))
    d.ellipse((S * 0.69, S * 0.34, S * 0.705, S * 0.355), fill=(94, 234, 212, 220))
    d.ellipse((S * 0.31, S * 0.68, S * 0.325, S * 0.695), fill=(255, 255, 255, 150))

    # Rarity tab.
    tab = [(S * 0.27, S * 0.19), (S * 0.44, S * 0.165), (S * 0.448, S * 0.28), (S * 0.276, S * 0.303)]
    d.polygon(tab, fill=(13, 9, 22, 205), outline=(255, 255, 255, 50), width=3)
    d.line((S * 0.30, S * 0.235, S * 0.41, S * 0.218), fill=(94, 234, 212, 190), width=int(S * 0.012))

    if not maskable:
        mask = Image.new('L', (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.22), fill=255)
        result = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        result.paste(im, (0, 0), mask)
        im = result
    else:
        # Full-bleed art for maskable icons.
        im = im.convert('RGBA')

    return im


base = make_icon(False)
base.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, 'icon-512.png'))
base.resize((192, 192), Image.LANCZOS).save(os.path.join(OUT, 'icon-192.png'))
base.convert('RGB').resize((180, 180), Image.LANCZOS).save(os.path.join(OUT, 'apple-touch-icon.png'))
maskable = make_icon(True)
maskable.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, 'maskable-512.png'))
print('icons written')
