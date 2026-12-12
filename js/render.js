/*
 * Card renderer that mirrors the original "桌游卡牌制作系统" template.
 * Card artwork, skill badges and fonts are the original template assets.
 * Canvas coordinates follow the original renderer so the exported card is
 * visually identical.
 */

import { clamp } from './utils.js';

const CARD_WIDTH = 886;
const CARD_HEIGHT = 1181;
const HEADER_GROUP_SIZE = 46;
const HEADER_NUMBER_SIZE = 44;
const HEADER_NUMBER_X = 735;
const HEADER_SKEW = -9;
const FULLART_NAME_X = 64;
const FULLART_NUMBER_RIGHT = 58;
const FULLART_HEADER_Y = 112;

export const CARD_SIZE = { width: CARD_WIDTH, height: CARD_HEIGHT };

export const CARD_TEMPLATES = {
  classic: {
    key: 'classic',
    name: '原版模板',
    description: '完整卡头、稀有度与组别',
  },
  fullart: {
    key: 'fullart',
    name: '全幅模板',
    description: '卡图全屏，只保留姓名与编号',
  },
  equipment: {
    key: 'equipment',
    name: '装备卡',
    description: '国风题签，名称与效果排在左上',
  },
};

export const THEMES = {
  SR: {
    key: 'SR',
    name: '神秘紫',
    accent: '#a855f7',
    accent2: '#e879f9',
    deep: '#2a1044',
    glow: '#7c3aed',
  },
  SSR: {
    key: 'SSR',
    name: '熔金',
    accent: '#f0a91c',
    accent2: '#ffe08a',
    deep: '#3a2605',
    glow: '#f59e0b',
  },
  UR: {
    key: 'UR',
    name: '绯红',
    accent: '#ef3b4e',
    accent2: '#ff9a62',
    deep: '#3b0a13',
    glow: '#ef4444',
  },
};

const ASSETS = {
  SR: {
    background: './assets/bg.png',
    skillIcon: './assets/skill.png',
    uniqueIcon: './assets/unique.png',
    headerOverlay: './assets/header_overlay_sr.png',
    statsOverlay: './assets/stats_overlay_sr.png',
  },
  SSR: {
    background: './assets/bg_2.png',
    skillIcon: './assets/skill_2.png',
    uniqueIcon: './assets/unique_2.png',
    headerOverlay: './assets/header_overlay_ssr.png',
    statsOverlay: './assets/stats_overlay_ssr.png',
  },
  UR: {
    background: './assets/bg_3.png',
    skillIcon: './assets/skill_3.png',
    uniqueIcon: './assets/unique_3.png',
    headerOverlay: './assets/header_overlay_ur.png',
    statsOverlay: './assets/stats_overlay_ur.png',
  },
  shared: {
    skillBackground: './assets/skill_bg.png',
    uniqueBackground: './assets/unique_bg.png',
  },
};

const FONT_ASSETS = {
  primary: './assets/fonts/Font1.ttf',
  numbers: './assets/fonts/Number.otf',
  brush: './assets/fonts/MaShanZheng-Regular.ttf',
};
const FONT = 'CardFont1, sans-serif';
const NUMBER_FONT = 'CardNumber, sans-serif';
const BRUSH_FONT = 'CardBrush, "KaiTi", serif';
let fontsReady = false;

const templateCache = new Map();
const templatePromises = new Map();
const portraitCache = new Map();
const portraitPromises = new Map();

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`image failed to load: ${src}`));
    image.src = src;
  });
}

function getTemplateAsset(src) {
  return templateCache.get(src) || null;
}

export async function loadTemplateAssets() {
  const urls = [
    ...Object.values(ASSETS.SR),
    ...Object.values(ASSETS.SSR),
    ...Object.values(ASSETS.UR),
    ...Object.values(ASSETS.shared),
  ];
  await Promise.all(urls.map(async (src) => {
    if (templateCache.has(src)) return templateCache.get(src);
    if (!templatePromises.has(src)) {
      templatePromises.set(src, loadImageElement(src)
        .then((image) => {
          templateCache.set(src, image);
          templatePromises.delete(src);
          return image;
        })
        .catch((error) => {
          templatePromises.delete(src);
          throw error;
        }));
    }
    return templatePromises.get(src);
  }));
  return true;
}

export async function loadCardFonts() {
  if (fontsReady) return;
  if (!document.fonts || typeof FontFace === 'undefined') return;
  try {
    // Load explicitly instead of relying on stylesheet timing: canvas text
    // does not always trigger @font-face loading on its own.
    const primary = new FontFace('CardFont1', `url("${FONT_ASSETS.primary}")`);
    const numbers = new FontFace('CardNumber', `url("${FONT_ASSETS.numbers}")`);
    await Promise.all([primary.load(), numbers.load()]);
    document.fonts.add(primary);
    document.fonts.add(numbers);
    try {
      const brush = new FontFace('CardBrush', `url("${FONT_ASSETS.brush}")`);
      await brush.load();
      document.fonts.add(brush);
    } catch (brushError) {
      console.warn('Brush font loading failed, using fallback:', brushError);
    }
    fontsReady = true;
  } catch (error) {
    console.warn('Font loading failed:', error);
  }
}

function cachePortrait(src, image) {
  if (portraitCache.has(src)) portraitCache.delete(src);
  portraitCache.set(src, image);
  while (portraitCache.size > 8) {
    const oldest = portraitCache.keys().next().value;
    portraitCache.delete(oldest);
    portraitPromises.delete(oldest);
  }
}

function getPortrait(src) {
  if (!src) return null;
  if (portraitCache.has(src)) return portraitCache.get(src);
  if (!portraitPromises.has(src)) {
    portraitPromises.set(src, new Promise((resolve, reject) => {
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

export function isPortraitCached(src) {
  return Boolean(src && portraitCache.has(src));
}

export function preloadPortrait(src) {
  if (!src) return Promise.resolve(null);
  if (portraitCache.has(src)) return Promise.resolve(portraitCache.get(src));
  if (!portraitPromises.has(src)) {
    portraitPromises.set(src, new Promise((resolve, reject) => {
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
  return portraitPromises.get(src);
}

export function invalidatePortrait(src) {
  if (!src) return;
  portraitCache.delete(src);
  portraitPromises.delete(src);
}

function isFullArt(card) {
  return card?.template === 'fullart';
}

const portraitOpaqueCache = new Map();

function portraitFillsCard(image) {
  if (!image) return false;
  const key = image.src || '';
  if (portraitOpaqueCache.has(key)) return portraitOpaqueCache.get(key);
  try {
    const sample = document.createElement('canvas');
    sample.width = 28;
    sample.height = 28;
    const sampleCtx = sample.getContext('2d', { willReadFrequently: true });
    sampleCtx.drawImage(image, 0, 0, 28, 28);
    const data = sampleCtx.getImageData(0, 0, 28, 28).data;
    let opaque = 0;
    for (let index = 3; index < data.length; index += 4) {
      if (data[index] > 20) opaque += 1;
    }
    const result = opaque / (28 * 28) > 0.72;
    if (portraitOpaqueCache.size > 24) {
      portraitOpaqueCache.delete(portraitOpaqueCache.keys().next().value);
    }
    portraitOpaqueCache.set(key, result);
    return result;
  } catch (error) {
    return false;
  }
}

function drawImageCover(ctx, image, width, height) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  ctx.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

function drawFullArtBackground(ctx, theme, width, height) {
  const base = ctx.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, theme.deep);
  base.addColorStop(0.38, '#0a0a12');
  base.addColorStop(0.72, '#07080d');
  base.addColorStop(1, theme.deep);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.36,
    0,
    width * 0.5,
    height * 0.36,
    width * 0.72,
  );
  glow.addColorStop(0, theme.glow);
  glow.addColorStop(0.42, `${theme.glow}55`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
}

function fitHeaderText(ctx, text, maxWidth, start = 44, minimum = 24, italic = true) {
  let size = start;
  while (size > minimum) {
    ctx.font = `${italic ? 'italic ' : ''}${size}px ${FONT}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 1;
  }
  return minimum;
}

function drawFullArtHeader(ctx, data, width) {
  const name = String(data.name || '');
  const number = String(data.number || '');
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';

  if (number) {
    ctx.font = `italic ${HEADER_NUMBER_SIZE}px ${FONT}`;
    drawFullArtText(ctx, number, width - FULLART_NUMBER_RIGHT, FULLART_HEADER_Y, 'right');
  }

  if (name) {
    ctx.font = `italic ${HEADER_NUMBER_SIZE}px ${FONT}`;
    const numberWidth = number ? ctx.measureText(number).width : 0;
    const maxNameWidth = width - FULLART_NUMBER_RIGHT - numberWidth - FULLART_NAME_X - 34;
    const size = fitHeaderText(ctx, name, maxNameWidth, 44, 24, false);
    drawFullArtName(ctx, name, FULLART_NAME_X, FULLART_HEADER_Y, 'left', size);
  }
  ctx.restore();
}

function drawFullArtName(ctx, text, x, y, align, size) {
  ctx.save();
  ctx.font = `${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  strokeText(ctx, text, x, y, 6);
  ctx.restore();
}

function drawFullArtText(ctx, text, x, y, align, size = HEADER_NUMBER_SIZE) {
  ctx.save();
  ctx.font = `italic ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.translate(x, y);
  ctx.transform(1, 0, Math.tan((HEADER_SKEW * Math.PI) / 180), 1, 0, 0);
  strokeText(ctx, text, 0, 0, 6);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Exact text/layout helpers from the original template                */
/* ------------------------------------------------------------------ */

function strokeText(ctx, text, x, y, lineWidth) {
  ctx.strokeStyle = '#000';
  ctx.lineWidth = lineWidth * 2;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

function wrapByWidth(ctx, text, maxWidth, fontSize) {
  ctx.font = `${fontSize}px ${FONT}`;
  const characters = Array.from(String(text ?? ''));
  const lines = [];
  let line = '';
  for (const character of characters) {
    if (character === '\n') {
      if (line) lines.push(line);
      line = '';
      continue;
    }
    const next = line + character;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = character;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const PANEL_AREA_HEIGHT = 500;
const MIN_DESCRIPTION_FONT = 18;

function descriptionTextLimit(data) {
  const skills = Array.isArray(data?.skills) ? data.skills.slice(0, 2) : [];
  const ultimate = data?.ultimate || null;
  const descriptions = [];
  skills.forEach((skill) => {
    if (String(skill?.description || '').trim()) descriptions.push('skill');
  });
  if (ultimate && String(ultimate.description || '').trim()) descriptions.push('ultimate');
  if (descriptions.length === 0) return Infinity;

  const gap = (skills.length > 0 && ultimate ? 35 : 0) + (skills.length > 1 ? 35 : 0);
  const fixed = skills.reduce((sum, skill) => (
    sum + (String(skill?.description || '').trim() ? 88 : 56)
  ), 0) + (ultimate ? (String(ultimate.description || '').trim() ? 90 : 64) : 0) + gap;
  return Math.max(MIN_DESCRIPTION_FONT * 2, (PANEL_AREA_HEIGHT - fixed) / descriptions.length);
}

function ellipsizeLine(ctx, line, maxWidth) {
  const characters = Array.from(line);
  while (characters.length > 0 && ctx.measureText(`${characters.join('')}…`).width > maxWidth) {
    characters.pop();
  }
  return `${characters.join('')}…`;
}

function measureDescription(ctx, text, maxWidth, baseFontSize = 30, maxTextHeight = Infinity) {
  let fontSize = baseFontSize;
  let lines = wrapByWidth(ctx, text, maxWidth, fontSize);
  let lineHeight = fontSize + 8;
  let textHeight = lines.length > 0 ? (lines.length - 1) * lineHeight + fontSize : 0;

  while (textHeight > maxTextHeight && fontSize > MIN_DESCRIPTION_FONT) {
    fontSize = Math.max(MIN_DESCRIPTION_FONT, fontSize - 2);
    lines = wrapByWidth(ctx, text, maxWidth, fontSize);
    lineHeight = fontSize + 8;
    textHeight = lines.length > 0 ? (lines.length - 1) * lineHeight + fontSize : 0;
  }

  if (textHeight > maxTextHeight) {
    const maxLines = Math.max(1, Math.floor((maxTextHeight - fontSize) / lineHeight) + 1);
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[lines.length - 1] = ellipsizeLine(ctx, lines[lines.length - 1], maxWidth);
      textHeight = (lines.length - 1) * lineHeight + fontSize;
    }
  }

  return { lines, fontSize, lineHeight, textHeight };
}

function drawCentred(ctx, text, x, y, font, lineWidth) {
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  strokeText(ctx, text, x, y, lineWidth);
}

function drawHeaderText(ctx, text, x, y, size, lineWidth, skew = HEADER_SKEW) {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, Math.tan((skew * Math.PI) / 180), 1, 0, 0);
  drawCentred(ctx, text, 0, 0, `italic ${size}px ${FONT}`, lineWidth);
  ctx.restore();
}

function drawNumber(ctx, value, x, y) {
  ctx.save();
  ctx.font = `57px ${NUMBER_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.translate(x, y);
  ctx.transform(1, 0, Math.tan((-10 * Math.PI) / 180), 1, 0, 0);
  strokeText(ctx, String(value ?? 0), 0, 0, 4);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Equipment card template                                             */
/* ------------------------------------------------------------------ */

const EQUIPMENT_CLASSES = ['武器', '防具', '坐骑', '宝物'];
const EQ = {
  margin: 54,
  frame: 15,
  categoryY: 44,
  titleY: 108,
  titleSize: 62,
  flavorY: 152,
  dividerY: 184,
  labelY: 202,
  bodyY: 236,
  bodyWidth: 540,
  bodySize: 23,
  bodyLineGap: 10,
  maxBodyLines: 4,
  sealSize: 44,
};

function isEquipment(card) {
  return card?.template === 'equipment';
}

function equipmentData(card) {
  const raw = card?.equipment && typeof card.equipment === 'object' ? card.equipment : {};
  return {
    name: String(raw.name || ''),
    number: String(raw.number || ''),
    className: EQUIPMENT_CLASSES.includes(raw.className) ? raw.className : '武器',
    type: String(raw.type || ''),
    range: clamp(Number(raw.range) || 0, 0, 9),
    durability: clamp(Number(raw.durability) || 0, 0, 9),
    flavor: String(raw.flavor || ''),
    effect: String(raw.effect || ''),
    seal: String(raw.seal || '').slice(0, 1),
  };
}

function trackedWidth(ctx, text, tracking) {
  return Array.from(text).reduce((sum, character) => sum + ctx.measureText(character).width, 0)
    + Math.max(0, Array.from(text).length - 1) * tracking;
}

function fitTrackedSize(ctx, text, maxWidth, start, minimum, fontFamily, tracking) {
  let size = start;
  while (size > minimum) {
    ctx.font = `${size}px ${fontFamily}`;
    if (trackedWidth(ctx, text, tracking) <= maxWidth) return size;
    size -= 1;
  }
  return minimum;
}

function fillTracked(ctx, text, x, y, tracking) {
  let cursor = x;
  Array.from(text).forEach((character) => {
    ctx.fillText(character, cursor, y);
    cursor += ctx.measureText(character).width + tracking;
  });
}

function strokeTracked(ctx, text, x, y, tracking, lineWidth) {
  let cursor = x;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  Array.from(text).forEach((character) => {
    ctx.lineWidth = lineWidth;
    ctx.strokeText(character, cursor, y);
    cursor += ctx.measureText(character).width + tracking;
  });
}

function drawEquipmentBackdrop(ctx, width, height) {
  const base = ctx.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, '#1b1510');
  base.addColorStop(0.42, '#0c0a08');
  base.addColorStop(1, '#070605');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(
    width * 0.52,
    height * 0.5,
    0,
    width * 0.52,
    height * 0.5,
    width * 0.58,
  );
  glow.addColorStop(0, 'rgba(201,158,92,0.16)');
  glow.addColorStop(0.5, 'rgba(201,158,92,0.05)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.globalAlpha = 0.055;
  ctx.fillStyle = '#c99e5c';
  ctx.font = `${Math.round(width * 0.34)}px ${BRUSH_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('器', width / 2, height * 0.58);
  ctx.restore();
}

function drawEquipmentScrim(ctx, width, height) {
  const fade = ctx.createLinearGradient(0, 0, 0, height * 0.36);
  fade.addColorStop(0, 'rgba(10,8,7,0.965)');
  fade.addColorStop(0.44, 'rgba(10,8,7,0.82)');
  fade.addColorStop(0.72, 'rgba(10,8,7,0.42)');
  fade.addColorStop(1, 'rgba(10,8,7,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, height * 0.36);

  const left = ctx.createLinearGradient(0, 0, width * 0.74, 0);
  left.addColorStop(0, 'rgba(8,7,6,0.2)');
  left.addColorStop(0.72, 'rgba(8,7,6,0.09)');
  left.addColorStop(1, 'rgba(8,7,6,0)');
  ctx.fillStyle = left;
  ctx.fillRect(0, 0, width * 0.74, height * 0.36);
}

function drawEquipmentFrame(ctx, width, height) {
  const { frame } = EQ;
  ctx.save();
  ctx.strokeStyle = 'rgba(201,158,92,0.34)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(frame, frame, width - frame * 2, height - frame * 2);

  ctx.strokeStyle = 'rgba(232,192,122,0.62)';
  ctx.lineWidth = 2.4;
  const length = 54;
  const corners = [
    [frame, frame, 1, 1],
    [width - frame, frame, -1, 1],
    [frame, height - frame, 1, -1],
    [width - frame, height - frame, -1, -1],
  ];
  corners.forEach(([x, y, sx, sy]) => {
    ctx.beginPath();
    ctx.moveTo(x, y + sy * length);
    ctx.lineTo(x, y);
    ctx.lineTo(x + sx * length, y);
    ctx.stroke();
  });
  ctx.restore();
}

function drawEquipmentDivider(ctx, x1, x2, y) {
  const gradient = ctx.createLinearGradient(x1, 0, x2, 0);
  gradient.addColorStop(0, 'rgba(232,192,122,0.82)');
  gradient.addColorStop(0.7, 'rgba(201,158,92,0.38)');
  gradient.addColorStop(1, 'rgba(201,158,92,0)');
  ctx.save();
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();

  ctx.fillStyle = 'rgba(246,226,180,0.9)';
  ctx.beginPath();
  ctx.moveTo(x1, y - 4);
  ctx.lineTo(x1 + 4, y);
  ctx.lineTo(x1, y + 4);
  ctx.lineTo(x1 - 4, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawEquipmentSeal(ctx, x, y, size, character) {
  if (!character) return;
  ctx.save();
  ctx.fillStyle = 'rgba(158,46,34,0.96)';
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = 'rgba(82,20,15,0.95)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, size, size);
  ctx.strokeStyle = 'rgba(247,214,194,0.34)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 3, y + 3, size - 6, size - 6);
  ctx.fillStyle = '#f8ead8';
  ctx.font = `${Math.round(size * 0.56)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(character, x + size / 2, y + size / 2 + 1);
  ctx.restore();
}

function equipmentEffectMetrics(ctx, text) {
  let size = EQ.bodySize;
  const maxWidth = EQ.bodyWidth;
  let lines = wrapByWidth(ctx, text, maxWidth, size);
  while (lines.length > EQ.maxBodyLines && size > 15) {
    size -= 1;
    lines = wrapByWidth(ctx, text, maxWidth, size);
  }
  if (lines.length > EQ.maxBodyLines) {
    lines = lines.slice(0, EQ.maxBodyLines);
    lines[lines.length - 1] = ellipsizeLine(ctx, lines[lines.length - 1], maxWidth);
  }
  return { lines, size, lineHeight: size + EQ.bodyLineGap };
}

function renderEquipmentCard(ctx, card, width, height, portrait) {
  if (portrait) {
    drawImageCover(ctx, portrait, width, height);
  } else {
    drawEquipmentBackdrop(ctx, width, height);
  }

  drawEquipmentScrim(ctx, width, height);
  drawEquipmentFrame(ctx, width, height);

  const equipment = equipmentData(card);
  const x = EQ.margin;

  // Category line
  const rangeText = equipment.range > 0 ? ` · 攻击范围 ${equipment.range}` : '';
  const durabilityText = equipment.durability > 0 ? ` · 耐久 ${equipment.durability}` : '';
  const category = `装备牌 · ${equipment.className}${equipment.type ? ` · ${equipment.type}` : ''}${rangeText}${durabilityText}`;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(246,226,180,0.86)';
  const categorySize = fitTrackedSize(ctx, category, EQ.bodyWidth, 13.5, 10, FONT, 1.1);
  ctx.font = `${categorySize}px ${FONT}`;
  fillTracked(ctx, category, x, EQ.categoryY, 1.1);
  ctx.restore();

  // Title, brushed gold
  const name = equipment.name || '装备名称';
  const titleTracking = 5;
  const titleSize = fitTrackedSize(ctx, name, 340, EQ.titleSize, 22, BRUSH_FONT, titleTracking);
  ctx.save();
  ctx.font = `${titleSize}px ${BRUSH_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const titleGradient = ctx.createLinearGradient(0, EQ.titleY - titleSize * 0.6, 0, EQ.titleY + titleSize * 0.6);
  titleGradient.addColorStop(0, equipment.name ? '#f7e5b9' : 'rgba(247,229,185,0.36)');
  titleGradient.addColorStop(0.52, equipment.name ? '#e0b76e' : 'rgba(224,183,110,0.3)');
  titleGradient.addColorStop(1, equipment.name ? '#b8813c' : 'rgba(184,129,60,0.24)');
  ctx.strokeStyle = 'rgba(21,13,7,0.9)';
  strokeTracked(ctx, name, x, EQ.titleY, titleTracking, 5);
  ctx.fillStyle = titleGradient;
  fillTracked(ctx, name, x, EQ.titleY, titleTracking);
  ctx.restore();

  const titleWidth = (() => {
    ctx.save();
    ctx.font = `${titleSize}px ${BRUSH_FONT}`;
    const widthValue = trackedWidth(ctx, name, titleTracking);
    ctx.restore();
    return widthValue;
  })();
  const sealCharacter = equipment.seal || Array.from(equipment.type)[0] || '器';
  drawEquipmentSeal(ctx, x + titleWidth + 16, EQ.titleY - EQ.sealSize * 0.52, EQ.sealSize, sealCharacter);

  // Flavor line
  if (equipment.flavor) {
    ctx.save();
    ctx.font = `18px ${BRUSH_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(244,234,216,0.78)';
    fillTracked(ctx, equipment.flavor, x, EQ.flavorY, 1.8);
    ctx.restore();
  }

  drawEquipmentDivider(ctx, x, 500, EQ.dividerY);

  // Effect label
  ctx.save();
  ctx.font = `12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(201,158,92,0.92)';
  fillTracked(ctx, '装 备 效 果', x, EQ.labelY, 2.4);
  ctx.fillStyle = 'rgba(201,158,92,0.62)';
  ctx.fillRect(x - 10, EQ.labelY - 7, 2, 14);
  ctx.restore();

  // Effect body
  if (equipment.effect) {
    const metrics = equipmentEffectMetrics(ctx, equipment.effect);
    ctx.save();
    ctx.font = `${metrics.size}px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f4ead8';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    metrics.lines.forEach((line, index) => {
      const y = EQ.bodyY + index * metrics.lineHeight;
      ctx.strokeText(line, x, y);
      ctx.fillText(line, x, y);
    });
    ctx.restore();
  }

  // Footer mark
  const mark = equipment.number ? `${equipment.className} · ${equipment.number}` : 'CARD FORGE';
  ctx.save();
  ctx.font = `10px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(201,158,92,0.46)';
  ctx.fillText(mark, width - EQ.margin, height - 38);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Renderer                                                            */
/* ------------------------------------------------------------------ */

export function renderCard(canvas, card, { scale = 1 } = {}) {
  const data = card || {};
  const theme = THEMES[data.level] || THEMES.SR;
  const levelAssets = ASSETS[theme.key] || ASSETS.SR;
  const base = getTemplateAsset(levelAssets.background);
  const fullArt = isFullArt(data);
  const equipment = isEquipment(data);
  if (!base && !fullArt && !equipment) return false;

  const width = base?.naturalWidth || CARD_WIDTH;
  const height = base?.naturalHeight || CARD_HEIGHT;
  const pixelWidth = Math.max(1, Math.round(width * scale));
  const pixelHeight = Math.max(1, Math.round(height * scale));

  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const portrait = getPortrait(data.portrait);
  const portraitAsBackground = fullArt && portrait && data.portrait && portraitFillsCard(portrait);

  if (equipment) {
    renderEquipmentCard(ctx, data, width, height, portrait);
    return true;
  }

  if (fullArt) {
    if (portraitAsBackground) {
      drawImageCover(ctx, portrait, width, height);
    } else {
      drawFullArtBackground(ctx, theme, width, height);
    }
  } else {
    ctx.drawImage(base, 0, 0, width, height);
  }

  // Portrait is layered over the base exactly like the source tool.
  if (portrait && data.portrait && !portraitAsBackground) {
    const portraitWidth = width * clamp(Number(data.portraitScale) || 0.5, 0.1, 2);
    const ratio = portrait.naturalHeight / portrait.naturalWidth;
    const portraitHeight = portraitWidth * ratio;
    const position = data.portraitPosition || { x: 50, y: 50 };
    const x = (clamp(Number(position.x) || 50, 0, 100) / 100) * width - portraitWidth / 2;
    const y = (clamp(Number(position.y) || 50, 0, 100) / 100) * height - portraitHeight / 2;
    ctx.drawImage(portrait, x, y, portraitWidth, portraitHeight);
  }

  // The source tool paints the portrait after the baked-in card UI, which
  // hides the header and stat chips. Re-apply just those UI layers here so the
  // portrait sits between the background and the frame, not above the labels.
  // With no portrait we skip the overlays, keeping the blank template pixel-exact.
  if ((portrait && data.portrait) || fullArt) {
    const headerOverlay = getTemplateAsset(levelAssets.headerOverlay);
    const statsOverlay = getTemplateAsset(levelAssets.statsOverlay);
    if (!fullArt && portrait && data.portrait && headerOverlay) {
      ctx.drawImage(headerOverlay, 0, 0, width, height);
    }
    if (statsOverlay) ctx.drawImage(statsOverlay, 0, 0, width, height);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';

  const isSSR = data.level === 'SSR';
  const isUR = data.level === 'UR';

  // Coordinates for the ID/name and the first attribute value by rarity.
  let idX = 285;
  let idY = 122;
  let nameX = 220;
  let nameY = 183;
  let powerY = 448;
  if (isSSR) {
    idX = 335;
    idY = 125;
    nameY = 184;
    powerY = 449;
  } else if (isUR) {
    idX = 285;
    idY = 127;
    nameX = 215;
    nameY = 189;
    powerY = 450;
  }

  const skillIcon = getTemplateAsset(levelAssets.skillIcon);
  const uniqueIcon = getTemplateAsset(levelAssets.uniqueIcon);
  const skillBackground = getTemplateAsset(ASSETS.shared.skillBackground);
  const uniqueBackground = getTemplateAsset(ASSETS.shared.uniqueBackground);

  const skills = Array.isArray(data.skills) ? data.skills.slice(0, 2) : [];
  const ultimate = data.ultimate || null;
  const textLimit = descriptionTextLimit(data);

  // Skill block heights are measured exactly as the source tool does.
  const skillHeights = [];
  const skillMetrics = [];
  skills.forEach((skill) => {
    const description = String(skill?.description || '');
    if (description) {
      const metrics = measureDescription(ctx, description, width - 120, 30, textLimit);
      skillMetrics.push(metrics);
      skillHeights.push(48 + metrics.textHeight + 40);
    } else {
      skillMetrics.push(null);
      skillHeights.push(56);
    }
  });

  let ultimateHeight = 0;
  let ultimateMetrics = null;
  if (ultimate) {
    const description = String(ultimate.description || '');
    if (description) {
      ultimateMetrics = measureDescription(ctx, description, width - 120, 30, textLimit);
      ultimateHeight = 50 + ultimateMetrics.textHeight + 40;
    } else {
      ultimateHeight = 64;
    }
  }

  const totalHeight = skillHeights.reduce((sum, value) => sum + value, 0)
    + (skills.length > 0 && ultimate ? 35 : 0)
    + (skills.length > 1 ? 35 : 0)
    + ultimateHeight;

  let cursorY = height - 50 - totalHeight;
  const skillLayouts = [];
  skills.forEach((skill, index) => {
    const iconY = cursorY;
    const bgY = iconY + 48;
    skillLayouts.push({
      iconY,
      bgY,
      nameX: 642,
      nameY: iconY + 30,
      height: skillHeights[index],
      metrics: skillMetrics[index],
    });
    cursorY = iconY + skillHeights[index] + 35;
  });

  const ultimateTop = cursorY;

  // Skill panels, then icons.
  skills.forEach((skill, index) => {
    if (!skillMetrics[index] || !skillBackground) return;
    const layout = skillLayouts[index];
    ctx.drawImage(
      skillBackground,
      0,
      layout.bgY,
      width,
      skillHeights[index] - 48,
    );
  });
  if (ultimate && ultimateMetrics && uniqueBackground) {
    ctx.drawImage(
      uniqueBackground,
      0,
      ultimateTop + 50,
      width,
      ultimateMetrics.textHeight + 40,
    );
  }
  skills.forEach((skill, index) => {
    if (!skillIcon) return;
    ctx.drawImage(skillIcon, 650, skillLayouts[index].iconY, 153, 56);
  });
  if (ultimate && uniqueIcon) {
    ctx.drawImage(uniqueIcon, 60, ultimateTop, 177, 64);
  }

  if (fullArt) {
    // The full-art template deliberately omits the rarity badge, group and
    // white header strip; only the name and number remain.
    drawFullArtHeader(ctx, data, width);
  } else {
    // Group name at the old ID position; card number moves to the right.
    const groupName = data.group === '防御组' ? '防御组' : '进攻组';
    const groupOffsetX = data.level === 'SSR' ? 20 : data.level === 'UR' ? 35 : 8;
    drawCentred(
      ctx,
      groupName,
      idX + groupOffsetX,
      idY - 8,
      `${HEADER_GROUP_SIZE}px ${FONT}`,
      6,
    );
    if (data.number) {
      drawHeaderText(ctx, String(data.number), HEADER_NUMBER_X, idY + 4, HEADER_NUMBER_SIZE, 6);
    }
    if (data.name) {
      drawCentred(ctx, String(data.name), nameX, nameY, `italic 44px ${FONT}`, 6);
    }
  }

  // Life / combat / category.
  drawNumber(ctx, data.hp ?? 0, 265, powerY);
  drawNumber(ctx, data.atk ?? 0, 265, 535);

  if (data.category) {
    const category = String(data.category);
    const fontSize = category.length === 3 ? 23 : 30;
    drawCentred(ctx, category, 272, 620, `italic ${fontSize}px ${FONT}`, 4);
  }

  // Skill names and descriptions.
  skills.forEach((skill, index) => {
    const layout = skillLayouts[index];
    const type = skill.type === 'active' ? '(主动)' : '(被动)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = `italic 34px ${FONT}`;
    ctx.fillStyle = '#fff';
    strokeText(ctx, `${skill.name || ''}${type}`, layout.nameX, layout.nameY, 3);

    const metrics = layout.metrics;
    if (metrics) {
      ctx.font = `${metrics.fontSize}px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      const x = width / 2 - (width - 120) / 2;
      const firstY = layout.bgY + 20 + metrics.fontSize / 2;
      metrics.lines.forEach((line, lineIndex) => {
        strokeText(ctx, line, x, firstY + lineIndex * metrics.lineHeight, 2);
      });
    }
  });

  // Ultimate skill.
  if (ultimate) {
    const type = ultimate.type === 'active' ? '(主动)' : '(被动)';
    ctx.save();
    ctx.font = `37px ${FONT}`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.translate(60 + 177 + 8, ultimateTop + 35);
    ctx.transform(1, 0, Math.tan((10 * Math.PI) / 180), 1, 0, 0);
    strokeText(ctx, `${ultimate.name || ''}${type}`, 0, 0, 3);
    ctx.restore();

    if (ultimateMetrics) {
      ctx.font = `${ultimateMetrics.fontSize}px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const x = width / 2 - (width - 120) / 2;
      const firstY = ultimateTop + 50 + 20 + ultimateMetrics.fontSize / 2;
      ultimateMetrics.lines.forEach((line, lineIndex) => {
        strokeText(ctx, line, x, firstY + lineIndex * ultimateMetrics.lineHeight, 2);
      });
    }
  }

  return true;
}

/* ------------------------------------------------------------------ */
/* Self-contained SVG export: embedded artwork, editable vector text   */
/* ------------------------------------------------------------------ */

const svgAssetCache = new Map();
let svgFontCache = null;

function svgEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function imageToPngDataUrl(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || 1;
  canvas.height = image.naturalHeight || 1;
  canvas.getContext('2d').drawImage(image, 0, 0);
  return canvas.toDataURL('image/png');
}

async function pngDataUrlForAsset(src) {
  if (!src) return '';
  if (svgAssetCache.has(src)) return svgAssetCache.get(src);
  let image = getTemplateAsset(src);
  if (!image) image = await loadImageElement(src);
  const dataUrl = imageToPngDataUrl(image);
  svgAssetCache.set(src, dataUrl);
  return dataUrl;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function loadSvgFonts() {
  if (svgFontCache) return svgFontCache;
  const [primaryResponse, numberResponse, brushResponse] = await Promise.all([
    fetch(FONT_ASSETS.primary),
    fetch(FONT_ASSETS.numbers),
    fetch(FONT_ASSETS.brush),
  ]);
  if (!primaryResponse.ok || !numberResponse.ok || !brushResponse.ok) throw new Error('font fetch failed');
  const [primaryBytes, numberBytes, brushBytes] = await Promise.all([
    primaryResponse.arrayBuffer().then((buffer) => new Uint8Array(buffer)),
    numberResponse.arrayBuffer().then((buffer) => new Uint8Array(buffer)),
    brushResponse.arrayBuffer().then((buffer) => new Uint8Array(buffer)),
  ]);
  svgFontCache = {
    primary: `data:font/ttf;base64,${bytesToBase64(primaryBytes)}`,
    numbers: `data:font/otf;base64,${bytesToBase64(numberBytes)}`,
    brush: `data:font/ttf;base64,${bytesToBase64(brushBytes)}`,
  };
  return svgFontCache;
}

function svgImage(dataUrl, x, y, width, height) {
  if (!dataUrl) return '';
  return `<image href="${dataUrl}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none"/>`;
}

function svgImageCover(dataUrl, x, y, width, height) {
  if (!dataUrl) return '';
  return `<image href="${dataUrl}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`;
}

function svgText(content, {
  x,
  y,
  size,
  font = 'CardFont1',
  italic = false,
  anchor = 'start',
  stroke = 0,
  transform = '',
  fill = '#fff',
  fillOpacity = 1,
  letterSpacing = 0,
}) {
  if (!content) return '';
  const attrs = [
    `x="${x}"`,
    `y="${y}"`,
    `font-family="${font}"`,
    `font-size="${size}"`,
    `fill="${fill}"`,
    ...(fillOpacity !== 1 ? [`fill-opacity="${fillOpacity}"`] : []),
    `text-anchor="${anchor}"`,
    'dominant-baseline="central"',
    'stroke="#000"',
    `stroke-width="${stroke * 2}"`,
    'stroke-linejoin="round"',
    'paint-order="stroke"',
  ];
  if (italic) attrs.push('font-style="italic"');
  if (letterSpacing) attrs.push(`letter-spacing="${letterSpacing}"`);
  if (transform) attrs.push(`transform="${transform}"`);
  return `<text ${attrs.join(' ')}>${svgEscape(content)}</text>`;
}

async function buildEquipmentSvg(data) {
  await loadCardFonts();
  const fonts = await loadSvgFonts();
  const width = CARD_WIDTH;
  const height = CARD_HEIGHT;
  const equipment = equipmentData(data);
  const portrait = data.portrait
    ? await preloadPortrait(data.portrait).catch(() => null)
    : null;
  const portraitData = portrait ? imageToPngDataUrl(portrait) : '';

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = width;
  measureCanvas.height = height;
  const measure = measureCanvas.getContext('2d');

  const name = equipment.name || '装备名称';
  const titleTracking = 5;
  const titleSize = fitTrackedSize(measure, name, 340, EQ.titleSize, 22, BRUSH_FONT, titleTracking);
  measure.font = `${titleSize}px ${BRUSH_FONT}`;
  const titleWidth = trackedWidth(measure, name, titleTracking);

  const rangeText = equipment.range > 0 ? ` · 攻击范围 ${equipment.range}` : '';
  const durabilityText = equipment.durability > 0 ? ` · 耐久 ${equipment.durability}` : '';
  const category = `装备牌 · ${equipment.className}${equipment.type ? ` · ${equipment.type}` : ''}${rangeText}${durabilityText}`;
  const categorySize = fitTrackedSize(measure, category, EQ.bodyWidth, 13.5, 10, FONT, 1.1);

  const titleFill = equipment.name ? 'url(#eq-title)' : 'rgba(247,229,185,0.32)';
  const sealCharacter = equipment.seal || Array.from(equipment.type)[0] || '器';

  const parts = [];
  parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  parts.push(`<title>${svgEscape(name)} · 装备卡 · 卡牌工坊</title>`);
  parts.push('<defs>');
  parts.push('<style>');
  parts.push(`@font-face{font-family:CardFont1;src:url("${fonts.primary}") format("truetype");font-style:normal;font-weight:normal;}`);
  parts.push(`@font-face{font-family:CardNumber;src:url("${fonts.numbers}") format("opentype");font-style:normal;font-weight:normal;}`);
  parts.push(`@font-face{font-family:CardBrush;src:url("${fonts.brush}") format("truetype");font-style:normal;font-weight:normal;}`);
  parts.push('</style>');
  parts.push('<linearGradient id="eq-title" x1="0" y1="70" x2="0" y2="145" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f7e5b9"/><stop offset="0.52" stop-color="#e0b76e"/><stop offset="1" stop-color="#b8813c"/></linearGradient>');
  parts.push('<linearGradient id="eq-scrim" x1="0" y1="0" x2="0" y2="425" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#0a0807" stop-opacity="0.965"/><stop offset="0.44" stop-color="#0a0807" stop-opacity="0.82"/><stop offset="0.72" stop-color="#0a0807" stop-opacity="0.42"/><stop offset="1" stop-color="#0a0807" stop-opacity="0"/></linearGradient>');
  parts.push('<linearGradient id="eq-left" x1="0" y1="0" x2="655" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#080706" stop-opacity="0.2"/><stop offset="0.72" stop-color="#080706" stop-opacity="0.09"/><stop offset="1" stop-color="#080706" stop-opacity="0"/></linearGradient>');
  parts.push('<radialGradient id="eq-glow" cx="52%" cy="50%" r="58%"><stop offset="0" stop-color="#c99e5c" stop-opacity="0.16"/><stop offset="0.5" stop-color="#c99e5c" stop-opacity="0.05"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>');
  parts.push('<linearGradient id="eq-line" x1="54" y1="0" x2="500" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#e8c07a" stop-opacity="0.82"/><stop offset="0.7" stop-color="#c99e5c" stop-opacity="0.38"/><stop offset="1" stop-color="#c99e5c" stop-opacity="0"/></linearGradient>');
  parts.push('</defs>');

  if (portraitData) {
    parts.push(svgImageCover(portraitData, 0, 0, width, height));
  } else {
    parts.push(`<rect width="${width}" height="${height}" fill="#0c0a08"/>`);
    parts.push(`<rect width="${width}" height="${height}" fill="url(#eq-glow)"/>`);
    parts.push(`<text x="${width / 2}" y="${height * 0.58}" font-family="CardBrush" font-size="${Math.round(width * 0.34)}" fill="#c99e5c" fill-opacity="0.055" text-anchor="middle" dominant-baseline="central">器</text>`);
  }

  parts.push(`<rect width="${width}" height="${height * 0.36}" fill="url(#eq-scrim)"/>`);
  parts.push(`<rect width="${width * 0.74}" height="${height * 0.36}" fill="url(#eq-left)"/>`);

  // Frame
  const f = EQ.frame;
  parts.push(`<rect x="${f}" y="${f}" width="${width - f * 2}" height="${height - f * 2}" fill="none" stroke="#c99e5c" stroke-opacity="0.34" stroke-width="1.4"/>`);
  const corner = (x, y, sx, sy) => `<path d="M${x} ${y + sy * 54} L${x} ${y} L${x + sx * 54} ${y}" fill="none" stroke="#e8c07a" stroke-opacity="0.62" stroke-width="2.4"/>`;
  parts.push(corner(f, f, 1, 1));
  parts.push(corner(width - f, f, -1, 1));
  parts.push(corner(f, height - f, 1, -1));
  parts.push(corner(width - f, height - f, -1, -1));

  // Category / title
  parts.push(svgText(category, {
    x: EQ.margin,
    y: EQ.categoryY,
    size: categorySize,
    font: 'CardFont1',
    fill: '#f6e2b4',
    fillOpacity: 0.86,
    stroke: 0.35,
    letterSpacing: 1.1,
  }));
  parts.push(svgText(name, {
    x: EQ.margin,
    y: EQ.titleY,
    size: titleSize,
    font: 'CardBrush',
    fill: titleFill,
    stroke: 2.2,
    letterSpacing: titleTracking,
  }));

  // Seal
  const sealX = EQ.margin + titleWidth + 16;
  const sealY = EQ.titleY - EQ.sealSize * 0.52;
  if (sealCharacter) {
    parts.push(`<rect x="${sealX}" y="${sealY}" width="${EQ.sealSize}" height="${EQ.sealSize}" fill="#9e2e22" fill-opacity="0.96" stroke="#52140f" stroke-width="2"/>`);
    parts.push(`<rect x="${sealX + 3}" y="${sealY + 3}" width="${EQ.sealSize - 6}" height="${EQ.sealSize - 6}" fill="none" stroke="#f7d6c2" stroke-opacity="0.34"/>`);
    parts.push(`<text x="${sealX + EQ.sealSize / 2}" y="${sealY + EQ.sealSize / 2 + 1}" font-family="CardFont1" font-size="${Math.round(EQ.sealSize * 0.56)}" fill="#f8ead8" text-anchor="middle" dominant-baseline="central">${svgEscape(sealCharacter)}</text>`);
  }

  // Flavor
  if (equipment.flavor) {
    parts.push(svgText(equipment.flavor, {
      x: EQ.margin,
      y: EQ.flavorY,
      size: 18,
      font: 'CardBrush',
      fill: '#f4ead8',
      fillOpacity: 0.78,
      stroke: 0.4,
      letterSpacing: 1.8,
    }));
  }

  // Divider
  parts.push(`<line x1="${EQ.margin}" y1="${EQ.dividerY}" x2="500" y2="${EQ.dividerY}" stroke="url(#eq-line)" stroke-width="1.4"/>`);
  parts.push(`<path d="M${EQ.margin} ${EQ.dividerY - 4} L${EQ.margin + 4} ${EQ.dividerY} L${EQ.margin} ${EQ.dividerY + 4} L${EQ.margin - 4} ${EQ.dividerY} Z" fill="#f6e2b4" fill-opacity="0.9"/>`);

  // Effect label
  parts.push(`<rect x="${EQ.margin - 10}" y="${EQ.labelY - 7}" width="2" height="14" fill="#c99e5c" fill-opacity="0.62"/>`);
  parts.push(svgText('装 备 效 果', {
    x: EQ.margin,
    y: EQ.labelY,
    size: 12,
    font: 'CardFont1',
    fill: '#c99e5c',
    fillOpacity: 0.92,
    letterSpacing: 2.4,
  }));

  // Effect body
  if (equipment.effect) {
    const metrics = equipmentEffectMetrics(measure, equipment.effect);
    metrics.lines.forEach((line, index) => {
      parts.push(svgText(line, {
        x: EQ.margin,
        y: EQ.bodyY + index * metrics.lineHeight,
        size: metrics.size,
        font: 'CardFont1',
        fill: '#f4ead8',
        stroke: 1.2,
      }));
    });
  }

  // Footer
  const mark = equipment.number ? `${equipment.className} · ${equipment.number}` : 'CARD FORGE';
  parts.push(svgText(mark, {
    x: width - EQ.margin,
    y: height - 38,
    size: 10,
    font: 'CardFont1',
    fill: '#c99e5c',
    fillOpacity: 0.46,
    anchor: 'end',
  }));

  parts.push('</svg>');
  return parts.join('\n');
}

export async function buildCardSvg(card) {
  const data = card || {};
  if (isEquipment(data)) return buildEquipmentSvg(data);
  await Promise.all([loadTemplateAssets(), loadCardFonts()]);
  const theme = THEMES[data.level] || THEMES.SR;
  const levelAssets = ASSETS[theme.key] || ASSETS.SR;
  const fullArt = isFullArt(data);
  const width = CARD_WIDTH;
  const height = CARD_HEIGHT;
  const [fonts, background, headerOverlay, statsOverlay, skillIcon, uniqueIcon, skillBackground, uniqueBackground] =
    await Promise.all([
      loadSvgFonts(),
      pngDataUrlForAsset(levelAssets.background),
      pngDataUrlForAsset(levelAssets.headerOverlay),
      pngDataUrlForAsset(levelAssets.statsOverlay),
      pngDataUrlForAsset(levelAssets.skillIcon),
      pngDataUrlForAsset(levelAssets.uniqueIcon),
      pngDataUrlForAsset(ASSETS.shared.skillBackground),
      pngDataUrlForAsset(ASSETS.shared.uniqueBackground),
    ]);

  let portraitData = '';
  let portrait = null;
  if (data.portrait) {
    portrait = await preloadPortrait(data.portrait).catch(() => null);
    if (portrait) portraitData = imageToPngDataUrl(portrait);
  }
  const portraitAsBackground = fullArt && portrait && portraitFillsCard(portrait);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';

  const isSSR = data.level === 'SSR';
  const isUR = data.level === 'UR';
  let idX = 285;
  let idY = 122;
  let nameX = 220;
  let nameY = 183;
  let powerY = 448;
  if (isSSR) {
    idX = 335;
    idY = 125;
    nameY = 184;
    powerY = 449;
  } else if (isUR) {
    idX = 285;
    idY = 127;
    nameX = 215;
    nameY = 189;
    powerY = 450;
  }

  const skills = Array.isArray(data.skills) ? data.skills.slice(0, 2) : [];
  const ultimate = data.ultimate || null;
  const textLimit = descriptionTextLimit(data);
  const skillMetrics = [];
  const skillHeights = [];
  skills.forEach((skill) => {
    const description = String(skill?.description || '');
    if (description) {
      const metrics = measureDescription(ctx, description, width - 120, 30, textLimit);
      skillMetrics.push(metrics);
      skillHeights.push(48 + metrics.textHeight + 40);
    } else {
      skillMetrics.push(null);
      skillHeights.push(56);
    }
  });

  let ultimateMetrics = null;
  let ultimateHeight = 0;
  if (ultimate) {
    const description = String(ultimate.description || '');
    if (description) {
      ultimateMetrics = measureDescription(ctx, description, width - 120, 30, textLimit);
      ultimateHeight = 50 + ultimateMetrics.textHeight + 40;
    } else {
      ultimateHeight = 64;
    }
  }

  const totalHeight = skillHeights.reduce((sum, value) => sum + value, 0)
    + (skills.length > 0 && ultimate ? 35 : 0)
    + (skills.length > 1 ? 35 : 0)
    + ultimateHeight;

  let cursorY = height - 50 - totalHeight;
  const skillLayouts = [];
  skills.forEach((skill, index) => {
    const iconY = cursorY;
    skillLayouts.push({
      iconY,
      bgY: iconY + 48,
      nameX: 642,
      nameY: iconY + 30,
      height: skillHeights[index],
      metrics: skillMetrics[index],
    });
    cursorY = iconY + skillHeights[index] + 35;
  });
  const ultimateTop = cursorY;

  const parts = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  parts.push(`<title>${svgEscape(data.name || '卡牌')} · 卡牌工坊</title>`);
  parts.push('<defs><style>');
  parts.push(`@font-face{font-family:CardFont1;src:url("${fonts.primary}") format("truetype");font-style:normal;font-weight:normal;}`);
  parts.push(`@font-face{font-family:CardFontNumber;src:url("${fonts.numbers}") format("opentype");font-style:normal;font-weight:normal;}`);
  parts.push('</style>');
  parts.push(`<linearGradient id="fullart-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${theme.deep}"/><stop offset="0.4" stop-color="#0a0a12"/><stop offset="0.72" stop-color="#07080d"/><stop offset="1" stop-color="${theme.deep}"/></linearGradient>`);
  parts.push(`<radialGradient id="fullart-glow" cx="50%" cy="36%" r="72%"><stop offset="0" stop-color="${theme.glow}" stop-opacity="0.6"/><stop offset="0.45" stop-color="${theme.glow}" stop-opacity="0.18"/><stop offset="1" stop-color="${theme.glow}" stop-opacity="0"/></radialGradient>`);
  parts.push('</defs>');

  if (fullArt) {
    if (portraitAsBackground) {
      parts.push(svgImageCover(portraitData, 0, 0, width, height));
    } else {
      parts.push(`<rect width="${width}" height="${height}" fill="url(#fullart-bg)"/>`);
      parts.push(`<rect width="${width}" height="${height}" fill="url(#fullart-glow)"/>`);
    }
  } else {
    parts.push(svgImage(background, 0, 0, width, height));
  }

  if (portrait && portraitData) {
    if (!portraitAsBackground) {
      const portraitWidth = width * clamp(Number(data.portraitScale) || 0.5, 0.1, 2);
      const ratio = portrait.naturalHeight / portrait.naturalWidth;
      const portraitHeight = portraitWidth * ratio;
      const position = data.portraitPosition || { x: 50, y: 50 };
      const x = (clamp(Number(position.x) || 50, 0, 100) / 100) * width - portraitWidth / 2;
      const y = (clamp(Number(position.y) || 50, 0, 100) / 100) * height - portraitHeight / 2;
      parts.push(svgImage(portraitData, x, y, portraitWidth, portraitHeight));
    }
    if (!fullArt) parts.push(svgImage(headerOverlay, 0, 0, width, height));
  }
  if ((portrait && portraitData) || fullArt) {
    parts.push(svgImage(statsOverlay, 0, 0, width, height));
  }

  skills.forEach((skill, index) => {
    if (skillMetrics[index] && skillBackground) {
      const layout = skillLayouts[index];
      parts.push(svgImage(skillBackground, 0, layout.bgY, width, skillHeights[index] - 48));
    }
  });
  if (ultimate && ultimateMetrics && uniqueBackground) {
    parts.push(svgImage(uniqueBackground, 0, ultimateTop + 50, width, ultimateMetrics.textHeight + 40));
  }
  skills.forEach((skill, index) => {
    parts.push(svgImage(skillIcon, 650, skillLayouts[index].iconY, 153, 56));
  });
  if (ultimate) parts.push(svgImage(uniqueIcon, 60, ultimateTop, 177, 64));

  if (fullArt) {
    const number = String(data.number || '');
    const name = String(data.name || '');
    if (number) {
      parts.push(`<g transform="translate(${width - FULLART_NUMBER_RIGHT} ${FULLART_HEADER_Y}) skewX(${HEADER_SKEW})">${svgText(number, {
        x: 0, y: 0, size: HEADER_NUMBER_SIZE, italic: true, anchor: 'end', stroke: 6,
      })}</g>`);
    }
    if (name) {
      ctx.font = `italic ${HEADER_NUMBER_SIZE}px ${FONT}`;
      const numberWidth = number ? ctx.measureText(number).width : 0;
      const maxNameWidth = width - FULLART_NUMBER_RIGHT - numberWidth - FULLART_NAME_X - 34;
      const size = fitHeaderText(ctx, name, maxNameWidth, 44, 24, false);
      parts.push(svgText(name, {
        x: FULLART_NAME_X, y: FULLART_HEADER_Y, size, italic: false, anchor: 'start', stroke: 6,
      }));
    }
  } else {
    const groupName = data.group === '防御组' ? '防御组' : '进攻组';
    const groupOffsetX = data.level === 'SSR' ? 20 : data.level === 'UR' ? 35 : 8;
    parts.push(svgText(groupName, {
      x: idX + groupOffsetX, y: idY - 8, size: HEADER_GROUP_SIZE, italic: false, anchor: 'middle', stroke: 6,
    }));
    if (data.number) {
      parts.push(`<g transform="translate(${HEADER_NUMBER_X} ${idY + 4}) skewX(${HEADER_SKEW})">${svgText(String(data.number), {
        x: 0, y: 0, size: HEADER_NUMBER_SIZE, italic: true, anchor: 'middle', stroke: 6,
      })}</g>`);
    }
    if (data.name) {
      parts.push(svgText(String(data.name), {
        x: nameX, y: nameY, size: 44, italic: true, anchor: 'middle', stroke: 6,
      }));
    }
  }

  parts.push(`<g transform="translate(265 ${powerY}) skewX(-10)">${svgText(String(data.hp ?? 0), {
    x: 0, y: 0, size: 57, font: 'CardFontNumber', anchor: 'middle', stroke: 4,
  })}</g>`);
  parts.push(`<g transform="translate(265 535) skewX(-10)">${svgText(String(data.atk ?? 0), {
    x: 0, y: 0, size: 57, font: 'CardFontNumber', anchor: 'middle', stroke: 4,
  })}</g>`);

  if (data.category) {
    const category = String(data.category);
    const size = category.length === 3 ? 23 : 30;
    parts.push(svgText(category, { x: 272, y: 620, size, italic: true, anchor: 'middle', stroke: 4 }));
  }

  skills.forEach((skill, index) => {
    const layout = skillLayouts[index];
    const type = skill.type === 'active' ? '(主动)' : '(被动)';
    parts.push(svgText(`${skill.name || ''}${type}`, {
      x: layout.nameX, y: layout.nameY, size: 34, italic: true, anchor: 'end', stroke: 3,
    }));
    if (layout.metrics) {
      const x = 60;
      layout.metrics.lines.forEach((line, lineIndex) => {
        parts.push(svgText(line, {
          x,
          y: layout.bgY + 20 + layout.metrics.fontSize / 2 + lineIndex * layout.metrics.lineHeight,
          size: layout.metrics.fontSize,
          anchor: 'start',
          stroke: 2,
        }));
      });
    }
  });

  if (ultimate) {
    const type = ultimate.type === 'active' ? '(主动)' : '(被动)';
    parts.push(`<g transform="translate(245 ${ultimateTop + 35}) skewX(10)">${svgText(`${ultimate.name || ''}${type}`, {
      x: 0, y: 0, size: 37, anchor: 'start', stroke: 3,
    })}</g>`);
    if (ultimateMetrics) {
      ultimateMetrics.lines.forEach((line, lineIndex) => {
        parts.push(svgText(line, {
          x: 60,
          y: ultimateTop + 50 + 20 + ultimateMetrics.fontSize / 2 + lineIndex * ultimateMetrics.lineHeight,
          size: ultimateMetrics.fontSize,
          anchor: 'start',
          stroke: 2,
        }));
      });
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export async function renderThumbnail(card, width = 300) {
  await Promise.all([loadTemplateAssets(), loadCardFonts()]);
  if (card.portrait) await preloadPortrait(card.portrait).catch(() => null);
  const height = Math.round((width * CARD_HEIGHT) / CARD_WIDTH);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  renderCard(canvas, card, { scale: width / CARD_WIDTH });
  return canvas.toDataURL('image/jpeg', 0.84);
}
