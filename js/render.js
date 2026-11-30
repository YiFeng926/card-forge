/* Canvas renderer for the Card Forge card templates. Everything is drawn locally. */

const W = 1024;
const H = 1536;

export const THEMES = {
  SR: {
    key: 'SR',
    name: '神秘紫',
    accent: '#a855f7',
    accent2: '#e879f9',
    deep: '#2a1044',
    glow: '#7c3aed',
    ink: '#160722',
    soft: '#c4a2ff',
  },
  SSR: {
    key: 'SSR',
    name: '熔金',
    accent: '#f0a91c',
    accent2: '#ffe08a',
    deep: '#3a2605',
    glow: '#f59e0b',
    ink: '#1b1202',
    soft: '#ffd98a',
  },
  UR: {
    key: 'UR',
    name: '绯红',
    accent: '#ef3b4e',
    accent2: '#ff9a62',
    deep: '#3b0a13',
    glow: '#ef4444',
    ink: '#1c0408',
    soft: '#ffb3a0',
  },
};

const FONT_UI = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", "Segoe UI", sans-serif';
const FONT_DISPLAY = '"Arial Black", "Impact", "Microsoft YaHei", "PingFang SC", sans-serif';

const backdropCache = new Map();
const imageCache = new Map();
const imagePromiseCache = new Map();

function cachePortrait(src, image) {
  if (imageCache.has(src)) imageCache.delete(src);
  imageCache.set(src, image);
  while (imageCache.size > 8) {
    const oldest = imageCache.keys().next().value;
    imageCache.delete(oldest);
    imagePromiseCache.delete(oldest);
  }
}

function rgba(hex, alpha) {
  const value = hex.replace('#', '');
  const bigint = parseInt(value.length === 3 ? value.split('').map((c) => c + c).join('') : value, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function angularPanelPath(ctx, x, y, w, h, cut = 14) {
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
}

function polygonPath(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function fitText(ctx, text, maxWidth, {
  maxSize = 64,
  minSize = 20,
  weight = 900,
  family = FONT_UI,
  style = 'italic',
  step = 2,
} = {}) {
  let size = maxSize;
  while (size > minSize) {
    ctx.font = `${style} ${weight} ${size}px ${family}`;
    if (ctx.measureText(text || '').width <= maxWidth) break;
    size -= step;
  }
  return size;
}

function wrapText(ctx, text, maxWidth, maxLines) {
  const source = String(text || '').replace(/\r/g, '');
  const lines = [];
  const paragraphs = source.split('\n');

  for (const paragraph of paragraphs) {
    if (lines.length >= maxLines) break;
    if (!paragraph) {
      lines.push('');
      continue;
    }
    let line = '';
    const chars = Array.from(paragraph);
    for (let index = 0; index < chars.length; index += 1) {
      const char = chars[index];
      const test = line + char;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = char;
        if (lines.length >= maxLines) break;
      } else {
        line = test;
      }
    }
    if (lines.length < maxLines && line) lines.push(line);
  }

  const consumed = lines.join('').replace(/\s/g, '').length;
  const total = Array.from(source.replace(/\s/g, '')).length;
  if (consumed < total && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last.replace(/…$/, '')}…`;
  }
  return lines;
}

function outlinedText(ctx, text, x, y, {
  fill = '#fff',
  stroke = '#05070b',
  lineWidth = 6,
  font = null,
  align = 'left',
  baseline = 'middle',
} = {}) {
  ctx.save();
  if (font) ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  if (lineWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function trackedText(ctx, text, x, y, spacing, {
  align = 'left',
  font = `700 20px ${FONT_UI}`,
  color = 'rgba(255,255,255,.6)',
} = {}) {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  const chars = Array.from(String(text || ''));
  const widths = chars.map((char) => ctx.measureText(char).width);
  const total = widths.reduce((sum, width) => sum + width, 0) + spacing * Math.max(0, chars.length - 1);
  let cursor = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  chars.forEach((char, index) => {
    ctx.fillText(char, cursor, y);
    cursor += widths[index] + spacing;
  });
  ctx.restore();
  return total;
}

function drawIcon(ctx, type, cx, cy, size, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (type === 'heart') {
    const s = size / 2;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.85);
    ctx.bezierCurveTo(-s * 1.35, s * 0.05, -s * 0.9, -s * 0.95, 0, -s * 0.32);
    ctx.bezierCurveTo(s * 0.9, -s * 0.95, s * 1.35, s * 0.05, 0, s * 0.85);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'sword') {
    const s = size / 2;
    ctx.lineWidth = Math.max(2, size * 0.16);
    ctx.beginPath();
    ctx.moveTo(-s * 0.7, s * 0.7);
    ctx.lineTo(s * 0.55, -s * 0.55);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * 0.28, -s * 0.85);
    ctx.lineTo(s * 0.85, -s * 0.85);
    ctx.lineTo(s * 0.85, -s * 0.28);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.85, s * 0.1);
    ctx.lineTo(-s * 0.1, s * 0.85);
    ctx.stroke();
  } else if (type === 'star') {
    const spikes = 5;
    const outer = size * 0.52;
    const inner = outer * 0.45;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i += 1) {
      const radius = i % 2 === 0 ? outer : inner;
      const angle = (Math.PI / spikes) * i - Math.PI / 2;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  } else if (type === 'bolt') {
    const s = size / 2;
    ctx.beginPath();
    ctx.moveTo(s * 0.15, -s);
    ctx.lineTo(-s * 0.62, s * 0.12);
    ctx.lineTo(-s * 0.02, s * 0.12);
    ctx.lineTo(-s * 0.2, s);
    ctx.lineTo(s * 0.64, -s * 0.18);
    ctx.lineTo(s * 0.05, -s * 0.18);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'eye') {
    const s = size / 2;
    ctx.lineWidth = Math.max(2, size * 0.11);
    ctx.beginPath();
    ctx.moveTo(-s * 0.9, 0);
    ctx.quadraticCurveTo(0, -s * 0.9, s * 0.9, 0);
    ctx.quadraticCurveTo(0, s * 0.9, -s * 0.9, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.26, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function createNoisePattern(ctx) {
  const tile = document.createElement('canvas');
  tile.width = 96;
  tile.height = 96;
  const tileCtx = tile.getContext('2d');
  const random = mulberry32(91021);
  const pixels = tileCtx.createImageData(96, 96);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const value = Math.floor(random() * 255);
    pixels.data[i] = value;
    pixels.data[i + 1] = value;
    pixels.data[i + 2] = value;
    pixels.data[i + 3] = Math.floor(random() * 18);
  }
  tileCtx.putImageData(pixels, 0, 0);
  return ctx.createPattern(tile, 'repeat');
}

function drawCity(ctx, theme, seed) {
  const random = mulberry32(seed);
  const layers = [
    { baseline: 1010, minH: 50, maxH: 190, minW: 20, maxW: 52, color: rgba(theme.deep, 0.50), window: 0.20, rim: 0.32 },
    { baseline: 1150, minH: 120, maxH: 340, minW: 30, maxW: 82, color: rgba('#07050f', 0.68), window: 0.25, rim: 0.28 },
    { baseline: 1320, minH: 230, maxH: 460, minW: 46, maxW: 120, color: rgba('#020306', 0.86), window: 0.18, rim: 0.16 },
  ];

  for (const layer of layers) {
    let x = -40;
    while (x < W + 40) {
      const width = layer.minW + random() * (layer.maxW - layer.minW);
      const height = layer.minH + random() * (layer.maxH - layer.minH);
      const y = layer.baseline - height;
      ctx.fillStyle = layer.color;
      ctx.fillRect(x, y, width, height + 420);

      // Rim light on the left edge of each tower.
      ctx.fillStyle = rgba(theme.accent2, layer.rim * 0.6);
      ctx.fillRect(x, y, 1.6, height);
      ctx.fillStyle = rgba(theme.accent, layer.rim * 0.35);
      ctx.fillRect(x + width - 1.2, y, 1.2, height * 0.72);

      // Roof structures and antennas.
      if (random() > 0.55) {
        const roofW = width * (0.22 + random() * 0.25);
        ctx.fillStyle = layer.color;
        ctx.fillRect(x + width * 0.2, y - 12 - random() * 24, roofW, 28);
      }
      if (random() > 0.66) {
        ctx.strokeStyle = rgba(theme.accent, 0.30);
        ctx.lineWidth = 1.5;
        const antennaX = x + width * (0.25 + random() * 0.5);
        const antennaH = 25 + random() * 70;
        ctx.beginPath();
        ctx.moveTo(antennaX, y - 10);
        ctx.lineTo(antennaX, y - antennaH);
        ctx.stroke();
        ctx.fillStyle = rgba(theme.accent2, 0.75);
        ctx.beginPath();
        ctx.arc(antennaX, y - antennaH, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Sparse illuminated windows.
      const cols = Math.max(1, Math.floor(width / 13));
      const rows = Math.max(2, Math.floor(height / 24));
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          if (random() > 0.68) {
            const wx = x + 6 + col * 12;
            const wy = y + 12 + row * 20;
            ctx.fillStyle = random() > 0.35 ? rgba(theme.accent2, layer.window) : rgba('#ffffff', layer.window * 0.75);
            ctx.fillRect(wx, wy, 3.2, 6);
          }
        }
      }
      x += width + 4 + random() * 14;
    }
  }
}

function createBackdrop(theme) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const base = ctx.createLinearGradient(0, 0, W * 0.35, H);
  base.addColorStop(0, '#05070d');
  base.addColorStop(0.36, theme.deep);
  base.addColorStop(0.68, '#0a0912');
  base.addColorStop(1, '#030407');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.72, H * 0.31, 20, W * 0.72, H * 0.31, W * 0.80);
  glow.addColorStop(0, rgba(theme.glow, 0.70));
  glow.addColorStop(0.42, rgba(theme.accent, 0.28));
  glow.addColorStop(1, rgba(theme.accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const horizonGlow = ctx.createRadialGradient(W * 0.54, 1080, 30, W * 0.54, 1080, 700);
  horizonGlow.addColorStop(0, rgba(theme.accent2, 0.34));
  horizonGlow.addColorStop(0.46, rgba(theme.glow, 0.16));
  horizonGlow.addColorStop(1, rgba(theme.glow, 0));
  ctx.fillStyle = horizonGlow;
  ctx.fillRect(0, 680, W, 780);

  const lowerGlow = ctx.createRadialGradient(W * 0.18, H * 0.85, 20, W * 0.18, H * 0.85, W * 0.7);
  lowerGlow.addColorStop(0, rgba(theme.accent2, 0.16));
  lowerGlow.addColorStop(1, rgba(theme.accent2, 0));
  ctx.fillStyle = lowerGlow;
  ctx.fillRect(0, 0, W, H);

  // Sharp light beams.
  ctx.save();
  ctx.globalAlpha = 0.10;
  for (let i = 0; i < 5; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? rgba(theme.accent2, 0.35) : rgba('#ffffff', 0.14);
    ctx.beginPath();
    ctx.moveTo(W - 90 - i * 26, 0);
    ctx.lineTo(W - 28 - i * 22, 0);
    ctx.lineTo(W * 0.28 - i * 38, H * 0.7);
    ctx.lineTo(W * 0.42 - i * 42, H * 0.7);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  drawCity(ctx, theme, 4211 + theme.key.charCodeAt(0) * 17);

  // Lilac haze rolling through the skyline.
  const haze = ctx.createLinearGradient(0, 760, 0, 1320);
  haze.addColorStop(0, rgba(theme.glow, 0));
  haze.addColorStop(0.5, rgba(theme.accent, 0.13));
  haze.addColorStop(1, rgba(theme.glow, 0.02));
  ctx.fillStyle = haze;
  ctx.fillRect(0, 740, W, 620);

  // Floating bokeh particles.
  const bokehRandom = mulberry32(4211 + theme.key.charCodeAt(0) * 17 + 99);
  for (let i = 0; i < 34; i += 1) {
    const x = bokehRandom() * W;
    const y = 200 + bokehRandom() * 880;
    const r = 1 + bokehRandom() * 5;
    const particle = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
    particle.addColorStop(0, rgba(theme.accent2, 0.22 + bokehRandom() * 0.2));
    particle.addColorStop(1, rgba(theme.accent2, 0));
    ctx.fillStyle = particle;
    ctx.beginPath();
    ctx.arc(x, y, r * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Deep vignette and readable top/bottom areas.
  const vignette = ctx.createRadialGradient(W / 2, H * 0.44, H * 0.12, W / 2, H * 0.5, H * 0.82);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(0.72, 'rgba(0,0,0,0.18)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.74)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  const topShade = ctx.createLinearGradient(0, 0, 0, 300);
  topShade.addColorStop(0, 'rgba(2,3,6,0.92)');
  topShade.addColorStop(1, 'rgba(2,3,6,0)');
  ctx.fillStyle = topShade;
  ctx.fillRect(0, 0, W, 300);

  const bottomShade = ctx.createLinearGradient(0, H - 520, 0, H);
  bottomShade.addColorStop(0, 'rgba(2,3,6,0)');
  bottomShade.addColorStop(1, 'rgba(2,3,6,0.88)');
  ctx.fillStyle = bottomShade;
  ctx.fillRect(0, H - 520, W, 520);

  // Film grain.
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  const noise = createNoisePattern(ctx);
  ctx.fillStyle = noise;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  return canvas;
}

function getBackdrop(theme) {
  if (!backdropCache.has(theme.key)) backdropCache.set(theme.key, createBackdrop(theme));
  return backdropCache.get(theme.key);
}

function drawArtPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(36, 124);
  ctx.lineTo(988, 124);
  ctx.lineTo(988, 920);
  ctx.lineTo(916, 992);
  ctx.lineTo(36, 992);
  ctx.closePath();
}

function getPortrait(src) {
  if (!src) return null;
  if (imageCache.has(src)) return imageCache.get(src);
  if (!imagePromiseCache.has(src)) {
    imagePromiseCache.set(src, new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        cachePortrait(src, image);
        resolve(image);
      };
      image.onerror = () => reject(new Error('portrait decode failed'));
      image.src = src;
    }));
  }
  return null;
}

function drawScanlines(ctx, x, y, w, h, color = 'rgba(255,255,255,.035)') {
  ctx.save();
  ctx.fillStyle = color;
  for (let lineY = y; lineY < y + h; lineY += 5) ctx.fillRect(x, lineY, w, 1);
  ctx.restore();
}

function drawInitialArt(ctx, card, theme) {
  const initial = (Array.from(String(card.name || '').trim())[0] || '卡');
  const cx = 716;
  const cy = 528;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 226, 0, Math.PI * 2);
  ctx.clip();
  const moon = ctx.createRadialGradient(cx - 50, cy - 70, 20, cx, cy, 280);
  moon.addColorStop(0, rgba(theme.accent2, 0.38));
  moon.addColorStop(0.55, rgba(theme.accent, 0.18));
  moon.addColorStop(1, rgba(theme.accent, 0.02));
  ctx.fillStyle = moon;
  ctx.fillRect(cx - 240, cy - 240, 480, 480);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = rgba(theme.accent2, 0.34);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 226, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.accent2, 0.14);
  ctx.beginPath();
  ctx.arc(cx, cy, 276, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, cy + 20);
  ctx.rotate(-0.1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 440px ${FONT_UI}`;
  const initialGradient = ctx.createLinearGradient(-180, -180, 180, 200);
  initialGradient.addColorStop(0, rgba('#ffffff', 0.34));
  initialGradient.addColorStop(0.52, rgba(theme.accent2, 0.30));
  initialGradient.addColorStop(1, rgba(theme.accent, 0.05));
  ctx.fillStyle = initialGradient;
  ctx.fillText(initial, 0, 0);
  ctx.restore();

  // Archive-style crosshair details.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = rgba('#ffffff', 0.14);
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i += 1) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(250, 0);
    ctx.lineTo(292, 0);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = rgba('#ffffff', 0.40);
  ctx.font = `700 16px ${FONT_UI}`;
  ctx.textAlign = 'center';
  ctx.fillText('ARCHIVE IMAGE', cx, 798);
  ctx.fillStyle = rgba(theme.accent2, 0.55);
  ctx.fillRect(cx - 32, 818, 64, 2);
}

function drawArtwork(ctx, card, theme) {
  drawArtPath(ctx);
  ctx.save();
  ctx.clip();

  ctx.fillStyle = theme.deep;
  ctx.fillRect(0, 124, W, 880);

  const portrait = getPortrait(card.portrait);
  if (portrait) {
    const artW = 952;
    const artH = 868;
    const scale = Math.max(artW / portrait.naturalWidth, artH / portrait.naturalHeight) *
      Math.max(1, Math.min(3, Number(card.portraitScale) || 1));
    const drawW = portrait.naturalWidth * scale;
    const drawH = portrait.naturalHeight * scale;
    const pos = card.portraitPosition || { x: 50, y: 50 };

    // Keep the artwork covering the whole window. Without this clamp a portrait
    // can be dragged sideways and expose an empty strip inside the frame.
    const requestedX = 36 + artW * (Math.max(0, Math.min(100, pos.x)) / 100);
    const requestedY = 124 + artH * (Math.max(0, Math.min(100, pos.y)) / 100);
    const minX = 36 + artW - drawW / 2;
    const maxX = 36 + drawW / 2;
    const minY = 124 + artH - drawH / 2;
    const maxY = 124 + drawH / 2;
    const centerX = Math.min(maxX, Math.max(minX, requestedX));
    const centerY = Math.min(maxY, Math.max(minY, requestedY));
    ctx.drawImage(portrait, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
  } else {
    drawInitialArt(ctx, card, theme);
  }

  // Colour grade and readability overlays.
  const topFade = ctx.createLinearGradient(0, 124, 0, 420);
  topFade.addColorStop(0, rgba('#05070c', 0.72));
  topFade.addColorStop(1, rgba('#05070c', 0));
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 124, W, 320);

  const bottomFade = ctx.createLinearGradient(0, 660, 0, 1000);
  bottomFade.addColorStop(0, rgba('#05070c', 0));
  bottomFade.addColorStop(0.64, rgba('#05070c', 0.22));
  bottomFade.addColorStop(1, rgba('#05070c', 0.92));
  ctx.fillStyle = bottomFade;
  ctx.fillRect(0, 640, W, 360);

  const leftFade = ctx.createLinearGradient(0, 0, 430, 0);
  leftFade.addColorStop(0, rgba('#05070c', 0.46));
  leftFade.addColorStop(1, rgba('#05070c', 0));
  ctx.fillStyle = leftFade;
  ctx.fillRect(0, 260, 430, 720);

  const tint = ctx.createLinearGradient(0, 124, W, 992);
  tint.addColorStop(0, rgba(theme.accent, 0.24));
  tint.addColorStop(0.55, rgba(theme.accent, 0.03));
  tint.addColorStop(1, rgba(theme.accent2, 0.12));
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.fillStyle = tint;
  ctx.fillRect(0, 124, W, 868);
  ctx.restore();

  drawScanlines(ctx, 36, 124, 952, 868);
  ctx.restore();

  // Frame around the artwork.
  drawArtPath(ctx);
  ctx.strokeStyle = '#05070b';
  ctx.lineWidth = 12;
  ctx.stroke();
  drawArtPath(ctx);
  ctx.strokeStyle = rgba(theme.accent, 0.8);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Accent cut at the lower-right corner.
  ctx.save();
  ctx.strokeStyle = rgba(theme.accent2, 0.85);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(850, 992);
  ctx.lineTo(916, 926);
  ctx.stroke();
  ctx.restore();
}

function drawHeader(ctx, card, theme) {
  const topBand = ctx.createLinearGradient(0, 0, 0, 230);
  topBand.addColorStop(0, 'rgba(2,3,6,.97)');
  topBand.addColorStop(0.68, 'rgba(2,3,6,.76)');
  topBand.addColorStop(1, 'rgba(2,3,6,0)');
  ctx.fillStyle = topBand;
  ctx.fillRect(0, 0, W, 230);

  // Rarity badge.
  ctx.save();
  ctx.shadowColor = rgba(theme.accent, 0.45);
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  polygonPath(ctx, [[34, 38], [302, 28], [287, 136], [54, 148], [22, 106]]);
  const badgeFill = ctx.createLinearGradient(34, 40, 280, 140);
  badgeFill.addColorStop(0, theme.accent2);
  badgeFill.addColorStop(0.44, theme.accent);
  badgeFill.addColorStop(1, theme.ink);
  ctx.fillStyle = badgeFill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#05070b';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.strokeStyle = rgba('#ffffff', 0.30);
  ctx.lineWidth = 2;
  ctx.stroke();

  const rarity = String(card.level || 'SR');
  const raritySize = fitText(ctx, rarity, 190, {
    maxSize: rarity.length === 3 ? 82 : 90,
    minSize: 52,
    family: FONT_DISPLAY,
    style: 'italic',
    weight: 900,
  });
  outlinedText(ctx, rarity, 160, 88, {
    fill: '#fff',
    stroke: '#05070b',
    lineWidth: 8,
    font: `italic 900 ${raritySize}px ${FONT_DISPLAY}`,
    align: 'center',
  });
  ctx.restore();

  // Small stars in the badge.
  for (let i = 0; i < 3; i += 1) {
    drawIcon(ctx, 'star', 62 + i * 22, 126, 12, 'rgba(255,255,255,.8)');
  }

  // Top-right edition mark.
  trackedText(ctx, 'CARD FORGE', 982, 48, 4.4, {
    align: 'right',
    font: `800 19px ${FONT_UI}`,
    color: 'rgba(255,255,255,.72)',
  });
  trackedText(ctx, 'ARCHIVE SERIES / 01', 982, 78, 3.2, {
    align: 'right',
    font: `600 13px ${FONT_UI}`,
    color: rgba(theme.soft, 0.72),
  });
  ctx.fillStyle = rgba(theme.accent, 0.9);
  ctx.fillRect(860, 96, 122, 2);

  // Nameplate.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  polygonPath(ctx, [[34, 158], [748, 146], [706, 260], [34, 271]]);
  const plateFill = ctx.createLinearGradient(34, 150, 720, 270);
  plateFill.addColorStop(0, '#fbf9f4');
  plateFill.addColorStop(1, '#ded8cc');
  ctx.fillStyle = plateFill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#05070b';
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.accent, 0.7);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Accent tab on the plate.
  ctx.fillStyle = theme.accent;
  ctx.fillRect(35, 169, 7, 78);

  const name = String(card.name || '').trim() || '未命名角色';
  const nameSize = fitText(ctx, name, 600, {
    maxSize: 60,
    minSize: 30,
    family: FONT_UI,
    style: 'italic',
    weight: 900,
    step: 2,
  });
  ctx.save();
  ctx.font = `italic 900 ${nameSize}px ${FONT_UI}`;
  ctx.fillStyle = card.name ? '#090b10' : 'rgba(9,11,16,.34)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 62, 212);
  ctx.restore();

}

function drawStatChip(ctx, x, y, label, value, icon, theme, isCategory = false) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.5)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 7;

  polygonPath(ctx, [
    [x, y + 14],
    [x + 242, y],
    [x + 304, y + 22],
    [x + 294, y + 68],
    [x + 20, y + 78],
    [x, y + 56],
  ]);
  ctx.fillStyle = '#f6f2e9';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#05070b';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.accent, 0.5);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Icon coin.
  ctx.beginPath();
  ctx.arc(x + 43, y + 40, 23, 0, Math.PI * 2);
  ctx.fillStyle = theme.ink;
  ctx.fill();
  ctx.strokeStyle = rgba(theme.accent2, 0.8);
  ctx.lineWidth = 2;
  ctx.stroke();
  drawIcon(ctx, icon, x + 43, y + 40, 24, '#fff');

  ctx.fillStyle = '#0a0c11';
  ctx.font = `900 27px ${FONT_UI}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 74, y + 40);

  // Slanted value tank.
  polygonPath(ctx, [
    [x + 224, y + 13],
    [x + 312, y + 4],
    [x + 304, y + 66],
    [x + 216, y + 73],
  ]);
  const tankFill = ctx.createLinearGradient(x + 216, y, x + 314, y + 78);
  tankFill.addColorStop(0, theme.accent2);
  tankFill.addColorStop(0.45, theme.accent);
  tankFill.addColorStop(1, theme.ink);
  ctx.fillStyle = tankFill;
  ctx.fill();
  ctx.strokeStyle = '#05070b';
  ctx.lineWidth = 5;
  ctx.stroke();

  const valueText = value === '' || value === null || value === undefined ? '—' : String(value);
  const valueSize = isCategory
    ? fitText(ctx, valueText, 76, { maxSize: 27, minSize: 13, family: FONT_UI, style: 'italic', weight: 900, step: 1 })
    : fitText(ctx, valueText, 70, { maxSize: 42, minSize: 24, family: FONT_DISPLAY, style: 'italic', weight: 900, step: 1 });
  outlinedText(ctx, valueText, x + 264, y + 40, {
    fill: '#fff',
    stroke: '#05070b',
    lineWidth: 3,
    font: `italic 900 ${valueSize}px ${isCategory ? FONT_UI : FONT_DISPLAY}`,
    align: 'center',
  });
  ctx.restore();
}

function drawStats(ctx, card, theme) {
  drawStatChip(ctx, 40, 356, '生命', card.hp ?? 0, 'heart', theme);
  drawStatChip(ctx, 40, 462, '战斗', card.atk ?? 0, 'sword', theme);
  drawStatChip(ctx, 40, 568, '类别', String(card.category || '').trim() || '—', 'star', theme, true);
}

function drawSkillTag(ctx, theme) {
  polygonPath(ctx, [[42, 1004], [234, 995], [250, 1048], [48, 1057]]);
  const fill = ctx.createLinearGradient(42, 996, 250, 1050);
  fill.addColorStop(0, theme.accent2);
  fill.addColorStop(1, theme.accent);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#05070b';
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.fillStyle = theme.ink;
  ctx.font = `900 21px ${FONT_UI}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('技能', 70, 1024);
  trackedText(ctx, 'SKILLS', 130, 1025, 2.4, {
    font: `800 12px ${FONT_UI}`,
    color: rgba(theme.ink, 0.62),
  });

  const line = ctx.createLinearGradient(272, 0, 976, 0);
  line.addColorStop(0, rgba(theme.accent, 0.6));
  line.addColorStop(1, rgba(theme.accent, 0));
  ctx.fillStyle = line;
  ctx.fillRect(272, 1022, 704, 1.5);
}

function drawTypePill(ctx, x, y, text, theme) {
  ctx.save();
  roundRectPath(ctx, x, y, 82, 30, 15);
  ctx.fillStyle = rgba(theme.ink, 0.74);
  ctx.fill();
  ctx.strokeStyle = rgba(theme.accent2, 0.55);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = theme.soft;
  ctx.font = `700 16px ${FONT_UI}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 41, y + 16);
  ctx.restore();
}

function drawSkillBlock(ctx, block, index, x, y, w, h, theme, isUltimate) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.42)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 9;
  angularPanelPath(ctx, x, y, w, h, 15);
  const panelFill = ctx.createLinearGradient(x, y, x + w, y + h);
  panelFill.addColorStop(0, 'rgba(5,7,12,.92)');
  panelFill.addColorStop(0.65, 'rgba(10,13,22,.82)');
  panelFill.addColorStop(1, rgba(theme.deep, 0.56));
  ctx.fillStyle = panelFill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = rgba('#ffffff', 0.14);
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Accent spine.
  const spine = ctx.createLinearGradient(x, y, x, y + h);
  spine.addColorStop(0, theme.accent2);
  spine.addColorStop(0.55, theme.accent);
  spine.addColorStop(1, rgba(theme.accent, 0.1));
  ctx.fillStyle = spine;
  ctx.fillRect(x + 1, y + 13, 5, h - 26);

  // Index or ultimate marker.
  if (isUltimate) {
    ctx.beginPath();
    ctx.arc(x + 42, y + 38, 20, 0, Math.PI * 2);
    ctx.fillStyle = rgba(theme.accent, 0.18);
    ctx.fill();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    drawIcon(ctx, 'star', x + 42, y + 38, 22, theme.accent2);
  } else {
    ctx.save();
    ctx.translate(x + 42, y + 38);
    ctx.strokeStyle = rgba(theme.accent, 0.7);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(20, 0);
    ctx.lineTo(0, 22);
    ctx.lineTo(-20, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = theme.soft;
    ctx.font = `800 17px ${FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(index + 1).padStart(2, '0'), 0, 1);
    ctx.restore();
  }

  const typeText = block.type === 'passive' ? '被动' : '主动';
  drawTypePill(ctx, x + w - 102, y + 18, typeText, theme);

  const name = String(block.name || '').trim() || (isUltimate ? '未命名绝技' : '未命名技能');
  const nameMax = w - 184;
  const nameSize = fitText(ctx, name, nameMax, {
    maxSize: isUltimate ? 36 : 34,
    minSize: 22,
    family: FONT_UI,
    style: 'italic',
    weight: 900,
    step: 1,
  });
  ctx.save();
  ctx.font = `italic 900 ${nameSize}px ${FONT_UI}`;
  ctx.fillStyle = block.name ? '#f9f7f2' : 'rgba(249,247,242,.38)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, x + 78, y + 37);
  ctx.restore();

  const description = String(block.description || '').trim();
  if (description) {
    const compact = h < 155;
    const fontSize = compact ? 24 : 26;
    const lineHeight = compact ? 30 : 32;
    const maxLines = Math.max(1, Math.floor((h - 70) / lineHeight) + 1);
    ctx.font = `500 ${fontSize}px ${FONT_UI}`;
    ctx.fillStyle = 'rgba(223,228,240,.82)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const lines = wrapText(ctx, description, w - 146, maxLines);
    const firstY = y + 68;
    lines.forEach((line, lineIndex) => {
      ctx.fillText(line, x + 78, firstY + lineIndex * lineHeight);
    });
  } else {
    ctx.fillStyle = rgba(theme.accent, 0.22);
    ctx.fillRect(x + 78, y + 66, Math.max(70, w * 0.25), 1.5);
  }
  ctx.restore();
}

function drawSkillPlaceholder(ctx, y, h, theme) {
  ctx.save();
  angularPanelPath(ctx, 42, y, 940, h, 15);
  const fill = ctx.createLinearGradient(42, y, 982, y + h);
  fill.addColorStop(0, 'rgba(5,7,12,.58)');
  fill.addColorStop(1, rgba(theme.deep, 0.26));
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.setLineDash([9, 8]);
  ctx.strokeStyle = rgba(theme.accent, 0.24);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.setLineDash([]);

  // Ghost typography.
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = theme.accent;
  ctx.font = `900 184px ${FONT_DISPLAY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('SKILL', 946, y + h - 26);
  ctx.restore();

  ctx.strokeStyle = rgba(theme.accent, 0.34);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(78, y + 54, 56, 56);
  ctx.beginPath();
  ctx.moveTo(88, y + 82);
  ctx.lineTo(124, y + 82);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,.62)';
  ctx.font = `800 24px ${FONT_UI}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('尚未添加技能', 158, y + 79);

  ctx.fillStyle = 'rgba(255,255,255,.30)';
  ctx.font = `500 19px ${FONT_UI}`;
  ctx.fillText('在编辑器中添加最多 2 个技能与 1 个绝技', 158, y + 112);

  // Empty description rules.
  ctx.fillStyle = rgba(theme.accent, 0.18);
  ctx.fillRect(78, y + 174, 860, 1);
  ctx.fillRect(78, y + 218, 620, 1);
  ctx.fillRect(78, y + 262, 760, 1);
  ctx.restore();
}

function drawSkills(ctx, card, theme) {
  drawSkillTag(ctx, theme);

  const skills = Array.isArray(card.skills) ? card.skills.slice(0, 2) : [];
  const ultimate = card.ultimate && (card.ultimate.name || card.ultimate.description) ? card.ultimate : null;
  const blocks = [...skills.map((skill) => ({ ...skill, ultimate: false }))];
  if (ultimate) blocks.push({ ...ultimate, ultimate: true });

  const areaTop = 1072;
  const areaBottom = 1454;
  const gap = 10;
  const areaHeight = areaBottom - areaTop;

  if (!blocks.length) {
    drawSkillPlaceholder(ctx, areaTop, areaHeight, theme);
  } else if (blocks.length === 1) {
    drawSkillBlock(ctx, blocks[0], 0, 42, areaTop, 940, 188, theme, blocks[0].ultimate);
  } else if (blocks.length === 2) {
    const height = (areaHeight - gap) / 2;
    blocks.forEach((block, index) => {
      drawSkillBlock(ctx, block, index, 42, areaTop + index * (height + gap), 940, height, theme, block.ultimate);
    });
  } else {
    const height = (areaHeight - gap * 2) / 3;
    blocks.forEach((block, index) => {
      drawSkillBlock(ctx, block, index, 42, areaTop + index * (height + gap), 940, height, theme, block.ultimate);
    });
  }
}

function drawFooter(ctx, card, theme) {
  const line = ctx.createLinearGradient(42, 0, 982, 0);
  line.addColorStop(0, rgba(theme.accent, 0.45));
  line.addColorStop(0.5, rgba('#ffffff', 0.14));
  line.addColorStop(1, rgba(theme.accent, 0.16));
  ctx.fillStyle = line;
  ctx.fillRect(42, 1476, 940, 1);

  const number = String(card.number || '').trim();
  trackedText(ctx, number ? number.toUpperCase() : 'NO. —', 42, 1508, 2.6, {
    font: `800 17px ${FONT_UI}`,
    color: 'rgba(255,255,255,.62)',
  });

  trackedText(ctx, 'CARD FORGE  /  卡牌工坊', 982, 1508, 2.2, {
    align: 'right',
    font: `700 15px ${FONT_UI}`,
    color: 'rgba(255,255,255,.45)',
  });

  ctx.fillStyle = rgba(theme.accent, 0.9);
  ctx.beginPath();
  ctx.arc(510, 1509, 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawOuterFrame(ctx, theme) {
  ctx.save();
  ctx.strokeStyle = rgba(theme.accent, 0.28);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(17, 17, W - 34, H - 34);

  ctx.strokeStyle = rgba(theme.accent2, 0.8);
  ctx.lineWidth = 3;
  const corners = [
    [17, 17, 1, 1],
    [W - 17, 17, -1, 1],
    [17, H - 17, 1, -1],
    [W - 17, H - 17, -1, -1],
  ];
  corners.forEach(([x, y, dx, dy]) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * 54, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * 54);
    ctx.stroke();
  });
  ctx.restore();
}

export function renderCard(canvas, card, { scale = 1 } = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas is not supported');
  const theme = THEMES[card.level] || THEMES.SR;

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, W, H);

  ctx.drawImage(getBackdrop(theme), 0, 0, W, H);
  drawArtwork(ctx, card || {}, theme);
  drawHeader(ctx, card || {}, theme);
  drawStats(ctx, card || {}, theme);
  drawSkills(ctx, card || {}, theme);
  drawFooter(ctx, card || {}, theme);
  drawOuterFrame(ctx, theme);

  ctx.restore();
  return theme;
}

export function isPortraitCached(src) {
  return Boolean(src && imageCache.has(src));
}

export function preloadPortrait(src) {
  if (!src) return Promise.resolve(null);
  if (imageCache.has(src)) return Promise.resolve(imageCache.get(src));
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      cachePortrait(src, image);
      resolve(image);
    };
    image.onerror = () => reject(new Error('portrait decode failed'));
    image.src = src;
  });
}

export async function renderThumbnail(card, width = 360) {
  const height = Math.round((width * H) / W);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  await preloadPortrait(card.portrait).catch(() => null);
  renderCard(canvas, card, { scale: width / W });
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function invalidatePortrait(src) {
  if (!src) return;
  imageCache.delete(src);
  imagePromiseCache.delete(src);
}

export const CARD_SIZE = { width: W, height: H };
