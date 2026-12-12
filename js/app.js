/* Card Forge application shell and editor logic. */

import {
  $,
  $$,
  clamp,
  uid,
  debounce,
  rafThrottle,
  escapeHTML,
  sanitizeFilename,
  formatRelativeTime,
  formatClock,
  loadImage,
  toBlob,
  downloadBlob,
  isMobileViewport,
  isStandalone,
} from './utils.js';
import {
  renderCard,
  buildCardSvg,
  preloadPortrait,
  isPortraitCached,
  renderThumbnail,
  invalidatePortrait,
  loadTemplateAssets,
  loadCardFonts,
  CARD_SIZE,
  THEMES,
} from './render.js';
import * as db from './db.js';

const CARD_W = CARD_SIZE.width;
const CARD_H = CARD_SIZE.height;
const PREVIEW_SCALE = 1;
const SKILL_LIMIT = 2;
const DESCRIPTION_WARN_LENGTH = 86;
const DESCRIPTION_LIMIT = 400;
const LIBRARY_NAME_LIMIT = 24;
const CARD_RENDER_VERSION = 5;
const EQUIPMENT_CLASSES = ['武器', '防具', '坐骑', '宝物'];

const EXPORT_FORMATS = {
  png: {
    key: 'png',
    label: 'PNG',
    ext: 'png',
    mime: 'image/png',
    quality: 1,
    note: '无损格式，适合打印、收藏和继续编辑。',
  },
  jpeg: {
    key: 'jpeg',
    label: 'JPEG',
    ext: 'jpg',
    mime: 'image/jpeg',
    quality: 0.94,
    note: '体积更小，适合聊天分享；不支持透明背景。',
  },
  webp: {
    key: 'webp',
    label: 'WebP',
    ext: 'webp',
    mime: 'image/webp',
    quality: 0.95,
    note: '体积小、画质高，支持透明背景。',
  },
  svg: {
    key: 'svg',
    label: 'SVG',
    ext: 'svg',
    mime: 'image/svg+xml',
    quality: 1,
    note: '文字为矢量可编辑；原站底图、徽记和立绘以嵌入位图保留，字体已内嵌。',
  },
};

const previewCanvas = $('#cardCanvas');
const cardStage = $('#cardStage');
const portraitHint = $('#portraitHint');
const saveLine = $('.save-line');
const saveStatus = $('#saveStatus');
const savedTime = $('#savedTime');
const portraitInput = $('#portraitInput');
const portraitDrop = $('#portraitDrop');
const portraitEmpty = $('#portraitEmpty');
const portraitPreview = $('#portraitPreview');
const portraitThumb = $('#portraitThumb');
const portraitControls = $('#portraitControls');
const portraitZoom = $('#portraitZoom');
const portraitZoomValue = $('#portraitZoomValue');

const state = {
  card: null,
  saving: false,
  saveError: false,
  lastSavedAt: null,
  storageAvailable: true,
  storageWarned: false,
  preloadedPortrait: null,
  portraitLoading: null,
  exportOriginal: null,
  exportThumb: null,
  exportFormat: 'png',
  exportBusy: false,
  modalStack: [],
  modalFocusStack: [],
  confirmCallback: null,
  installPrompt: null,
  libraries: [],
  libraryCards: [],
  activeLibraryId: 'all',
  libraryQuery: '',
  libraryGroupFilter: 'all',
  libraryLevelFilter: 'all',
  cardIndexCache: null,
  cardIndexPromise: null,
  cardNavList: [],
  cardNavPosition: -1,
  cardNavBusy: false,
  cardNavToken: 0,
  editingLibraryId: null,
  libraryEditorMode: 'create',
  pendingMoveCardId: null,
  movingCardId: null,
  libraryExporting: false,
};

const gesture = {
  pointers: new Map(),
  dragging: false,
  startPoint: null,
  startPosition: null,
  pinchStartDistance: 0,
  pinchStartScale: 1,
  moved: false,
};

let renderQueued = false;
let hintTimer = null;

/* ------------------------------------------------------------------ */
/* Data helpers                                                        */
/* ------------------------------------------------------------------ */

function inferCardGroup(raw = {}) {
  if (raw.group === '进攻组' || raw.group === '防御组') return raw.group;
  if (raw.sourceGroup === '进攻组' || raw.sourceGroup === '防御组') return raw.sourceGroup;
  return String(raw.id || '').startsWith('bengkai-SH-') ? '防御组' : '进攻组';
}

function normalizeSkill(raw = {}) {
  return {
    id: raw.id || uid(),
    name: String(raw.name || '').slice(0, 14),
    type: raw.type === 'passive' ? 'passive' : 'active',
    description: String(raw.description || '').slice(0, DESCRIPTION_LIMIT),
  };
}

function normalizeEquipment(raw = {}) {
  return {
    name: String(raw.name || '').slice(0, 16),
    number: String(raw.number || '').slice(0, 14),
    className: EQUIPMENT_CLASSES.includes(raw.className) ? raw.className : '武器',
    type: String(raw.type || '').slice(0, 4),
    range: clamp(Number.isFinite(Number(raw.range)) ? Number(raw.range) : 3, 0, 9),
    durability: clamp(Number.isFinite(Number(raw.durability)) ? Number(raw.durability) : 2, 0, 9),
    flavor: String(raw.flavor || '').slice(0, 24),
    effect: String(raw.effect || '').slice(0, 160),
    seal: String(raw.seal || '').slice(0, 1),
  };
}

function isEquipmentCard(card) {
  return card?.template === 'equipment';
}

function equipmentOf(card) {
  return card?.equipment && typeof card.equipment === 'object'
    ? card.equipment
    : normalizeEquipment();
}

function cardDisplayName(card) {
  if (isEquipmentCard(card)) return equipmentOf(card).name || '未命名装备';
  return card?.name || '未命名角色';
}

function cardDisplayNumber(card) {
  if (isEquipmentCard(card)) return equipmentOf(card).number || '';
  return card?.number || '';
}

function cardDisplayCategory(card) {
  if (isEquipmentCard(card)) {
    const equipment = equipmentOf(card);
    return [equipment.className, equipment.type].filter(Boolean).join(' · ') || '未分类';
  }
  return card?.category || '未分类';
}

function normalizeCard(raw = {}) {
  const now = Date.now();
  const level = THEMES[raw.level] ? raw.level : 'SR';
  const position = raw.portraitPosition || {};
  const template = raw.template === 'fullart'
    ? 'fullart'
    : raw.template === 'equipment'
      ? 'equipment'
      : 'classic';
  const equipment = normalizeEquipment(raw.equipment || {});
  if (template === 'equipment') {
    // Migrate cards created before the dedicated equipment fields existed.
    if (!equipment.name && raw.name) equipment.name = String(raw.name).slice(0, 16);
    if (!equipment.number && raw.number) equipment.number = String(raw.number).slice(0, 14);
    if (!equipment.type && raw.category) equipment.type = String(raw.category).slice(0, 4);
  }
  return {
    id: raw.id || uid(),
    name: String(raw.name || '').slice(0, 16),
    number: String(raw.number || '').slice(0, 14),
    level,
    template,
    group: template === 'equipment' ? equipment.className : inferCardGroup(raw),
    category: String(raw.category || '').slice(0, 4),
    hp: clamp(Number.isFinite(Number(raw.hp)) ? Number(raw.hp) : 0, 0, 9),
    atk: clamp(Number.isFinite(Number(raw.atk)) ? Number(raw.atk) : 0, 0, 9),
    skills: Array.isArray(raw.skills) ? raw.skills.slice(0, SKILL_LIMIT).map(normalizeSkill) : [],
    ultimate: raw.ultimate ? normalizeSkill(raw.ultimate) : null,
    equipment,
    libraryId: raw.libraryId ? String(raw.libraryId) : null,
    portrait: typeof raw.portrait === 'string' && raw.portrait ? raw.portrait : null,
    portraitPosition: {
      x: clamp(Number.isFinite(Number(position.x)) ? Number(position.x) : 50, 0, 100),
      y: clamp(Number.isFinite(Number(position.y)) ? Number(position.y) : 50, 0, 100),
    },
    portraitScale: clamp(Number(raw.portraitScale) || 0.5, 0.1, 2),
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    thumb: typeof raw.thumb === 'string' ? raw.thumb : null,
    thumbUpdatedAt: Number(raw.thumbUpdatedAt) || 0,
  };
}

function createBlankCard(libraryId = null) {
  return normalizeCard({
    id: uid(),
    name: '',
    number: '',
    level: 'SR',
    group: '进攻组',
    category: '',
    hp: 0,
    atk: 0,
    skills: [],
    ultimate: null,
    equipment: normalizeEquipment({ className: '武器', type: '剑', range: 3, durability: 2, seal: '剑' }),
    libraryId: libraryId || defaultLibraryId(),
    portrait: null,
    portraitPosition: { x: 50, y: 50 },
    portraitScale: 0.5,
  });
}

function cloneCard(card) {
  return normalizeCard(JSON.parse(JSON.stringify(card)));
}

function libraryById(id) {
  return state.libraries.find((library) => library.id === id) || null;
}

function defaultLibrary() {
  return state.libraries[0] || null;
}

function defaultLibraryId() {
  return defaultLibrary()?.id || null;
}

function activeLibrary() {
  return libraryById(state.activeLibraryId);
}

function newCardLibraryId() {
  return activeLibrary()?.id || defaultLibraryId();
}

function ensureCardLibrary(card) {
  if (!card || !state.libraries.length) return false;
  if (card.libraryId && libraryById(card.libraryId)) return false;
  card.libraryId = defaultLibraryId();
  return true;
}

async function initializeLibraries() {
  let libraries = await db.getAllLibraries();
  let cards = await db.getAllCards();

  if (!libraries.length) {
    const allImported = cards.length > 0
      && cards.every((card) => String(card.id).startsWith('bengkai-'));
    const now = Date.now();
    const library = {
      id: uid(),
      name: allImported ? '崩坏' : '默认库',
      createdAt: now,
      updatedAt: now,
    };
    await db.saveLibrary(library);
    libraries = [library];
  }

  const fallback = libraries[0];
  for (const card of cards) {
    let changed = false;
    if (!card.libraryId || !libraries.some((library) => library.id === card.libraryId)) {
      card.libraryId = fallback.id;
      changed = true;
    }
    if (card.template === 'equipment') {
      const className = EQUIPMENT_CLASSES.includes(card.group)
        ? card.group
        : EQUIPMENT_CLASSES.includes(card.equipment?.className)
          ? card.equipment.className
          : '武器';
      if (card.group !== className) {
        card.group = className;
        changed = true;
      }
    } else if (card.group !== '进攻组' && card.group !== '防御组') {
      card.group = inferCardGroup(card);
      changed = true;
    }
    if (changed) await db.saveCard(card);
  }

  // Repaint stored thumbnails when the card template changes.
  const renderVersion = Number(await db.getMeta('cardRenderVersion')) || 0;
  if (renderVersion !== CARD_RENDER_VERSION) {
    for (const card of cards) {
      card.thumbUpdatedAt = 0;
      await db.saveCard(card);
    }
    await db.setMeta('cardRenderVersion', CARD_RENDER_VERSION);
  }

  state.libraries = libraries;
  let storedActive = null;
  try {
    storedActive = await db.getMeta('activeLibraryId');
  } catch (error) {
    console.error(error);
  }
  state.activeLibraryId = storedActive === 'all'
    || libraries.some((library) => library.id === storedActive)
    ? storedActive
    : 'all';
}

function meaningfulSkill(skill) {
  return Boolean(skill && (String(skill.name || '').trim() || String(skill.description || '').trim()));
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function renderPreviewNow() {
  if (!state.card) return;
  renderCard(previewCanvas, state.card, { scale: PREVIEW_SCALE });
  if (cardStage) {
    cardStage.dataset.level = state.card.level;
    cardStage.dataset.template = state.card.template === 'fullart'
      ? 'fullart'
      : state.card.template === 'equipment'
        ? 'equipment'
        : 'classic';
  }
}

const queueRender = rafThrottle(renderPreviewNow);

function ensurePortraitLoaded() {
  if (!state.card || !state.card.portrait) return;
  const source = state.card.portrait;
  if (isPortraitCached(source)) {
    state.preloadedPortrait = source;
    state.portraitLoading = null;
    return;
  }
  if (state.portraitLoading === source) return;
  state.portraitLoading = source;
  preloadPortrait(source)
    .then(() => {
      state.preloadedPortrait = source;
      state.portraitLoading = null;
      queueRender();
    })
    .catch(() => {
      if (state.card && state.card.portrait === source) {
        state.preloadedPortrait = null;
        state.portraitLoading = null;
        showToast('立绘读取失败，请换一张图片试试', 'error');
      }
    });
}

function invalidateExport() {
  state.exportOriginal = null;
  state.exportThumb = null;
}

function markChanged({ render = true, save = true } = {}) {
  if (!state.card) return;
  invalidateExport();
  if (render) {
    ensurePortraitLoaded();
    queueRender();
  }
  if (save) scheduleSave();
}

/* ------------------------------------------------------------------ */
/* UI sync                                                             */
/* ------------------------------------------------------------------ */

function setInputValue(element, value) {
  if (element && element.value !== String(value ?? '')) element.value = String(value ?? '');
}

function updateNameCount() {
  const count = Array.from(state.card?.name || '').length;
  $('#nameCount').textContent = `${count}/16`;
  const numberCount = Array.from(state.card?.number || '').length;
  $('#numberCount').textContent = `${numberCount}/14`;
}

function updateLevelButtons() {
  $$('.rarity-option').forEach((button) => {
    const active = button.dataset.level === state.card.level;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-checked', String(active));
  });
  if (state.card) {
    document.documentElement.style.setProperty('--card-accent', THEMES[state.card.level].accent);
  }
}

function updateTemplateButtons() {
  const template = state.card?.template === 'fullart'
    ? 'fullart'
    : state.card?.template === 'equipment'
      ? 'equipment'
      : 'classic';
  $$('.template-option').forEach((button) => {
    const active = button.dataset.template === template;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-checked', String(active));
  });
  if (cardStage) cardStage.dataset.template = template;
  updateTemplateUI();
}

function updateEquipmentCounts() {
  if (!state.card) return;
  const equipment = equipmentOf(state.card);
  const nameCount = $('#equipNameCount');
  const numberCount = $('#equipNumberCount');
  const flavorCount = $('#equipFlavorCount');
  const effectCount = $('#equipEffectCount');
  if (nameCount) nameCount.textContent = `${Array.from(equipment.name).length}/16`;
  if (numberCount) numberCount.textContent = `${Array.from(equipment.number).length}/14`;
  if (flavorCount) flavorCount.textContent = `${Array.from(equipment.flavor).length}/24`;
  if (effectCount) effectCount.textContent = `${Array.from(equipment.effect).length}/160`;
}

function syncEquipmentForm() {
  if (!state.card) return;
  const equipment = equipmentOf(state.card);
  setInputValue($('#fieldEquipName'), equipment.name);
  setInputValue($('#fieldEquipNumber'), equipment.number);
  setInputValue($('#fieldEquipClass'), equipment.className);
  setInputValue($('#fieldEquipType'), equipment.type);
  setInputValue($('#fieldEquipRange'), equipment.range);
  setInputValue($('#fieldEquipDurability'), equipment.durability);
  setInputValue($('#fieldEquipFlavor'), equipment.flavor);
  setInputValue($('#fieldEquipEffect'), equipment.effect);
  setInputValue($('#fieldEquipSeal'), equipment.seal);
  updateEquipmentCounts();
}

function updateTemplateUI() {
  const equipmentMode = isEquipmentCard(state.card);
  document.body.classList.toggle('equipment-mode', equipmentMode);
  const panelEquipment = $('#panelEquipment');
  if (panelEquipment) panelEquipment.hidden = !equipmentMode;
  ['panelIdentity', 'panelStats', 'panelSkills', 'panelUltimate'].forEach((id) => {
    const panel = document.getElementById(id);
    if (panel) panel.hidden = equipmentMode;
  });

  const artworkTitle = $('#artworkTitle');
  const artworkHint = $('#artworkHint');
  const portraitEmptyTitle = $('#portraitEmptyTitle');
  const portraitEmptyHint = $('#portraitEmptyHint');
  const portraitPreviewTip = $('#portraitPreviewTip');
  const previewTipText = $('#previewTipText');
  if (artworkTitle) artworkTitle.textContent = equipmentMode ? '装备卡图' : '人物立绘';
  if (artworkHint) {
    artworkHint.textContent = equipmentMode
      ? '建议上传 3:4 竖图，自动铺满卡面；不需要抠透明底'
      : '推荐透明背景 PNG；默认按卡面宽度 50% 叠加，可自由调整';
  }
  if (portraitEmptyTitle) portraitEmptyTitle.textContent = equipmentMode ? '点击上传装备卡图' : '点击上传立绘';
  if (portraitEmptyHint) {
    portraitEmptyHint.textContent = equipmentMode
      ? '3:4 竖图效果最佳 · JPG / PNG / WebP'
      : 'PNG 透明底 / JPG / WebP · 也可以拖入图片';
  }
  if (portraitPreviewTip) portraitPreviewTip.textContent = equipmentMode ? '自动铺满卡面' : '拖动卡面调整位置';
  if (previewTipText) {
    previewTipText.textContent = equipmentMode
      ? '装备卡会把名称与效果排在左上题签；3:4 竖图自动铺满，所有内容只保存在本机。'
      : '卡面 1:1 使用原站模板；透明背景 PNG 立绘效果最佳，所有内容自动保存在本机。';
  }
}

function updateCategoryChips() {
  const category = String(state.card?.category || '');
  $$('.choice-chip').forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.category === category);
  });
}

function syncPortraitUI() {
  const hasPortrait = Boolean(state.card.portrait);
  const equipmentMode = isEquipmentCard(state.card);
  portraitEmpty.hidden = hasPortrait;
  portraitPreview.hidden = !hasPortrait;
  portraitControls.hidden = !hasPortrait;
  cardStage.classList.toggle('has-portrait', hasPortrait && !equipmentMode);
  cardStage.classList.toggle('is-equipment', equipmentMode);
  if (hasPortrait) {
    portraitThumb.src = state.card.portrait;
    portraitZoom.value = String(state.card.portraitScale);
    portraitZoomValue.textContent = `${Math.round(state.card.portraitScale * 100)}%`;
    portraitDrop.setAttribute('aria-label', equipmentMode ? '更换装备卡图' : '更换人物立绘');
  } else {
    portraitThumb.removeAttribute('src');
    portraitDrop.setAttribute('aria-label', equipmentMode ? '点击上传装备卡图' : '点击上传人物立绘');
  }
}

function updateSaveUI() {
  if (!state.card) {
    saveStatus.textContent = '正在准备画布…';
    return;
  }
  saveLine.classList.toggle('is-saving', state.saving);
  saveLine.classList.toggle('is-error', state.saveError);
  if (state.saving) {
    saveStatus.textContent = '正在保存…';
    savedTime.textContent = '';
  } else if (state.saveError) {
    saveStatus.textContent = '保存失败';
    savedTime.textContent = '请检查浏览器存储空间';
  } else if (state.lastSavedAt) {
    saveStatus.textContent = '已自动保存';
    savedTime.textContent = `本地 ${formatClock(state.lastSavedAt)}`;
  } else {
    saveStatus.textContent = '修改会自动保存';
    savedTime.textContent = '';
  }
}

function syncForm() {
  const card = state.card;
  if (!card) return;
  setInputValue($('#fieldName'), card.name);
  setInputValue($('#fieldNumber'), card.number);
  setInputValue($('#fieldGroup'), card.group);
  setInputValue($('#fieldCategory'), card.category);
  setInputValue($('#fieldHp'), card.hp);
  setInputValue($('#fieldAtk'), card.atk);
  updateNameCount();
  updateLevelButtons();
  updateTemplateButtons();
  syncEquipmentForm();
  updateCategoryChips();
  syncLibrarySelect();
  syncPortraitUI();
  renderSkillsEditor();
  renderUltimateEditor();
  updateSaveUI();
  ensurePortraitLoaded();
  queueRender();
}

function syncLibrarySelect() {
  const select = $('#fieldLibrary');
  const equipmentSelect = $('#fieldEquipLibrary');
  if (!select || !state.card) return;
  ensureCardLibrary(state.card);
  const options = state.libraries.map((library) => (
    `<option value="${library.id}">${escapeHTML(library.name)}</option>`
  )).join('');
  select.innerHTML = options;
  select.disabled = state.libraries.length === 0;
  select.value = state.card.libraryId || defaultLibraryId() || '';
  if (equipmentSelect) {
    equipmentSelect.innerHTML = options;
    equipmentSelect.disabled = state.libraries.length === 0;
    equipmentSelect.value = state.card.libraryId || defaultLibraryId() || '';
  }
}

function syncAll() {
  syncForm();
  updateLibraryCount();
}

/* ------------------------------------------------------------------ */
/* Skills editor                                                       */
/* ------------------------------------------------------------------ */

function renderSkillsEditor() {
  const list = $('#skillsList');
  const empty = $('#skillsEmpty');
  const addButton = $('#addSkillBtn');
  if (!state.card) return;

  list.innerHTML = '';
  state.card.skills.forEach((skill, index) => {
    const article = document.createElement('article');
    article.className = 'skill-editor';
    article.dataset.skillId = skill.id;
    article.innerHTML = `
      <header class="skill-editor-head">
        <span class="skill-editor-index">技能 ${index + 1}</span>
        <button class="text-btn danger-text" type="button" data-remove-skill>移除</button>
      </header>
      <div class="field-grid skill-fields">
        <label class="field field-name">
          <span class="field-label">技能名称<small class="skill-name-count">${Array.from(skill.name).length}/14</small></span>
          <input type="text" data-skill-field="name" maxlength="14" placeholder="例如：夜幕低语" spellcheck="false" value="${escapeHTML(skill.name)}">
        </label>
        <label class="field field-type">
          <span class="field-label">类型</span>
          <select data-skill-field="type">
            <option value="active"${skill.type === 'active' ? ' selected' : ''}>主动</option>
            <option value="passive"${skill.type === 'passive' ? ' selected' : ''}>被动</option>
          </select>
        </label>
      </div>
      <label class="field">
        <span class="field-label">技能描述<small class="skill-desc-count">${Array.from(skill.description).length}/${DESCRIPTION_LIMIT}</small></span>
        <textarea data-skill-field="description" rows="2" maxlength="${DESCRIPTION_LIMIT}" placeholder="描述技能触发的时机与效果…">${escapeHTML(skill.description)}</textarea>
      </label>
      <p class="inline-warning" data-skill-warning${Array.from(skill.description).length > DESCRIPTION_WARN_LENGTH ? '' : ' hidden'}>描述过长时，卡面上会自动截断显示。</p>
    `;
    list.appendChild(article);
  });

  empty.hidden = state.card.skills.length > 0;
  addButton.disabled = state.card.skills.length >= SKILL_LIMIT;
  addButton.innerHTML = state.card.skills.length >= SKILL_LIMIT
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>已达技能上限'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>添加技能';
  $('#skillCount').textContent = `${state.card.skills.length}/${SKILL_LIMIT}`;
}

function addSkill() {
  if (state.card.skills.length >= SKILL_LIMIT) {
    showToast('一张卡最多添加 2 个技能', 'error');
    return;
  }
  state.card.skills.push(normalizeSkill({ name: '', type: 'active', description: '' }));
  renderSkillsEditor();
  markChanged();
  const rows = $$('.skill-editor');
  const last = rows[rows.length - 1];
  last?.querySelector('[data-skill-field="name"]')?.focus();
}

function removeSkill(id) {
  const skill = state.card.skills.find((item) => item.id === id);
  if (!skill) return;
  const remove = () => {
    state.card.skills = state.card.skills.filter((item) => item.id !== id);
    renderSkillsEditor();
    markChanged();
  };
  if (meaningfulSkill(skill)) {
    askConfirm({
      title: '移除这个技能？',
      message: '技能内容会从当前卡牌中删除，此操作不可撤销。',
      confirmLabel: '移除技能',
      onConfirm: remove,
    });
  } else {
    remove();
  }
}

/* ------------------------------------------------------------------ */
/* Ultimate editor                                                     */
/* ------------------------------------------------------------------ */

function renderUltimateEditor() {
  const container = $('#ultimateField');
  const ultimate = state.card?.ultimate;
  const count = $('#ultimateCount');
  if (count) count.textContent = `${ultimate ? 1 : 0}/1`;
  if (!ultimate) {
    container.innerHTML = `
      <div class="ultimate-empty">
        <div><strong>还没有绝技</strong><span>为角色添加一个压轴能力</span></div>
        <button class="btn btn-outline btn-sm" type="button" data-add-ultimate>添加绝技</button>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="ultimate-editor" data-ultimate-editor>
      <header class="ultimate-editor-head">
        <span class="ultimate-editor-index">绝技</span>
        <button class="text-btn danger-text" type="button" data-remove-ultimate>移除</button>
      </header>
      <div class="field-grid skill-fields">
        <label class="field field-name">
          <span class="field-label">绝技名称<small class="ultimate-name-count">${Array.from(ultimate.name).length}/14</small></span>
          <input type="text" data-ultimate-field="name" maxlength="14" placeholder="例如：万籁俱寂" spellcheck="false" value="${escapeHTML(ultimate.name)}">
        </label>
        <label class="field field-type">
          <span class="field-label">类型</span>
          <select data-ultimate-field="type">
            <option value="active"${ultimate.type === 'active' ? ' selected' : ''}>主动</option>
            <option value="passive"${ultimate.type === 'passive' ? ' selected' : ''}>被动</option>
          </select>
        </label>
      </div>
      <label class="field">
        <span class="field-label">绝技描述<small class="ultimate-desc-count">${Array.from(ultimate.description).length}/${DESCRIPTION_LIMIT}</small></span>
        <textarea data-ultimate-field="description" rows="2" maxlength="${DESCRIPTION_LIMIT}" placeholder="描述绝技的触发条件与效果…">${escapeHTML(ultimate.description)}</textarea>
      </label>
      <p class="inline-warning" data-ultimate-warning${Array.from(ultimate.description).length > DESCRIPTION_WARN_LENGTH ? '' : ' hidden'}>描述过长时，卡面上会自动截断显示。</p>
    </div>
  `;
}

function addUltimate() {
  if (state.card.ultimate) {
    showToast('每个角色只能有一个绝技', 'error');
    return;
  }
  state.card.ultimate = normalizeSkill({ name: '', type: 'active', description: '' });
  renderUltimateEditor();
  markChanged();
  $('[data-ultimate-field="name"]')?.focus();
}

function removeUltimate() {
  if (!state.card.ultimate) return;
  const remove = () => {
    state.card.ultimate = null;
    renderUltimateEditor();
    markChanged();
  };
  if (meaningfulSkill(state.card.ultimate)) {
    askConfirm({
      title: '移除这个绝技？',
      message: '绝技内容会从当前卡牌中删除，此操作不可撤销。',
      confirmLabel: '移除绝技',
      onConfirm: remove,
    });
  } else {
    remove();
  }
}

/* ------------------------------------------------------------------ */
/* Portrait handling                                                   */
/* ------------------------------------------------------------------ */

function openPortraitPicker() {
  portraitInput.value = '';
  portraitInput.click();
}

async function compressPortrait(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('image has no dimensions');
    const maxDimension = 1800;
    const ratio = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * ratio));
    const height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);

    const mayHaveAlpha = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/svg+xml';
    let dataUrl = canvas.toDataURL('image/webp', 0.9);
    if (!dataUrl.startsWith('data:image/webp')) {
      // Keep PNG transparency on browsers that cannot encode WebP.
      dataUrl = mayHaveAlpha
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/jpeg', 0.88);
    }
    // Keep very large data URLs from silently filling the whole quota.
    if (dataUrl.length > 6_500_000) {
      const smaller = document.createElement('canvas');
      const scale = 1400 / Math.max(width, height);
      smaller.width = Math.max(1, Math.round(width * scale));
      smaller.height = Math.max(1, Math.round(height * scale));
      smaller.getContext('2d').drawImage(canvas, 0, 0, smaller.width, smaller.height);
      let smallerData = smaller.toDataURL('image/webp', 0.82);
      if (!smallerData.startsWith('data:image/webp')) {
        smallerData = mayHaveAlpha
          ? smaller.toDataURL('image/png')
          : smaller.toDataURL('image/jpeg', 0.84);
      }
      dataUrl = smallerData;
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function ingestPortraitFile(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('请选择图片文件（JPG / PNG / WebP）', 'error');
    return;
  }
  if (file.size > 22 * 1024 * 1024) {
    showToast('图片超过 22MB，请压缩后再上传', 'error');
    return;
  }

  const previousPortrait = state.card.portrait;
  showToast(isEquipmentCard(state.card) ? '正在处理卡图…' : '正在处理立绘…');
  try {
    const dataUrl = await compressPortrait(file);
    if (previousPortrait) invalidatePortrait(previousPortrait);
    state.card.portrait = dataUrl;
    state.card.portraitPosition = { x: 50, y: 50 };
    state.card.portraitScale = 0.5;
    state.preloadedPortrait = null;
    state.portraitLoading = null;
    await preloadPortrait(dataUrl);
    syncPortraitUI();
    markChanged();
    revealPortraitHint();
    showToast(isEquipmentCard(state.card)
      ? '装备卡图已上传，自动铺满卡面'
      : '立绘已上传，可在卡面上拖动取景');
  } catch (error) {
    console.error(error);
    showToast('图片处理失败，请换一张图片试试', 'error');
  }
}

function removePortrait() {
  if (!state.card.portrait) return;
  const remove = () => {
    invalidatePortrait(state.card.portrait);
    state.card.portrait = null;
    state.preloadedPortrait = null;
    state.portraitLoading = null;
    state.card.portraitPosition = { x: 50, y: 50 };
    state.card.portraitScale = 0.5;
    syncPortraitUI();
    markChanged();
    showToast(isEquipmentCard(state.card) ? '已移除装备卡图' : '已移除立绘，恢复原版模板底图');
  };
  askConfirm({
    title: isEquipmentCard(state.card) ? '移除装备卡图？' : '移除人物立绘？',
    message: isEquipmentCard(state.card)
      ? '卡面会恢复为装备卡默认背景，可重新上传 3:4 卡图。'
      : '当前取景位置和缩放也会一并清除，可用「更换图片」重新上传。',
    confirmLabel: isEquipmentCard(state.card) ? '移除卡图' : '移除立绘',
    onConfirm: remove,
  });
}

function resetPortrait() {
  if (!state.card.portrait) return;
  state.card.portraitPosition = { x: 50, y: 50 };
  state.card.portraitScale = 0.5;
  portraitZoom.value = '0.5';
  portraitZoomValue.textContent = '50%';
  markChanged();
  showToast('构图已复位');
}

function revealPortraitHint() {
  portraitHint.hidden = false;
  portraitHint.textContent = isEquipmentCard(state.card)
    ? '卡图已铺满 · 可随时更换'
    : '拖动立绘调整位置 · 滚轮或双指缩放';
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    portraitHint.hidden = true;
  }, 4200);
}

function updatePortraitZoom(value) {
  if (!state.card) return;
  state.card.portraitScale = clamp(Number(value) || 0.5, 0.1, 2);
  portraitZoomValue.textContent = `${Math.round(state.card.portraitScale * 100)}%`;
  markChanged();
}

/* ------------------------------------------------------------------ */
/* Canvas gestures                                                     */
/* ------------------------------------------------------------------ */

function getNativeBridge() {
  return typeof window !== 'undefined' && window.AndroidCardForge
    ? window.AndroidCardForge
    : null;
}

function canvasPoint(event) {
  return { x: event.clientX, y: event.clientY };
}

function pointDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function installCanvasGestures() {
  previewCanvas.addEventListener('pointerdown', (event) => {
    if (!state.card?.portrait || isEquipmentCard(state.card)) return;
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    previewCanvas.setPointerCapture?.(event.pointerId);
    gesture.pointers.set(event.pointerId, canvasPoint(event));
    gesture.moved = false;

    if (gesture.pointers.size === 1) {
      gesture.dragging = true;
      gesture.startPoint = canvasPoint(event);
      gesture.startPosition = { ...state.card.portraitPosition };
      cardStage.classList.add('is-dragging');
    } else if (gesture.pointers.size === 2) {
      const points = Array.from(gesture.pointers.values());
      gesture.pinchStartDistance = pointDistance(points[0], points[1]);
      gesture.pinchStartScale = state.card.portraitScale;
      gesture.dragging = false;
    }
  });

  previewCanvas.addEventListener('pointermove', (event) => {
    if (!state.card?.portrait || !gesture.pointers.has(event.pointerId)) return;
    event.preventDefault();
    gesture.pointers.set(event.pointerId, canvasPoint(event));
    gesture.moved = true;

    if (gesture.pointers.size >= 2 && gesture.pinchStartDistance > 0) {
      const points = Array.from(gesture.pointers.values()).slice(0, 2);
      const distance = pointDistance(points[0], points[1]);
      const nextScale = clamp(
        gesture.pinchStartScale * (distance / gesture.pinchStartDistance),
        0.1,
        2,
      );
      state.card.portraitScale = nextScale;
      portraitZoom.value = String(nextScale);
      portraitZoomValue.textContent = `${Math.round(nextScale * 100)}%`;
      markChanged();
      return;
    }

    if (!gesture.dragging || !gesture.startPoint || !gesture.startPosition) return;
    const rect = previewCanvas.getBoundingClientRect();
    const dx = event.clientX - gesture.startPoint.x;
    const dy = event.clientY - gesture.startPoint.y;
    const x = clamp(gesture.startPosition.x + (dx / rect.width) * 100, 0, 100);
    const y = clamp(gesture.startPosition.y + (dy / rect.height) * 100, 0, 100);
    state.card.portraitPosition = { x, y };
    markChanged();
  });

  const endPointer = (event) => {
    if (!gesture.pointers.has(event.pointerId)) return;
    gesture.pointers.delete(event.pointerId);
    if (gesture.pointers.size === 0) {
      gesture.dragging = false;
      gesture.startPoint = null;
      gesture.startPosition = null;
      gesture.pinchStartDistance = 0;
      cardStage.classList.remove('is-dragging');
    } else if (gesture.pointers.size === 1 && state.card?.portrait) {
      const remaining = Array.from(gesture.pointers.values())[0];
      gesture.dragging = true;
      gesture.startPoint = { ...remaining };
      gesture.startPosition = { ...state.card.portraitPosition };
      gesture.pinchStartDistance = 0;
    }
  };

  previewCanvas.addEventListener('pointerup', endPointer);
  previewCanvas.addEventListener('pointercancel', endPointer);
  previewCanvas.addEventListener('lostpointercapture', endPointer);

  previewCanvas.addEventListener('wheel', (event) => {
    if (!state.card?.portrait || isEquipmentCard(state.card)) return;
    event.preventDefault();
    const delta = event.deltaY > 0 ? -0.05 : 0.05;
    const next = clamp(state.card.portraitScale + delta, 0.1, 2);
    state.card.portraitScale = next;
    portraitZoom.value = String(next);
    portraitZoomValue.textContent = `${Math.round(next * 100)}%`;
    markChanged();
  }, { passive: false });

  previewCanvas.addEventListener('click', () => {
    if (!state.card?.portrait && !gesture.moved) openPortraitPicker();
  });

  previewCanvas.addEventListener('dblclick', () => {
    if (isEquipmentCard(state.card)) return;
    if (state.card?.portrait) resetPortrait();
  });

  previewCanvas.addEventListener('keydown', (event) => {
    if (!state.card?.portrait || isEquipmentCard(state.card)) return;
    const step = event.shiftKey ? 6 : 2;
    let handled = true;
    if (event.key === 'ArrowLeft') {
      state.card.portraitPosition.x = clamp(state.card.portraitPosition.x - step, 0, 100);
    } else if (event.key === 'ArrowRight') {
      state.card.portraitPosition.x = clamp(state.card.portraitPosition.x + step, 0, 100);
    } else if (event.key === 'ArrowUp') {
      state.card.portraitPosition.y = clamp(state.card.portraitPosition.y - step, 0, 100);
    } else if (event.key === 'ArrowDown') {
      state.card.portraitPosition.y = clamp(state.card.portraitPosition.y + step, 0, 100);
    } else if (event.key === '+' || event.key === '=') {
      state.card.portraitScale = clamp(state.card.portraitScale + 0.05, 0.1, 2);
    } else if (event.key === '-' || event.key === '_') {
      state.card.portraitScale = clamp(state.card.portraitScale - 0.05, 0.1, 2);
    } else {
      handled = false;
    }
    if (handled) {
      event.preventDefault();
      portraitZoom.value = String(state.card.portraitScale);
      portraitZoomValue.textContent = `${Math.round(state.card.portraitScale * 100)}%`;
      markChanged();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Save / load                                                         */
/* ------------------------------------------------------------------ */

async function saveNow({ quiet = false } = {}) {
  if (!state.card) return;
  ensureCardLibrary(state.card);
  if (!state.storageAvailable) {
    if (!quiet) showToast('当前浏览器不支持本地存储，卡牌不会被保存', 'error');
    return;
  }
  const firstSave = !state.lastSavedAt;
  state.saving = true;
  state.saveError = false;
  updateSaveUI();
  try {
    state.card.updatedAt = Date.now();
    await db.saveCard(state.card);
    await db.setMeta('currentId', state.card.id);
    state.lastSavedAt = state.card.updatedAt;
    state.saving = false;
    state.saveError = false;
    updateSaveUI();
    if (firstSave) {
      updateLibraryCount();
      db.requestPersistence().catch(() => {});
    }
    updateCardIndexEntry(state.card);
    refreshCardNavigator();
    if (!quiet) showToast('已保存到本机卡库');
  } catch (error) {
    console.error(error);
    state.saving = false;
    state.saveError = true;
    updateSaveUI();
    if (!state.storageWarned) {
      state.storageWarned = true;
      showToast('保存失败：浏览器存储空间可能已满，请先导出卡牌', 'error', 4200);
    }
  }
}

const scheduleSave = debounce(() => saveNow({ quiet: true }), 420);

async function loadCardById(id) {
  if (!id) return null;
  try {
    const stored = await db.getCard(id);
    return stored ? normalizeCard(stored) : null;
  } catch (error) {
    console.error(error);
    return null;
  }
}

async function initializeCard() {
  let card = null;
  let loadedFromStorage = false;
  try {
    const currentId = await db.getMeta('currentId');
    if (currentId) {
      card = await loadCardById(currentId);
      loadedFromStorage = Boolean(card);
    }
    if (!card) card = createBlankCard(newCardLibraryId());
  } catch (error) {
    console.error(error);
    state.storageAvailable = false;
    card = createBlankCard();
    setTimeout(() => showToast('浏览器本地存储不可用，本次修改不会被保存', 'error', 4200), 600);
  }
  state.card = card;
  if (loadedFromStorage) state.lastSavedAt = card.updatedAt;
  syncAll();
  if (state.storageAvailable) {
    if (loadedFromStorage) updateLibraryCount();
    else await saveNow({ quiet: true });
  }
  refreshCardNavigator();
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

async function buildExportCanvas(scale) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(CARD_W * scale);
  canvas.height = Math.round(CARD_H * scale);
  if (state.card.portrait) {
    await preloadPortrait(state.card.portrait).catch(() => null);
  }
  renderCard(canvas, state.card, { scale });
  return canvas;
}

function activeExportFormat() {
  return EXPORT_FORMATS[state.exportFormat] || EXPORT_FORMATS.png;
}

function exportFilename(extension = 'png', suffix = '') {
  const name = sanitizeFilename(cardDisplayName(state.card));
  const level = state.card?.level || 'SR';
  return `卡牌工坊-${name}-${level}${suffix}.${extension}`;
}

function updateExportFormatUI() {
  const format = activeExportFormat();
  const originalBtn = $('#downloadHdBtn');
  const thumbBtn = $('#downloadStdBtn');
  const shareBtn = $('#shareBtn');
  const copyBtn = $('#copyBtn');
  const nativeBridge = getNativeBridge();
  const isSvg = format.key === 'svg';
  const canNativeImage = Boolean(nativeBridge && typeof nativeBridge.saveImage === 'function');
  const canNativePng = Boolean(nativeBridge && typeof nativeBridge.savePng === 'function');
  const canNativeText = Boolean(nativeBridge && typeof nativeBridge.saveTextFile === 'function');
  const nativeSave = isSvg ? canNativeText : (canNativeImage || canNativePng);

  $$('.format-option').forEach((button) => {
    const active = button.dataset.format === format.key;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  if (isSvg) {
    originalBtn.innerHTML = nativeSave
      ? '保存 SVG 文件 <small>886 × 1181 · 文字矢量</small>'
      : '下载 SVG <small>886 × 1181 · 文字矢量</small>';
    thumbBtn.hidden = true;
  } else {
    originalBtn.innerHTML = nativeSave
      ? '保存原图到相册 <small>886 × 1181</small>'
      : `下载原图 ${format.label} <small>886 × 1181</small>`;
    thumbBtn.hidden = false;
    thumbBtn.innerHTML = nativeSave
      ? '保存缩略图到相册 <small>443 × 591</small>'
      : `下载缩略图 ${format.label} <small>443 × 591</small>`;
  }

  shareBtn.hidden = Boolean(nativeBridge) || isSvg || !navigator.share;
  copyBtn.hidden = Boolean(nativeBridge) || format.key !== 'png'
    || !(navigator.clipboard && window.ClipboardItem);
  $('#formatNote').textContent = format.note;
  $('#exportFormatSpec').textContent = format.label;
  $('#exportFile').textContent = exportFilename(format.ext);

  if (nativeBridge) {
    $('#exportHint').textContent = isSvg
      ? 'SVG 会保存到系统下载目录的「卡牌工坊」文件夹。'
      : '图片会保存到系统相册的「卡牌工坊」文件夹。';
  } else if (isSvg) {
    $('#exportHint').textContent = 'SVG 内嵌字体和卡面素材，可直接用浏览器、Illustrator 等打开；文字可编辑。';
  } else if (isMobileViewport()) {
    $('#exportHint').textContent = '手机上也可以长按上方预览图，直接保存到相册或分享。';
  } else {
    $('#exportHint').textContent = '所有导出都在本机完成。若下载被浏览器拦截，可右键上方图片另存为。';
  }
}

async function openExportModal() {
  if (!state.card) return;
  showModal('exportModal', $('#exportBtn'));
  const generating = $('#exportGenerating');
  const preview = $('#exportPreview');
  const originalBtn = $('#downloadHdBtn');
  const thumbBtn = $('#downloadStdBtn');
  const shareBtn = $('#shareBtn');
  const copyBtn = $('#copyBtn');
  const name = cardDisplayName(state.card);

  state.exportBusy = false;
  state.exportOriginal = null;
  state.exportThumb = null;
  generating.hidden = false;
  generating.innerHTML = '<span class="spinner"></span>正在渲染原图尺寸…';
  preview.removeAttribute('src');
  originalBtn.disabled = true;
  thumbBtn.disabled = true;
  shareBtn.hidden = true;
  copyBtn.hidden = true;
  $('#exportName').textContent = name;
  updateExportFormatUI();

  await new Promise((resolve) => setTimeout(resolve, 40));

  try {
    const original = await buildExportCanvas(1);
    state.exportOriginal = original;

    // Match the source tool: generate the thumbnail by high-quality downscaling
    // the finished original instead of rendering the text at half resolution.
    const thumb = document.createElement('canvas');
    thumb.width = Math.round(CARD_W * 0.5);
    thumb.height = Math.round(CARD_H * 0.5);
    const thumbContext = thumb.getContext('2d');
    thumbContext.imageSmoothingEnabled = true;
    thumbContext.imageSmoothingQuality = 'high';
    thumbContext.drawImage(original, 0, 0, thumb.width, thumb.height);
    state.exportThumb = thumb;

    preview.src = original.toDataURL('image/jpeg', 0.92);
    generating.hidden = true;
    originalBtn.disabled = false;
    thumbBtn.disabled = false;
    updateExportFormatUI();
  } catch (error) {
    console.error(error);
    generating.innerHTML = '<span class="spinner"></span>渲染失败，请重试';
    showToast('卡面生成失败，请稍后重试', 'error');
  }
}

async function downloadSvgExport() {
  if (state.exportBusy) return;
  state.exportBusy = true;
  const generating = $('#exportGenerating');
  const originalBtn = $('#downloadHdBtn');
  const thumbBtn = $('#downloadStdBtn');
  generating.hidden = false;
  generating.innerHTML = '<span class="spinner"></span>正在生成矢量 SVG…';
  originalBtn.disabled = true;
  thumbBtn.disabled = true;
  try {
    const svg = await buildCardSvg(state.card);
    const filename = exportFilename('svg');
    const nativeBridge = getNativeBridge();
    if (nativeBridge && typeof nativeBridge.saveTextFile === 'function') {
      const result = String(nativeBridge.saveTextFile(svg, 'image/svg+xml', filename));
      if (result === 'ok') {
        showToast('SVG 已保存到 Downloads/卡牌工坊');
      } else {
        console.error('Native SVG save failed:', result);
        showToast('保存 SVG 失败，请检查存储空间', 'error');
      }
    } else {
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      downloadBlob(blob, filename);
      showToast('SVG（文字矢量）已开始下载');
    }
  } catch (error) {
    console.error(error);
    showToast('SVG 生成失败，请稍后重试', 'error');
  } finally {
    state.exportBusy = false;
    generating.hidden = true;
    originalBtn.disabled = false;
    thumbBtn.disabled = false;
    updateExportFormatUI();
  }
}

async function downloadExport(kind) {
  const format = activeExportFormat();
  if (format.key === 'svg') {
    if (kind === 'thumb') return;
    await downloadSvgExport();
    return;
  }

  const canvas = kind === 'thumb' ? state.exportThumb : state.exportOriginal;
  if (!canvas || state.exportBusy) return;
  state.exportBusy = true;
  try {
    const filename = exportFilename(format.ext, kind === 'thumb' ? '-thumb' : '');
    const nativeBridge = getNativeBridge();
    if (nativeBridge && typeof nativeBridge.saveImage === 'function') {
      const dataUrl = canvas.toDataURL(format.mime, format.quality);
      const result = String(nativeBridge.saveImage(dataUrl, format.mime, filename));
      if (result === 'ok') {
        showToast('已保存到系统相册 · Pictures/卡牌工坊');
      } else {
        console.error('Native save failed:', result);
        showToast('保存到相册失败，请检查存储空间', 'error');
      }
      return;
    }
    if (format.key === 'png' && nativeBridge && typeof nativeBridge.savePng === 'function') {
      const result = String(nativeBridge.savePng(canvas.toDataURL('image/png'), filename));
      if (result === 'ok') {
        showToast('已保存到系统相册 · Pictures/卡牌工坊');
        return;
      }
    }

    let blob = await toBlob(canvas, format.mime, format.quality);
    let finalFormat = format;
    if (blob.type && blob.type !== format.mime) {
      blob = await toBlob(canvas, 'image/png');
      finalFormat = EXPORT_FORMATS.png;
    }
    downloadBlob(blob, exportFilename(finalFormat.ext, kind === 'thumb' ? '-thumb' : ''));
    showToast(`${kind === 'thumb' ? '缩略图' : '原图'} ${finalFormat.label} 已开始下载`);
  } catch (error) {
    console.error(error);
    showToast('下载失败，请长按预览图保存', 'error');
  } finally {
    state.exportBusy = false;
  }
}

async function shareExport() {
  if (!state.exportOriginal) return;
  const format = activeExportFormat();
  if (format.key === 'svg') return;
  try {
    let blob = await toBlob(state.exportOriginal, format.mime, format.quality);
    let finalFormat = format;
    if (blob.type && blob.type !== format.mime) {
      blob = await toBlob(state.exportOriginal, 'image/png');
      finalFormat = EXPORT_FORMATS.png;
    }
    const file = new File([blob], exportFilename(finalFormat.ext), { type: finalFormat.mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: cardDisplayName(state.card) || '我的卡牌',
        text: '用卡牌工坊制作的卡牌',
      });
    } else {
      downloadBlob(blob, exportFilename(finalFormat.ext));
      showToast('当前浏览器不支持直接分享，已开始下载');
    }
  } catch (error) {
    if (error?.name !== 'AbortError') {
      console.error(error);
      showToast('分享失败，可长按预览图保存', 'error');
    }
  }
}

async function copyExport() {
  if (!state.exportOriginal || activeExportFormat().key !== 'png') return;
  try {
    const blob = await toBlob(state.exportOriginal, 'image/png');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    showToast('卡牌图片已复制到剪贴板');
  } catch (error) {
    console.error(error);
    showToast('复制失败，请使用下载按钮', 'error');
  }
}

async function openZoom() {
  const img = $('#zoomImage');
  try {
    if (state.card?.portrait) {
      await preloadPortrait(state.card.portrait).catch(() => null);
    }
    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    renderCard(canvas, state.card, { scale: 1 });
    img.src = canvas.toDataURL('image/jpeg', 0.95);
    showModal('zoomModal', $('#focusPreviewBtn'));
  } catch (error) {
    console.error(error);
    showToast('大图生成失败', 'error');
  }
}

/* ------------------------------------------------------------------ */
/* Library                                                             */
/* ------------------------------------------------------------------ */

function updateLibraryCount(count) {
  const badge = $('#libraryCount');
  if (typeof count === 'number') {
    badge.textContent = String(count);
    return;
  }
  db.countCards().then((value) => {
    badge.textContent = String(value || 0);
  }).catch(() => {});
}

async function refreshLibraryThumbnail(card) {
  if (card.thumb && card.thumbUpdatedAt >= card.updatedAt) return card.thumb;
  try {
    const thumb = await renderThumbnail(card, 300);
    card.thumb = thumb;
    card.thumbUpdatedAt = card.updatedAt;
    await db.saveCard(card);
    return thumb;
  } catch (error) {
    console.error(error);
    return null;
  }
}

function libraryTileHTML(card) {
  const name = cardDisplayName(card);
  const thumb = card.thumb || '';
  const current = state.card?.id === card.id;
  const library = libraryById(card.libraryId);
  const libraryPrefix = state.activeLibraryId === 'all' && library
    ? `${escapeHTML(library.name)} · `
    : '';
  return `
    <article class="library-tile${current ? ' is-current' : ''}" data-library-id="${card.id}">
      <div class="library-thumb">
        ${thumb ? `<img src="${thumb}" alt="${escapeHTML(name)}的卡面缩略图" loading="lazy">` : '<div class="library-thumb-placeholder">渲染中…</div>'}
        <span class="library-level">${escapeHTML(card.level)}</span>
        <button class="library-open" type="button" data-open-card="${card.id}" aria-label="打开 ${escapeHTML(name)}"></button>
        <div class="library-actions">
          <button class="mini-icon-btn" type="button" data-move-card="${card.id}" aria-label="移动 ${escapeHTML(name)}到其他卡库" title="移动到其他卡库">
            <svg viewBox="0 0 24 24"><path d="M3.5 7.5h6l1.4 2h9.6v8.2a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M3.5 9.5V6.2a1.7 1.7 0 0 1 1.7-1.7h3.4l1.5 2h7.2a1.7 1.7 0 0 1 1.7 1.7v1.3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          </button>
          <button class="mini-icon-btn" type="button" data-duplicate-card="${card.id}" aria-label="复制 ${escapeHTML(name)}" title="复制">
            <svg viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
          </button>
          <button class="mini-icon-btn danger" type="button" data-delete-card="${card.id}" aria-label="删除 ${escapeHTML(name)}" title="删除">
            <svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2m-8 0 1 12h8l1-12M10 11v4m4-4v4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          </button>
        </div>
      </div>
      <div class="library-meta">
        <p class="library-name">${escapeHTML(name)}</p>
        <p class="library-sub">${libraryPrefix}${escapeHTML(cardDisplayCategory(card))} · ${formatRelativeTime(card.updatedAt)}</p>
      </div>
    </article>
  `;
}

function cardNumberSortValue(card) {
  const match = String(cardDisplayNumber(card)).match(/(\d+)(?!.*\d)/);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function compareCardsByNumber(a, b) {
  const aValue = cardNumberSortValue(a);
  const bValue = cardNumberSortValue(b);
  if (aValue !== bValue) return aValue - bValue;
  const aNumber = String(cardDisplayNumber(a));
  const bNumber = String(cardDisplayNumber(b));
  if (aNumber !== bNumber) {
    return aNumber.localeCompare(bNumber, 'zh-CN', { numeric: true });
  }
  return String(cardDisplayName(a)).localeCompare(String(cardDisplayName(b)), 'zh-CN');
}

function activeLibraryCards(cards = state.libraryCards) {
  const list = state.activeLibraryId === 'all'
    ? [...cards]
    : cards.filter((card) => card.libraryId === state.activeLibraryId);
  return list.sort(compareCardsByNumber);
}

async function loadCardIndex(force = false) {
  if (!force && state.cardIndexCache) return state.cardIndexCache;
  if (!force && state.cardIndexPromise) return state.cardIndexPromise;
  const promise = db.getCardSummaries()
    .then((summaries) => {
      state.cardIndexCache = summaries;
      return summaries;
    })
    .finally(() => {
      if (state.cardIndexPromise === promise) state.cardIndexPromise = null;
    });
  state.cardIndexPromise = promise;
  return promise;
}

function invalidateCardIndex() {
  state.cardIndexCache = null;
  state.cardIndexPromise = null;
}

function updateCardIndexEntry(card) {
  if (!state.cardIndexCache || !card) return;
  const summary = {
    id: card.id,
    name: cardDisplayName(card),
    number: cardDisplayNumber(card),
    level: card.level,
    group: card.group,
    template: card.template,
    equipment: card.equipment,
    libraryId: card.libraryId,
    updatedAt: card.updatedAt,
  };
  const index = state.cardIndexCache.findIndex((item) => item.id === card.id);
  if (index >= 0) state.cardIndexCache[index] = summary;
  else state.cardIndexCache.push(summary);
}

function updateCardNavigatorUI() {
  const position = $('#cardNavPosition');
  const previous = $('#prevCardBtn');
  const next = $('#nextCardBtn');
  const list = state.cardNavList;
  const index = state.cardNavPosition;
  if (position) {
    position.textContent = index >= 0 && list.length
      ? `${index + 1} / ${list.length}`
      : `— / ${list.length || 0}`;
  }
  if (previous) previous.disabled = state.cardNavBusy || index <= 0;
  if (next) next.disabled = state.cardNavBusy || index < 0 || index >= list.length - 1;
}

async function refreshCardNavigator() {
  const card = state.card;
  if (!card) {
    state.cardNavList = [];
    state.cardNavPosition = -1;
    updateCardNavigatorUI();
    return;
  }
  const token = ++state.cardNavToken;
  let index = state.cardIndexCache;
  if (!index) {
    try {
      index = await loadCardIndex();
    } catch (error) {
      console.error(error);
      return;
    }
  }
  if (token !== state.cardNavToken || state.card?.id !== card.id) return;
  let list = index.filter((item) => item.libraryId === card.libraryId).sort(compareCardsByNumber);
  let position = list.findIndex((item) => item.id === card.id);
  if (position < 0) {
    try {
      index = await loadCardIndex(true);
      if (token !== state.cardNavToken) return;
      list = index.filter((item) => item.libraryId === card.libraryId).sort(compareCardsByNumber);
      position = list.findIndex((item) => item.id === card.id);
    } catch (error) {
      console.error(error);
    }
  }
  state.cardNavList = list;
  state.cardNavPosition = position;
  updateCardNavigatorUI();
}

async function navigateCard(step) {
  if (!state.card || state.cardNavBusy) return;
  if (!state.cardNavList.length || state.cardNavPosition < 0) {
    await refreshCardNavigator();
  }
  const target = state.cardNavList[state.cardNavPosition + step];
  if (!target) return;
  state.cardNavBusy = true;
  updateCardNavigatorUI();
  try {
    await loadCardAndEdit(target.id, { quiet: true, scroll: false });
  } finally {
    state.cardNavBusy = false;
    await refreshCardNavigator();
  }
}

function hasLibraryFilters() {
  return Boolean(
    String(state.libraryQuery || '').trim()
    || (state.libraryGroupFilter && state.libraryGroupFilter !== 'all')
    || (state.libraryLevelFilter && state.libraryLevelFilter !== 'all'),
  );
}

function cardMatchesLibraryFilters(card) {
  if (state.libraryGroupFilter !== 'all' && card.group !== state.libraryGroupFilter) return false;
  if (state.libraryLevelFilter !== 'all' && card.level !== state.libraryLevelFilter) return false;
  const query = String(state.libraryQuery || '').trim().toLowerCase();
  if (!query) return true;
  const haystack = [
    card.name,
    card.number,
    card.category,
    card.level,
    card.group,
    card.equipment?.name,
    card.equipment?.number,
    card.equipment?.className,
    card.equipment?.type,
    card.equipment?.flavor,
    card.equipment?.effect,
    ...(Array.isArray(card.skills) ? card.skills.flatMap((skill) => [skill.name, skill.description]) : []),
    card.ultimate?.name,
    card.ultimate?.description,
  ].filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(query);
}

function filteredLibraryCards(cards = state.libraryCards) {
  return activeLibraryCards(cards).filter(cardMatchesLibraryFilters);
}

function syncLibraryFilterInputs() {
  const search = $('#librarySearch');
  if (search && document.activeElement !== search) search.value = state.libraryQuery;
  const clear = $('#librarySearchClear');
  if (clear) clear.hidden = !String(state.libraryQuery || '').length;
  const group = $('#libraryGroupFilter');
  if (group) group.value = state.libraryGroupFilter;
  const level = $('#libraryRarityFilter');
  if (level) level.value = state.libraryLevelFilter;
  const reset = $('#libraryResetFilters');
  if (reset) reset.hidden = !hasLibraryFilters();
}

function resetLibraryFilters() {
  state.libraryQuery = '';
  state.libraryGroupFilter = 'all';
  state.libraryLevelFilter = 'all';
  syncLibraryFilterInputs();
  renderLibrary(state.libraryCards);
}

function hasBulkExportSupport() {
  return Boolean(window.cardForgeNative?.chooseExportDirectory)
    || typeof window.showDirectoryPicker === 'function';
}

async function chooseBulkExportTarget() {
  if (window.cardForgeNative?.chooseExportDirectory) {
    const directory = await window.cardForgeNative.chooseExportDirectory();
    return directory ? { kind: 'native', directory } : null;
  }
  if (typeof window.showDirectoryPicker === 'function') {
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      return { kind: 'directory', handle };
    } catch (error) {
      if (error?.name === 'AbortError') return null;
      throw error;
    }
  }
  showToast('当前环境不支持选择文件夹，请使用 Windows 桌面版或 Chrome/Edge', 'error', 4200);
  return null;
}

function bulkExportFilename(card, used) {
  const raw = `${cardDisplayNumber(card) || card.id}_${cardDisplayName(card)}_${card.level || 'SR'}`;
  const base = sanitizeFilename(raw).replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || '卡牌';
  let filename = `${base}.png`;
  let suffix = 2;
  while (used.has(filename.toLowerCase())) {
    filename = `${base}_${suffix}.png`;
    suffix += 1;
  }
  used.add(filename.toLowerCase());
  return filename;
}

async function writeBulkExportFile(target, filename, blob) {
  if (target.kind === 'native') {
    const result = await window.cardForgeNative.writeExportFile(
      target.directory,
      filename,
      await blob.arrayBuffer(),
    );
    if (!result?.ok) throw new Error(result?.error || '写入文件失败');
    return;
  }
  const fileHandle = await target.handle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
}

async function exportCurrentLibrary() {
  if (state.libraryExporting) return;
  const cards = filteredLibraryCards(state.libraryCards);
  if (!cards.length) {
    showToast('当前筛选结果为空，没有可导出的卡牌', 'error');
    return;
  }
  if (!hasBulkExportSupport()) {
    showToast('当前环境不支持选择文件夹，请使用 Windows 桌面版或 Chrome/Edge', 'error', 4200);
    return;
  }

  let target = null;
  try {
    target = await chooseBulkExportTarget();
  } catch (error) {
    console.error(error);
    showToast('无法打开文件夹选择器', 'error');
    return;
  }
  if (!target) return;

  state.libraryExporting = true;
  const button = $('#exportLibraryBtn');
  const progress = $('#libraryExportProgress');
  const status = $('#libraryExportStatus');
  if (button) button.hidden = true;
  if (progress) progress.hidden = false;

  const used = new Set();
  let exported = 0;
  const errors = [];
  for (let index = 0; index < cards.length; index += 1) {
    const source = cards[index];
    try {
      if (status) status.textContent = `正在导出 ${index + 1} / ${cards.length}`;
      const card = await db.getCard(source.id) || source;
      if (card.portrait) await preloadPortrait(card.portrait).catch(() => null);
      const canvas = document.createElement('canvas');
      canvas.width = CARD_W;
      canvas.height = CARD_H;
      renderCard(canvas, card, { scale: 1 });
      const blob = await toBlob(canvas, 'image/png');
      await writeBulkExportFile(target, bulkExportFilename(card, used), blob);
      exported += 1;
    } catch (error) {
      console.error(error);
      errors.push(`${cardDisplayName(source) || source.id}: ${error.message || error}`);
    }
    if (index % 2 === 0) await new Promise((resolve) => requestAnimationFrame(resolve));
  }

  state.libraryExporting = false;
  if (progress) progress.hidden = true;
  if (status) status.textContent = '正在导出…';
  renderLibraryFilters(state.libraryCards);
  renderLibrary(state.libraryCards);
  if (errors.length) {
    showToast(`已导出 ${exported} 张，${errors.length} 张失败`, 'error', 5000);
  } else {
    showToast(`已导出 ${exported} 张原图 PNG`);
  }
}

function renderLibraryFilters(cards) {
  const list = $('#libraryFilterList');
  if (!list) return;
  const items = [{
    id: 'all',
    name: '全部卡牌',
    count: cards.length,
  }].concat(state.libraries.map((library) => ({
    id: library.id,
    name: library.name,
    count: cards.filter((card) => card.libraryId === library.id).length,
  })));
  list.innerHTML = items.map((item) => `
    <button class="library-filter-item${state.activeLibraryId === item.id ? ' is-active' : ''}" type="button" data-library-filter="${item.id}">
      <span class="library-filter-name">${escapeHTML(item.name)}</span>
      <span class="library-filter-count">${item.count}</span>
    </button>
  `).join('');

  const current = activeLibrary();
  const title = current ? current.name : '全部卡牌';
  $('#activeLibraryTitle').textContent = title;
  const activeCount = activeLibraryCards(cards).length;
  const visibleCount = filteredLibraryCards(cards).length;
  $('#activeLibraryMeta').textContent = hasLibraryFilters()
    ? `筛选结果 ${visibleCount} / ${activeCount} 张 · 按组别、稀有度或关键词`
    : current
      ? `${activeCount} 张卡牌 · 按编号升序`
      : `${cards.length} 张卡牌 · 按编号升序`;
  $('#renameLibraryBtn').hidden = !current;
  $('#deleteLibraryBtn').hidden = !current;
  const exportButton = $('#exportLibraryBtn');
  if (exportButton) {
    exportButton.hidden = !visibleCount || !hasBulkExportSupport() || state.libraryExporting;
    exportButton.textContent = hasLibraryFilters()
      ? '导出筛选 PNG'
      : current ? '导出本库 PNG' : '导出全部 PNG';
  }
  const progress = $('#libraryExportProgress');
  if (progress) progress.hidden = !state.libraryExporting;
  syncLibraryFilterInputs();
}

async function openLibrary() {
  await saveNow({ quiet: true });
  showModal('libraryModal', $('#libraryBtn'));
  const grid = $('#libraryGrid');
  const empty = $('#libraryEmpty');
  grid.innerHTML = '<div class="library-loading"><span class="spinner"></span>正在读取本机卡库…</div>';
  empty.hidden = true;
  $('#clearLibraryBtn').hidden = true;

  let cards = [];
  try {
    if (!state.libraries.length) await initializeLibraries();
    cards = await db.getAllCards();
  } catch (error) {
    console.error(error);
    grid.innerHTML = '';
    empty.hidden = false;
    showToast('本机卡库读取失败', 'error');
    return;
  }
  if (state.activeLibraryId !== 'all' && !activeLibrary()) {
    state.activeLibraryId = 'all';
  }
  state.libraryCards = cards;
  invalidateCardIndex();
  updateLibraryCount(cards.length);
  renderLibraryFilters(cards);
  renderLibrary(cards);
  updateStorageFooter();
}

function renderLibrary(cards) {
  const grid = $('#libraryGrid');
  const empty = $('#libraryEmpty');
  const current = activeLibrary();
  const filtersActive = hasLibraryFilters();
  const visible = filteredLibraryCards(cards);
  const active = activeLibraryCards(cards);

  renderLibraryFilters(cards);
  if (!visible.length) {
    grid.innerHTML = '';
    empty.hidden = false;
    $('#clearLibraryBtn').hidden = true;
    $('#emptyNewCardBtn').hidden = filtersActive;
    $('#emptyResetFilterBtn').hidden = !filtersActive;
    if (filtersActive) {
      $('#libraryEmptyTitle').textContent = '没有匹配的卡牌';
      $('#libraryEmptyText').textContent = '换个关键词，或清除组别、稀有度筛选。';
      $('#libraryFootNote').textContent = `筛选 0 / ${active.length} 张`;
    } else {
      $('#libraryEmptyTitle').textContent = current ? '这个卡库还是空的' : '卡库还是空的';
      $('#libraryEmptyText').textContent = current
        ? '在当前卡库新建一张卡牌，或把其他库的卡牌移动过来。'
        : '新建一张卡牌，开始你的第一份角色档案。';
      $('#libraryFootNote').textContent = '所有卡牌仅保存在本机';
    }
    return;
  }
  empty.hidden = true;
  $('#emptyNewCardBtn').hidden = false;
  $('#emptyResetFilterBtn').hidden = true;
  grid.innerHTML = visible.map(libraryTileHTML).join('') + `
    <button class="library-new-tile" type="button" data-new-card>
      <span class="library-new-plus" aria-hidden="true">+</span>
      <strong>新建卡牌</strong>
      <small>${current ? `归属「${escapeHTML(current.name)}」` : '从空白模板开始'}</small>
    </button>
  `;
  $('#clearLibraryBtn').hidden = false;
  $('#clearLibraryBtn').textContent = current ? '清空当前库' : '清空卡库';
  if (filtersActive) {
    $('#libraryFootNote').textContent = `筛选 ${visible.length} / ${active.length} 张 · 仅显示匹配卡牌`;
  } else {
    $('#libraryFootNote').textContent = '所有卡牌仅保存在本机';
  }

  const pending = visible.filter((card) => !card.thumb || card.thumbUpdatedAt < card.updatedAt);
  if (!pending.length) return;

  let cursor = 0;
  const applyThumb = (card, thumb) => {
    if (!thumb) return;
    const image = grid.querySelector(`[data-library-id="${card.id}"] img`);
    if (image) {
      image.src = thumb;
      return;
    }
    const placeholder = grid.querySelector(`[data-library-id="${card.id}"] .library-thumb-placeholder`);
    if (placeholder) {
      const img = document.createElement('img');
      img.src = thumb;
      img.alt = `${cardDisplayName(card)}的卡面缩略图`;
      placeholder.replaceWith(img);
    }
  };

  const worker = async () => {
    while (cursor < pending.length) {
      const card = pending[cursor];
      cursor += 1;
      const thumb = await refreshLibraryThumbnail(card);
      applyThumb(card, thumb);
    }
  };

  // Limit concurrent thumbnail renders so a large local library cannot lock up
  // the main thread or hold every portrait in memory at once.
  Promise.all(Array.from({ length: Math.min(3, pending.length) }, worker)).catch((error) => {
    console.error(error);
  });
}

async function updateStorageFooter() {
  const note = $('#libraryFootNote');
  const estimate = await db.estimateStorage();
  if (estimate && estimate.usage) {
    const mb = (estimate.usage / 1024 / 1024).toFixed(1);
    note.textContent = `所有卡牌仅保存在本机 · 已用约 ${mb} MB`;
  }
}

async function refreshLibraryView() {
  const cards = await db.getAllCards();
  state.libraryCards = cards;
  invalidateCardIndex();
  updateLibraryCount(cards.length);
  if (!$('#libraryModal').hidden) {
    renderLibraryFilters(cards);
    renderLibrary(cards);
  }
  refreshCardNavigator();
}

function openLibraryEditor(mode, library = null) {
  state.libraryEditorMode = mode;
  state.editingLibraryId = library?.id || null;
  $('#libraryEditorTitle').textContent = mode === 'rename' ? '重命名卡库' : '新建卡库';
  $('#librarySaveBtn').textContent = mode === 'rename' ? '保存名称' : '创建卡库';
  const input = $('#libraryNameInput');
  input.value = library?.name || '';
  $('#libraryNameCount').textContent = `${Array.from(input.value).length}/${LIBRARY_NAME_LIMIT}`;
  showModal('libraryEditorModal', mode === 'rename' ? $('#renameLibraryBtn') : $('#newLibraryBtn'));
  setTimeout(() => {
    input.focus();
    input.select();
  }, 40);
}

async function saveLibraryEditor() {
  const input = $('#libraryNameInput');
  const name = input.value.trim();
  if (!name) {
    showToast('请输入卡库名称', 'error');
    input.focus();
    return;
  }
  if (Array.from(name).length > LIBRARY_NAME_LIMIT) {
    showToast(`卡库名称最多 ${LIBRARY_NAME_LIMIT} 个字`, 'error');
    return;
  }
  const duplicate = state.libraries.some((library) => (
    library.id !== state.editingLibraryId
    && library.name.trim().toLowerCase() === name.toLowerCase()
  ));
  if (duplicate) {
    showToast('已经有同名卡库了', 'error');
    input.focus();
    return;
  }

  if (state.libraryEditorMode === 'rename') {
    const library = libraryById(state.editingLibraryId);
    if (!library) return;
    library.name = name;
    library.updatedAt = Date.now();
    await db.saveLibrary(library);
    closeModal('libraryEditorModal');
    await refreshLibraryView();
    syncLibrarySelect();
    showToast('卡库名称已更新');
    return;
  }

  const library = {
    id: uid(),
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await db.saveLibrary(library);
  state.libraries.push(library);
  state.activeLibraryId = library.id;
  await db.setMeta('activeLibraryId', library.id);
  closeModal('libraryEditorModal');
  await refreshLibraryView();
  syncLibrarySelect();
  if (state.movingCardId) {
    const cardId = state.movingCardId;
    await moveCardToLibrary(cardId, library.id);
  }
  showToast(`已新建卡库「${name}」`);
}

function deleteActiveLibrary() {
  const library = activeLibrary();
  if (!library) return;
  if (state.libraries.length <= 1) {
    showToast('至少保留一个卡库', 'error');
    return;
  }
  const target = state.libraries.find((item) => item.id !== library.id);
  const count = state.libraryCards.filter((card) => card.libraryId === library.id).length;
  askConfirm({
    title: `删除卡库「${library.name}」？`,
    message: count
      ? `库内 ${count} 张卡牌会移动到「${target.name}」，卡牌本身不会被删除。`
      : '这个卡库是空的，删除后不会影响其他卡牌。',
    confirmLabel: '删除卡库',
    onConfirm: async () => {
      try {
        for (const card of state.libraryCards) {
          if (card.libraryId === library.id) {
            card.libraryId = target.id;
            card.updatedAt = Date.now();
            await db.saveCard(card);
          }
        }
        await db.deleteLibrary(library.id);
        state.libraries = state.libraries.filter((item) => item.id !== library.id);
        state.activeLibraryId = target.id;
        await db.setMeta('activeLibraryId', target.id);
        if (state.card?.libraryId === library.id) {
          state.card.libraryId = target.id;
          await saveNow({ quiet: true });
        }
        closeModal('confirmModal');
        await refreshLibraryView();
        syncLibrarySelect();
        showToast(`已删除「${library.name}」，卡牌已移动到「${target.name}」`);
      } catch (error) {
        console.error(error);
        showToast('删除卡库失败，请稍后重试', 'error');
      }
    },
  });
}

function openMoveCard(cardId) {
  const card = state.libraryCards.find((item) => item.id === cardId);
  if (!card) return;
  state.movingCardId = cardId;
  $('#moveCardName').textContent = cardDisplayName(card);
  const list = $('#moveCardLibraryList');
  list.innerHTML = state.libraries.map((library) => {
    const count = state.libraryCards.filter((item) => item.libraryId === library.id).length;
    const current = library.id === card.libraryId;
    return `
      <button class="library-choice${current ? ' is-current' : ''}" type="button" data-move-target="${library.id}"${current ? ' disabled' : ''}>
        <span>${escapeHTML(library.name)}</span>
        <small>${current ? '当前卡库' : `${count} 张`}</small>
      </button>
    `;
  }).join('');
  showModal('moveCardModal', document.activeElement);
}

async function moveCardToLibrary(cardId, libraryId, { closeEditor = true } = {}) {
  const target = libraryById(libraryId);
  if (!target) return;
  try {
    if (state.card?.id === cardId) {
      state.card.libraryId = libraryId;
      await saveNow({ quiet: true });
    } else {
      const stored = await db.getCard(cardId);
      if (!stored) return;
      stored.libraryId = libraryId;
      stored.updatedAt = Date.now();
      await db.saveCard(stored);
    }
    const item = state.libraryCards.find((card) => card.id === cardId);
    if (item) item.libraryId = libraryId;
    state.movingCardId = null;
    if (closeEditor) closeModal('moveCardModal');
    syncLibrarySelect();
    await refreshLibraryView();
    showToast(`已移动到「${target.name}」`);
  } catch (error) {
    console.error(error);
    showToast('移动卡牌失败，请稍后重试', 'error');
  }
}

async function loadCardAndEdit(id, { quiet = false, scroll = true } = {}) {
  await saveNow({ quiet: true });
  const card = await loadCardById(id);
  if (!card) {
    showToast('这张卡牌不存在或已被删除', 'error');
    return;
  }
  state.card = card;
  state.preloadedPortrait = null;
  state.portraitLoading = null;
  state.lastSavedAt = card.updatedAt;
  invalidateExport();
  try {
    await db.setMeta('currentId', card.id);
  } catch (error) {
    console.error(error);
  }
  syncAll();
  closeModal('libraryModal');
  closeModal('confirmModal');
  if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  if (!quiet) showToast('已打开这张卡牌');
  refreshCardNavigator();
}

async function newBlankCard() {
  await saveNow({ quiet: true });
  const card = createBlankCard(newCardLibraryId());
  state.card = card;
  state.preloadedPortrait = null;
  state.portraitLoading = null;
  state.lastSavedAt = null;
  invalidateExport();
  if (state.storageAvailable) {
    try {
      await db.saveCard(card);
      await db.setMeta('currentId', card.id);
      state.lastSavedAt = card.updatedAt;
      updateLibraryCount();
    } catch (error) {
      console.error(error);
    }
  }
  syncAll();
  invalidateCardIndex();
  closeModal('libraryModal');
  closeModal('confirmModal');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  $('#fieldName')?.focus();
  showToast('已新建空白卡牌');
  refreshCardNavigator();
}

async function duplicateCard(id) {
  const source = await loadCardById(id);
  if (!source) return;
  const copy = cloneCard(source);
  copy.id = uid();
  const copyName = `${cardDisplayName(source)} 副本`.slice(0, 16);
  if (isEquipmentCard(copy)) copy.equipment.name = copyName;
  else copy.name = copyName;
  copy.createdAt = Date.now();
  copy.updatedAt = Date.now();
  copy.thumb = null;
  copy.thumbUpdatedAt = 0;
  try {
    await db.saveCard(copy);
    showToast('已创建副本');
    const cards = await db.getAllCards();
    state.libraryCards = cards;
    updateLibraryCount(cards.length);
    renderLibrary(cards);
  } catch (error) {
    console.error(error);
    showToast('复制失败，请检查存储空间', 'error');
  }
}

function deleteCardById(id) {
  const card = state.libraryCards.find((item) => item.id === id);
  askConfirm({
    title: '删除这张卡牌？',
    message: `「${cardDisplayName(card)}」将从本机卡库中永久删除，建议先导出成品。`,
    confirmLabel: '永久删除',
    onConfirm: async () => {
      try {
        await db.deleteCard(id);
        let cards = await db.getAllCards();
        if (state.card?.id === id) {
          if (cards.length) {
            const next = cards[0];
            state.card = normalizeCard(next);
            state.lastSavedAt = next.updatedAt;
            await db.setMeta('currentId', next.id);
          } else {
            const blank = createBlankCard(defaultLibraryId());
            await db.saveCard(blank);
            await db.setMeta('currentId', blank.id);
            state.card = blank;
            state.lastSavedAt = blank.updatedAt;
            cards = [blank];
          }
          state.preloadedPortrait = null;
          state.portraitLoading = null;
          syncAll();
        }
        state.libraryCards = cards;
        updateLibraryCount(cards.length);
        renderLibrary(cards);
        closeModal('confirmModal');
        showToast('卡牌已删除');
      } catch (error) {
        console.error(error);
        showToast('删除失败，请稍后重试', 'error');
      }
    },
  });
}

function clearLibrary() {
  const library = activeLibrary();
  const targets = activeLibraryCards(state.libraryCards);
  if (!targets.length) return;
  askConfirm({
    title: library ? `清空卡库「${library.name}」？` : '清空卡库？',
    message: library
      ? `「${library.name}」中的 ${targets.length} 张卡牌和立绘会永久删除，其他卡库不受影响。此操作无法撤销。`
      : `所有卡库中的 ${targets.length} 张卡牌和立绘都会永久删除，卡库分类本身会保留。此操作无法撤销。`,
    confirmLabel: '永久删除',
    onConfirm: async () => {
      try {
        const targetIds = new Set(targets.map((card) => card.id));
        for (const card of targets) await db.deleteCard(card.id);
        let remaining = await db.getAllCards();
        if (targetIds.has(state.card?.id)) {
          if (remaining.length) {
            const next = remaining[0];
            state.card = normalizeCard(next);
            state.lastSavedAt = next.updatedAt;
            await db.setMeta('currentId', next.id);
          } else {
            const blank = createBlankCard(library?.id || defaultLibraryId());
            await db.saveCard(blank);
            await db.setMeta('currentId', blank.id);
            state.card = blank;
            state.lastSavedAt = blank.updatedAt;
            remaining = [blank];
          }
          state.preloadedPortrait = null;
          state.portraitLoading = null;
        }
        state.libraryCards = remaining;
        updateLibraryCount(remaining.length);
        closeModal('confirmModal');
        syncAll();
        renderFiltersAndLibrary(remaining);
        showToast(library ? '当前卡库已清空' : '卡库已清空');
      } catch (error) {
        console.error(error);
        showToast('清空失败，请稍后重试', 'error');
      }
    },
  });
}

function renderFiltersAndLibrary(cards) {
  if (!$('#libraryModal').hidden) {
    renderLibraryFilters(cards);
    renderLibrary(cards);
  }
}

/* ------------------------------------------------------------------ */
/* Modal management                                                    */
/* ------------------------------------------------------------------ */

function showModal(id, trigger = null) {
  const modal = document.getElementById(id);
  if (!modal || !modal.hidden) return;
  state.modalFocusStack.push(trigger || document.activeElement);
  modal.hidden = false;
  state.modalStack.push(id);
  document.body.classList.add('modal-open');
  $('#app').inert = true;
  const focusable = modal.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  setTimeout(() => focusable?.focus(), 30);
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal || modal.hidden) {
    state.modalStack = state.modalStack.filter((item) => item !== id);
    return;
  }
  modal.hidden = true;
  state.modalStack = state.modalStack.filter((item) => item !== id);
  if (id === 'moveCardModal') state.movingCardId = null;
  const restore = state.modalFocusStack.pop();
  if (!state.modalStack.length) {
    document.body.classList.remove('modal-open');
    $('#app').inert = false;
    state.modalFocusStack = [];
    if (restore && document.contains(restore)) setTimeout(() => restore.focus(), 30);
  }
}

function closeTopModal() {
  const id = state.modalStack[state.modalStack.length - 1];
  if (id) closeModal(id);
}

function askConfirm({ title, message, confirmLabel = '确认', onConfirm }) {
  $('#confirmTitle').textContent = title;
  $('#confirmMessage').textContent = message;
  $('#confirmOkBtn').textContent = confirmLabel;
  state.confirmCallback = onConfirm;
  showModal('confirmModal', $('#confirmOkBtn'));
  setTimeout(() => $('#confirmOkBtn')?.focus(), 40);
}

function installModalEvents() {
  $$('[data-close]').forEach((element) => {
    element.addEventListener('click', () => closeModal(element.dataset.close));
  });

  $('#confirmOkBtn').addEventListener('click', () => {
    const callback = state.confirmCallback;
    state.confirmCallback = null;
    closeModal('confirmModal');
    if (callback) setTimeout(callback, 20);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.modalStack.length) {
      event.preventDefault();
      closeTopModal();
      return;
    }
    if (event.key !== 'Tab' || !state.modalStack.length) return;
    const modal = document.getElementById(state.modalStack[state.modalStack.length - 1]);
    if (!modal) return;
    const focusables = $$('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', modal)
      .filter((element) => element.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

function showToast(message, type = 'success', duration = 2600) {
  const root = $('#toastRoot');
  if (!root) return;
  while (root.children.length >= 3) root.firstElementChild?.remove();
  const toast = document.createElement('div');
  toast.className = `toast${type === 'error' ? ' is-error' : ''}`;
  toast.textContent = message;
  root.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('is-out');
    setTimeout(() => toast.remove(), 220);
  }, duration);
}

/* ------------------------------------------------------------------ */
/* Static events                                                       */
/* ------------------------------------------------------------------ */

function bindEditorEvents() {
  const form = $('#editorForm');

  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!state.card) return;
    if (target.matches('[data-skill-field]')) {
      handleSkillInput(target);
      return;
    }
    if (target.matches('[data-ultimate-field]')) {
      handleUltimateInput(target);
      return;
    }
    switch (target.id) {
      case 'fieldName':
        state.card.name = Array.from(target.value).slice(0, 16).join('');
        updateNameCount();
        markChanged();
        break;
      case 'fieldNumber':
        state.card.number = Array.from(target.value).slice(0, 14).join('');
        updateNameCount();
        markChanged();
        break;
      case 'fieldGroup':
        state.card.group = target.value === '防御组' ? '防御组' : '进攻组';
        markChanged();
        break;
      case 'fieldCategory':
        state.card.category = Array.from(target.value).slice(0, 4).join('');
        updateCategoryChips();
        markChanged();
        break;
      case 'fieldHp':
        handleStatInput(target, 'hp');
        break;
      case 'fieldAtk':
        handleStatInput(target, 'atk');
        break;
      case 'fieldEquipName':
        state.card.equipment.name = Array.from(target.value).slice(0, 16).join('');
        updateEquipmentCounts();
        markChanged();
        break;
      case 'fieldEquipNumber':
        state.card.equipment.number = Array.from(target.value).slice(0, 14).join('');
        updateEquipmentCounts();
        markChanged();
        break;
      case 'fieldEquipClass':
        state.card.equipment.className = EQUIPMENT_CLASSES.includes(target.value) ? target.value : '武器';
        state.card.group = state.card.equipment.className;
        markChanged();
        break;
      case 'fieldEquipType':
        state.card.equipment.type = Array.from(target.value).slice(0, 4).join('');
        if (!state.card.equipment.seal) {
          state.card.equipment.seal = Array.from(state.card.equipment.type)[0] || '';
          setInputValue($('#fieldEquipSeal'), state.card.equipment.seal);
        }
        markChanged();
        break;
      case 'fieldEquipRange':
        state.card.equipment.range = clamp(Number(target.value) || 0, 0, 9);
        markChanged();
        break;
      case 'fieldEquipDurability':
        state.card.equipment.durability = clamp(Number(target.value) || 0, 0, 9);
        markChanged();
        break;
      case 'fieldEquipFlavor':
        state.card.equipment.flavor = Array.from(target.value).slice(0, 24).join('');
        updateEquipmentCounts();
        markChanged();
        break;
      case 'fieldEquipEffect':
        state.card.equipment.effect = Array.from(target.value).slice(0, 160).join('');
        updateEquipmentCounts();
        markChanged();
        break;
      case 'fieldEquipSeal':
        state.card.equipment.seal = Array.from(target.value).slice(0, 1).join('');
        markChanged();
        break;
      default:
        break;
    }
  });

  form.addEventListener('change', (event) => {
    if (event.target.matches('[data-skill-field="type"]')) {
      handleSkillInput(event.target);
    } else if (event.target.matches('[data-ultimate-field="type"]')) {
      handleUltimateInput(event.target);
    } else if (event.target.id === 'fieldHp' || event.target.id === 'fieldAtk') {
      normalizeStatInput(event.target, event.target.id === 'fieldHp' ? 'hp' : 'atk');
    } else if (event.target.id === 'fieldEquipRange' || event.target.id === 'fieldEquipDurability') {
      const key = event.target.id === 'fieldEquipRange' ? 'range' : 'durability';
      const value = clamp(Number(event.target.value) || 0, 0, 9);
      event.target.value = String(value);
      state.card.equipment[key] = value;
      markChanged();
    } else if (event.target.id === 'fieldLibrary' || event.target.id === 'fieldEquipLibrary') {
      state.card.libraryId = event.target.value;
      markChanged();
      invalidateCardIndex();
      refreshCardNavigator();
      syncLibrarySelect();
      const library = libraryById(state.card.libraryId);
      if (library) showToast(`卡牌已归入「${library.name}」`);
    } else if (event.target.id === 'fieldGroup') {
      state.card.group = event.target.value === '防御组' ? '防御组' : '进攻组';
      markChanged();
    }
  });

  form.addEventListener('click', (event) => {
    const removeSkillButton = event.target.closest('[data-remove-skill]');
    if (removeSkillButton) {
      const editor = removeSkillButton.closest('[data-skill-id]');
      if (editor) removeSkill(editor.dataset.skillId);
      return;
    }
    if (event.target.closest('[data-add-ultimate]')) {
      addUltimate();
      return;
    }
    if (event.target.closest('[data-remove-ultimate]')) {
      removeUltimate();
      return;
    }
    if (event.target.closest('.choice-chip')) {
      const chip = event.target.closest('.choice-chip');
      state.card.category = chip.dataset.category || '';
      setInputValue($('#fieldCategory'), state.card.category);
      updateCategoryChips();
      markChanged();
    }
  });

  $('#addSkillBtn').addEventListener('click', addSkill);

  $$('.rarity-option').forEach((button) => {
    button.addEventListener('click', () => {
      if (!state.card || state.card.level === button.dataset.level) return;
      state.card.level = button.dataset.level;
      updateLevelButtons();
      markChanged();
    });
  });

  $$('.template-option').forEach((button) => {
    button.addEventListener('click', () => {
      const nextTemplate = ['classic', 'fullart', 'equipment'].includes(button.dataset.template)
        ? button.dataset.template
        : 'classic';
      if (!state.card || state.card.template === nextTemplate) return;
      state.card.template = nextTemplate;
      if (nextTemplate === 'equipment') {
        const equipment = equipmentOf(state.card);
        if (!equipment.name && state.card.name) equipment.name = state.card.name;
        if (!equipment.number && state.card.number) equipment.number = state.card.number;
        if (!equipment.type && state.card.category) equipment.type = state.card.category;
        if (!equipment.type) equipment.type = '剑';
        if (!equipment.seal) equipment.seal = Array.from(equipment.type)[0] || '器';
        state.card.group = equipment.className;
        state.card.equipment = equipment;
      } else if (!['进攻组', '防御组'].includes(state.card.group)) {
        state.card.group = '进攻组';
      }
      syncEquipmentForm();
      updateTemplateButtons();
      syncPortraitUI();
      markChanged();
      showToast(nextTemplate === 'equipment'
        ? '已切换为装备卡模板'
        : nextTemplate === 'fullart'
          ? '已切换为全幅模板'
          : '已切换为原版模板');
    });
  });

  $$('.stepper button').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.target);
      if (!input) return;
      const next = clamp((Number(input.value) || 0) + Number(button.dataset.step), 0, 9);
      input.value = String(next);
      normalizeStatInput(input, button.dataset.target === 'fieldHp' ? 'hp' : 'atk');
    });
  });

  portraitDrop.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    openPortraitPicker();
  });
  portraitDrop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPortraitPicker();
    }
  });
  portraitDrop.addEventListener('dragover', (event) => {
    event.preventDefault();
    portraitDrop.classList.add('is-over');
  });
  portraitDrop.addEventListener('dragleave', () => portraitDrop.classList.remove('is-over'));
  portraitDrop.addEventListener('drop', (event) => {
    event.preventDefault();
    portraitDrop.classList.remove('is-over');
    ingestPortraitFile(event.dataTransfer?.files?.[0]);
  });
  portraitInput.addEventListener('change', () => {
    ingestPortraitFile(portraitInput.files?.[0]);
    portraitInput.value = '';
  });
  $('#portraitPickBtn').addEventListener('click', openPortraitPicker);
  $('#portraitRemoveBtn').addEventListener('click', removePortrait);
  $('#portraitResetBtn').addEventListener('click', resetPortrait);
  portraitZoom.addEventListener('input', () => updatePortraitZoom(portraitZoom.value));

  $('#exportBtn').addEventListener('click', openExportModal);
  $('#mobileExportBtn').addEventListener('click', openExportModal);
  $('#focusPreviewBtn').addEventListener('click', openZoom);
  $('#prevCardBtn')?.addEventListener('click', () => navigateCard(-1));
  $('#nextCardBtn')?.addEventListener('click', () => navigateCard(1));

  $('#libraryBtn').addEventListener('click', openLibrary);
  $('#mobileLibraryBtn').addEventListener('click', openLibrary);
  $('#helpBtn').addEventListener('click', () => showModal('helpModal', $('#helpBtn')));
  $('#newCardBtn').addEventListener('click', newBlankCard);
  $('#emptyNewCardBtn').addEventListener('click', newBlankCard);
  $('#clearLibraryBtn').addEventListener('click', clearLibrary);

  $('#newLibraryBtn').addEventListener('click', () => openLibraryEditor('create'));
  $('#exportLibraryBtn').addEventListener('click', exportCurrentLibrary);
  $('#renameLibraryBtn').addEventListener('click', () => {
    const library = activeLibrary();
    if (library) openLibraryEditor('rename', library);
  });
  $('#deleteLibraryBtn').addEventListener('click', deleteActiveLibrary);
  $('#libraryFilterList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-library-filter]');
    if (!button) return;
    const id = button.dataset.libraryFilter;
    if (id !== 'all' && !libraryById(id)) return;
    state.activeLibraryId = id;
    db.setMeta('activeLibraryId', id).catch(() => {});
    renderLibrary(state.libraryCards);
  });

  const applyLibrarySearch = debounce(() => {
    renderLibrary(state.libraryCards);
  }, 130);

  $('#librarySearch')?.addEventListener('input', (event) => {
    state.libraryQuery = event.target.value;
    const clear = $('#librarySearchClear');
    if (clear) clear.hidden = !event.target.value.length;
    applyLibrarySearch();
  });

  $('#librarySearch')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.libraryQuery) {
      event.preventDefault();
      state.libraryQuery = '';
      event.target.value = '';
      resetLibraryFilters();
    }
  });

  $('#librarySearchClear')?.addEventListener('click', () => {
    state.libraryQuery = '';
    const search = $('#librarySearch');
    if (search) {
      search.value = '';
      search.focus();
    }
    renderLibrary(state.libraryCards);
  });

  $('#libraryGroupFilter')?.addEventListener('change', (event) => {
    state.libraryGroupFilter = event.target.value || 'all';
    renderLibrary(state.libraryCards);
  });

  $('#libraryRarityFilter')?.addEventListener('change', (event) => {
    state.libraryLevelFilter = event.target.value || 'all';
    renderLibrary(state.libraryCards);
  });

  $('#libraryResetFilters')?.addEventListener('click', resetLibraryFilters);
  $('#emptyResetFilterBtn')?.addEventListener('click', resetLibraryFilters);
  $('#libraryNameInput').addEventListener('input', (event) => {
    const value = Array.from(event.target.value).slice(0, LIBRARY_NAME_LIMIT).join('');
    if (event.target.value !== value) event.target.value = value;
    $('#libraryNameCount').textContent = `${Array.from(value).length}/${LIBRARY_NAME_LIMIT}`;
  });
  $('#librarySaveBtn').addEventListener('click', saveLibraryEditor);
  $('#libraryCancelBtn').addEventListener('click', () => closeModal('libraryEditorModal'));
  $('#moveCardLibraryList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-move-target]');
    if (!button || !state.movingCardId) return;
    moveCardToLibrary(state.movingCardId, button.dataset.moveTarget);
  });
  $('#moveCardNewLibraryBtn').addEventListener('click', () => openLibraryEditor('create'));

  $('#libraryGrid').addEventListener('click', (event) => {
    if (event.target.closest('[data-new-card]')) {
      newBlankCard();
      return;
    }
    const openButton = event.target.closest('[data-open-card]');
    if (openButton) {
      loadCardAndEdit(openButton.dataset.openCard);
      return;
    }
    const moveButton = event.target.closest('[data-move-card]');
    if (moveButton) {
      openMoveCard(moveButton.dataset.moveCard);
      return;
    }
    const duplicateButton = event.target.closest('[data-duplicate-card]');
    if (duplicateButton) {
      duplicateCard(duplicateButton.dataset.duplicateCard);
      return;
    }
    const deleteButton = event.target.closest('[data-delete-card]');
    if (deleteButton) {
      deleteCardById(deleteButton.dataset.deleteCard);
    }
  });

  $('#downloadHdBtn').addEventListener('click', () => downloadExport('original'));
  $('#downloadStdBtn').addEventListener('click', () => downloadExport('thumb'));
  $('#shareBtn').addEventListener('click', shareExport);
  $('#copyBtn').addEventListener('click', copyExport);
  $$('.format-option').forEach((button) => {
    button.addEventListener('click', () => {
      if (!EXPORT_FORMATS[button.dataset.format]) return;
      state.exportFormat = button.dataset.format;
      updateExportFormatUI();
    });
  });

  document.addEventListener('keydown', (event) => {
    const meta = event.ctrlKey || event.metaKey;
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const activeTag = document.activeElement?.tagName;
      if (state.modalStack.length || /^(INPUT|TEXTAREA|SELECT)$/.test(activeTag || '')) return;
      event.preventDefault();
      navigateCard(event.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    if (meta && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveNow();
    } else if (meta && event.key.toLowerCase() === 'e') {
      event.preventDefault();
      if (!state.modalStack.length) openExportModal();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.card) {
      scheduleSave.flush();
    }
  });
}

function handleSkillInput(target) {
  const editor = target.closest('[data-skill-id]');
  if (!editor) return;
  const skill = state.card.skills.find((item) => item.id === editor.dataset.skillId);
  if (!skill) return;
  const field = target.dataset.skillField;
  if (!field) return;
  skill[field] = field === 'type' ? target.value : Array.from(target.value).join('');
  editor.querySelector('.skill-name-count').textContent = `${Array.from(skill.name).length}/14`;
  editor.querySelector('.skill-desc-count').textContent = `${Array.from(skill.description).length}/${DESCRIPTION_LIMIT}`;
  const warning = editor.querySelector('[data-skill-warning]');
  if (warning) warning.hidden = Array.from(skill.description).length <= DESCRIPTION_WARN_LENGTH;
  markChanged();
}

function handleUltimateInput(target) {
  const field = target.dataset.ultimateField;
  if (!field || !state.card.ultimate) return;
  state.card.ultimate[field] = field === 'type' ? target.value : Array.from(target.value).join('');
  const editor = $('[data-ultimate-editor]');
  if (editor) {
    editor.querySelector('.ultimate-name-count').textContent = `${Array.from(state.card.ultimate.name).length}/14`;
    editor.querySelector('.ultimate-desc-count').textContent = `${Array.from(state.card.ultimate.description).length}/${DESCRIPTION_LIMIT}`;
    const warning = editor.querySelector('[data-ultimate-warning]');
    if (warning) warning.hidden = Array.from(state.card.ultimate.description).length <= DESCRIPTION_WARN_LENGTH;
  }
  markChanged();
}

function handleStatInput(input, key) {
  const raw = input.value;
  if (raw === '') {
    state.card[key] = 0;
    markChanged();
    return;
  }
  let value = Number(raw);
  if (!Number.isFinite(value)) value = 0;
  if (value < 0) value = 0;
  if (value > 9) value = 9;
  state.card[key] = Math.round(value);
  if (String(state.card[key]) !== raw) input.value = String(state.card[key]);
  markChanged();
}

function normalizeStatInput(input, key) {
  const value = clamp(Number(input.value) || 0, 0, 9);
  state.card[key] = Math.round(value);
  input.value = String(state.card[key]);
  markChanged();
}

/* ------------------------------------------------------------------ */
/* PWA                                                                 */
/* ------------------------------------------------------------------ */

function setupInstall() {
  const installBtn = $('#installBtn');
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = isStandalone();

  if (standalone) {
    installBtn.hidden = true;
  } else if (isIOS) {
    installBtn.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
    installBtn.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    installBtn.hidden = true;
    state.installPrompt = null;
    showToast('安装完成，可以从桌面启动卡牌工坊了');
  });

  installBtn.addEventListener('click', async () => {
    if (state.installPrompt) {
      state.installPrompt.prompt();
      try {
        const { outcome } = await state.installPrompt.userChoice;
        if (outcome === 'accepted') installBtn.hidden = true;
      } catch (error) {
        console.error(error);
      }
      state.installPrompt = null;
      return;
    }
    showModal('helpModal', installBtn);
    setTimeout(() => {
      $('.help-modal-card')?.querySelectorAll('section')[1]?.scrollIntoView({ block: 'start' });
    }, 80);
  });
}

function registerServiceWorker() {
  if (getNativeBridge()) return;
  if (!('serviceWorker' in navigator)) return;
  if (!location.protocol.startsWith('http')) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service worker registration failed:', error);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function init() {
  installModalEvents();
  bindEditorEvents();
  installCanvasGestures();
  setupInstall();
  registerServiceWorker();

  try {
    await Promise.all([loadTemplateAssets(), loadCardFonts()]);
  } catch (error) {
    console.error(error);
    showToast('模板素材加载失败，请刷新页面或检查资源文件', 'error', 5000);
  }

  try {
    await initializeLibraries();
  } catch (error) {
    console.error(error);
    state.libraries = [];
    showToast('卡库分类读取失败，卡牌仍可正常编辑', 'error', 4200);
  }

  await initializeCard();

  // Keep time labels fresh while the app is open.
  setInterval(() => {
    if (state.lastSavedAt && !state.saving) {
      savedTime.textContent = `本地 ${formatClock(state.lastSavedAt)}`;
    }
  }, 30_000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
