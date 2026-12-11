import { loadJson, saveJson, getPosition, savePosition, loadPositions, getRecentBooks, getRecentBook, saveRecentBook, deleteRecentBook } from './storage.js';
import {
  loadSavedFonts,
  importFontFile,
  removeFont,
  getFonts,
  getFontFamilyValue,
  getFontByFamilyValue,
  injectFontsIntoContents,
  getAllFontFaceCss,
} from './fonts.js';

/* ===========================================
   CONSTANTS & DEFAULTS
   =========================================== */
const SETTINGS_KEY = 'epub-reader:settings';
const LAST_BOOK_KEY = 'epub-reader:last-book-meta';

const THEMES = {
  light:  { bg: '#ffffff', text: '#1f1f1f', name: 'Claro' },
  sepia:  { bg: '#f4ecd8', text: '#5b4636', name: 'Sépia' },
  cream:  { bg: '#faf6ee', text: '#3d3528', name: 'Creme' },
  gray:   { bg: '#4a4a4a', text: '#e6e4e1', name: 'Cinza' },
  dark:   { bg: '#1e1e1e', text: '#d6d3cd', name: 'Escuro' },
  forest: { bg: '#1f2b24', text: '#d7e2d8', name: 'Floresta' },
  navy:   { bg: '#182231', text: '#d8e1ea', name: 'Noite' },
};

const DEFAULT_SETTINGS = {
  theme: 'light',
  customBg: '#ffffff',
  customText: '#1f1f1f',
  fontFamily: "'Literata', Georgia, serif",
  fontSize: 19,
  lineHeight: 1.75,
  letterSpacing: 0,
  paragraphSpacing: 0.9,
  textAlign: 'left',
  fontWeight: 400,
  italic: false,
  hyphens: true,
  margin: 48,
  maxWidth: 860,
  columns: 1,
  brightness: 100,
  highContrast: false,
};

/** @type {typeof DEFAULT_SETTINGS} */
let settings = loadSettings();

/* ===========================================
   STATE
   =========================================== */
let book = null;
let rendition = null;
let currentBookId = null;
let currentBookMeta = { title: '', author: '', coverUrl: null };
let currentLocationsReady = false;
let isApplyingLocation = false;
let tocItems = [];
let saveLocationTimer = null;

/* ===========================================
   DOM
   =========================================== */
const $ = (id) => document.getElementById(id);

const dom = {
  app: $('app'),
  fileInput: $('file-input'),
  btnOpen: $('btn-open'),
  btnOpenEmpty: $('btn-open-empty'),
  btnToc: $('btn-toc'),
  btnCloseToc: $('btn-close-toc'),
  btnAppearance: $('btn-appearance'),
  btnCloseAppearance: $('btn-close-appearance'),
  btnFullscreen: $('btn-fullscreen'),
  tocPanel: $('toc-panel'),
  appearancePanel: $('appearance-panel'),
  tocList: $('toc-list'),
  bookTitle: $('book-title'),
  bookAuthor: $('book-author'),
  tocBookTitle: $('toc-book-title'),
  tocBookAuthor: $('toc-book-author'),
  bookCover: $('book-cover'),
  coverPlaceholder: $('cover-placeholder'),
  emptyState: $('empty-state'),
  readerFrame: $('reader-frame'),
  readerStage: $('reader-stage'),
  viewer: $('viewer'),
  viewerWrap: $('viewer-wrap'),
  btnPrev: $('btn-prev'),
  btnNext: $('btn-next'),
  btnPrevChapter: $('btn-prev-chapter'),
  btnNextChapter: $('btn-next-chapter'),
  progressSlider: $('progress-slider'),
  progressPercent: $('progress-percent'),
  progressLocation: $('progress-location'),
  readerFooter: $('reader-footer'),
  readerFooterWrap: $('reader-footer-wrap'),
  readerLoading: $('reader-loading'),
  dropOverlay: $('drop-overlay'),
  toastContainer: $('toast-container'),
  recentSection: $('recent-section'),
  recentList: $('recent-list'),
  btnClearRecents: $('btn-clear-recents'),
  btnHome: $('btn-home'),

  // Appearance controls
  themeSwatches: $('theme-swatches'),
  customColors: $('custom-colors'),
  textColor: $('setting-text-color'),
  bgColor: $('setting-bg-color'),
  textColorHex: $('text-color-hex'),
  bgColorHex: $('bg-color-hex'),
  fontFamily: $('setting-font-family'),
  btnImportFont: $('btn-import-font'),
  fontInput: $('font-input'),
  fontMessage: $('font-message'),
  importedFontsList: $('imported-fonts-list'),
  importedFontsOptgroup: $('imported-fonts-optgroup'),
  fontSize: $('setting-font-size'),
  fontSizeNumber: $('setting-font-size-number'),
  lineHeight: $('setting-line-height'),
  lineHeightValue: $('line-height-value'),
  letterSpacing: $('setting-letter-spacing'),
  letterSpacingValue: $('letter-spacing-value'),
  paragraphSpacing: $('setting-paragraph-spacing'),
  paragraphSpacingValue: $('paragraph-spacing-value'),
  alignSegmented: $('align-segmented'),
  fontWeight: $('setting-font-weight'),
  fontWeightValue: $('font-weight-value'),
  italic: $('setting-italic'),
  hyphens: $('setting-hyphens'),
  margins: $('setting-margins'),
  marginsValue: $('margins-value'),
  maxWidth: $('setting-max-width'),
  maxWidthValue: $('max-width-value'),
  columnsSegmented: $('columns-segmented'),
  brightness: $('setting-brightness'),
  brightnessValue: $('brightness-value'),
  highContrast: $('setting-high-contrast'),
  btnResetAppearance: $('btn-reset-appearance'),
};

/* ===========================================
   UTILITIES
   =========================================== */
function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function debounce(fn, delay) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), delay);
  };
}

function showToast(message, type = 'info', duration = 3200) {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`.trim();
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  window.setTimeout(() => {
    el.classList.add('is-leaving');
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }, duration);
}

function showFontMessage(message, type = '') {
  dom.fontMessage.textContent = message;
  dom.fontMessage.className = `inline-message ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`.trim();
}

function clearFontMessage() {
  showFontMessage('');
}

function isTypingContext(target) {
  if (!target) return false;
  const tag = (target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return false;
}

function formatPercent(value) {
  return `${Math.round(value)}%`;
}

function sanitizeCssColor(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback;
}

function getBookKey(bookInstance, file) {
  // Prefer metadata identifier; fall back to file fingerprint.
  const meta = bookInstance?.package?.metadata || bookInstance?.packaging?.metadata || {};
  let id = meta.identifier;
  if (id && typeof id === 'object') id = id.value || id['#text'] || id.identifier || '';
  if (id && String(id).trim()) return 'id:' + String(id).trim();

  const name = (file?.name || 'unknown').toLowerCase();
  const size = file?.size || 0;
  // Don't include lastModified: re-downloaded copies should still match.
  return `file:${name}|${size}`;
}

function findSavedPosition(bookId, file) {
  const direct = getPosition(bookId);
  if (direct && direct.cfi) return direct;

  // Backward-compat: older keys included lastModified (file:name|size|mtime)
  const positions = loadPositions();
  const name = (file?.name || '').toLowerCase();
  const size = file?.size || 0;
  const prefix = `file:${name}|${size}|`;
  let best = null;
  for (const [key, value] of Object.entries(positions)) {
    if (!value || !value.cfi) continue;
    if (key === bookId) return value;
    if (name && key.startsWith(prefix)) {
      if (!best || (value.updatedAt || 0) > (best.updatedAt || 0)) best = value;
    }
  }
  return best;
}

function setLoading(visible) {
  dom.readerLoading.classList.toggle('is-visible', !!visible);
  dom.readerLoading.setAttribute('aria-hidden', visible ? 'false' : 'true');
}

async function blobUrlToDataUrl(url) {
  if (!url) return null;
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    if (!blob || blob.size === 0) return null;
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function formatRecentDate(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

async function saveRecentFromOpen({ bookId, file, title, author, coverUrl, arrayBuffer }) {
  if (!bookId || !arrayBuffer) return;
  let coverDataUrl = null;
  try { coverDataUrl = await blobUrlToDataUrl(coverUrl); } catch { coverDataUrl = null; }
  const record = {
    id: bookId,
    title: title || file?.name?.replace(/\.epub$/i, '') || 'Sem título',
    author: author || '',
    fileName: file?.name || 'livro.epub',
    size: file?.size || arrayBuffer.byteLength || 0,
    coverDataUrl,
    data: arrayBuffer,
    lastOpened: Date.now(),
  };
  try {
    await saveRecentBook(record);
  } catch (err) {
    console.warn('Não foi possível salvar recente:', err);
  }
}

async function renderRecents() {
  if (!dom.recentList) return;
  let items = [];
  try {
    items = await getRecentBooks();
  } catch (err) {
    console.warn('Erro ao carregar recentes:', err);
    items = [];
  }

  dom.recentList.innerHTML = '';
  if (!items.length) {
    const p = document.createElement('p');
    p.className = 'recent-empty';
    p.textContent = 'Seus livros abertos recentemente aparecerão aqui.';
    dom.recentList.appendChild(p);
    if (dom.btnClearRecents) dom.btnClearRecents.style.visibility = 'hidden';
    return;
  }

  if (dom.btnClearRecents) dom.btnClearRecents.style.visibility = 'visible';

  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'recent-item';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.title = `Abrir "${item.title || item.fileName || 'livro'}"`;

    if (item.coverDataUrl) {
      const img = document.createElement('img');
      img.className = 'recent-cover';
      img.src = item.coverDataUrl;
      img.alt = '';
      img.loading = 'lazy';
      card.appendChild(img);
    } else {
      const ph = document.createElement('div');
      ph.className = 'recent-cover-placeholder';
      ph.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5A2.5 2.5 0 0 1 6.5 8H20"/></svg>';
      card.appendChild(ph);
    }

    const info = document.createElement('div');
    info.className = 'recent-info';

    const name = document.createElement('p');
    name.className = 'recent-name';
    name.textContent = item.title || item.fileName || 'Sem título';

    const meta = document.createElement('p');
    meta.className = 'recent-meta';
    const author = item.author ? `${item.author} • ` : '';
    meta.textContent = `${author}${formatRecentDate(item.lastOpened)}`;

    info.appendChild(name);
    info.appendChild(meta);
    card.appendChild(info);

    const removeBtn = document.createElement('button');
    removeBtn.className = 'recent-remove';
    removeBtn.type = 'button';
    removeBtn.title = 'Remover dos recentes';
    removeBtn.setAttribute('aria-label', `Remover ${item.title || 'livro'} dos recentes`);
    removeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    removeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await deleteRecentBook(item.id);
        await renderRecents();
      } catch (err) {
        console.error(err);
        showToast('Não foi possível remover o item.', 'error');
      }
    });
    card.appendChild(removeBtn);

    const openRecent = async () => {
      try {
        setLoading(true);
        const full = await getRecentBook(item.id);
        if (!full || !full.data) {
          setLoading(false);
          showToast('Não foi possível abrir este recente (arquivo não encontrado no cache).', 'error');
          return;
        }
        const fakeFile = { name: full.fileName || item.fileName || 'livro.epub', size: full.size || 0, lastModified: full.lastOpened || 0 };
        await loadBookFromArrayBuffer(full.data, fakeFile);
      } catch (err) {
        console.error('Erro ao abrir recente:', err);
        setLoading(false);
        showToast('Não foi possível abrir este livro recente.', 'error');
      }
    };

    card.addEventListener('click', openRecent);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openRecent();
      }
    });

    dom.recentList.appendChild(card);
  }
}

/* ===========================================
   SETTINGS
   =========================================== */
function loadSettings() {
  const saved = loadJson(SETTINGS_KEY, {});
  const merged = { ...DEFAULT_SETTINGS, ...saved };
  // Validate/sanitize
  merged.theme = ['light', 'sepia', 'cream', 'gray', 'dark', 'forest', 'navy', 'custom'].includes(merged.theme) ? merged.theme : DEFAULT_SETTINGS.theme;
  merged.customBg = sanitizeCssColor(merged.customBg, DEFAULT_SETTINGS.customBg);
  merged.customText = sanitizeCssColor(merged.customText, DEFAULT_SETTINGS.customText);
  merged.fontFamily = typeof merged.fontFamily === 'string' && merged.fontFamily.trim() ? merged.fontFamily : DEFAULT_SETTINGS.fontFamily;
  merged.fontSize = clamp(Number(merged.fontSize) || DEFAULT_SETTINGS.fontSize, 12, 40);
  merged.lineHeight = clamp(Number(merged.lineHeight) || DEFAULT_SETTINGS.lineHeight, 1.2, 2.6);
  merged.letterSpacing = clamp(Number(merged.letterSpacing) || 0, -1, 5);
  merged.paragraphSpacing = clamp(Number(merged.paragraphSpacing) || 0, 0, 3);
  merged.textAlign = ['left', 'justify', 'center'].includes(merged.textAlign) ? merged.textAlign : DEFAULT_SETTINGS.textAlign;
  merged.fontWeight = clamp(Math.round((Number(merged.fontWeight) || 400) / 100) * 100, 300, 800);
  merged.italic = !!merged.italic;
  merged.hyphens = merged.hyphens !== false;
  merged.margin = clamp(Number(merged.margin) || DEFAULT_SETTINGS.margin, 16, 120);
  merged.maxWidth = clamp(Number(merged.maxWidth) || DEFAULT_SETTINGS.maxWidth, 520, 1400);
  merged.columns = Number(merged.columns) === 2 ? 2 : 1;
  merged.brightness = clamp(Number(merged.brightness) || DEFAULT_SETTINGS.brightness, 50, 120);
  merged.highContrast = !!merged.highContrast;
  return merged;
}

const persistSettings = debounce(() => {
  saveJson(SETTINGS_KEY, settings);
}, 150);

function updateSetting(patch, options = {}) {
  settings = { ...settings, ...patch };
  if (options.syncControls !== false) syncControls();
  applyAppearance();
  persistSettings();
}

function resetSettings() {
  settings = { ...DEFAULT_SETTINGS };
  syncControls();
  applyAppearance();
  persistSettings();
  showToast('Configurações restauradas ao padrão.', 'success');
}

/* ===========================================
   THEME / APPEARANCE
   =========================================== */
function getActiveColors() {
  if (settings.theme === 'custom') {
    return { bg: settings.customBg, text: settings.customText };
  }
  return THEMES[settings.theme] || THEMES.light;
}

function applyAppChromeTheme() {
  const { bg, text } = getActiveColors();
  const theme = settings.theme;

  document.documentElement.style.setProperty('--reader-page-bg', bg);
  document.documentElement.style.setProperty('--reader-text', text);
  document.documentElement.style.setProperty('--reader-brightness', `${settings.brightness}%`);
  document.documentElement.style.setProperty('--reader-max-width', `${settings.maxWidth}px`);

  const setVars = (vars) => {
    for (const [k, v] of Object.entries(vars)) {
      document.documentElement.style.setProperty(k, v);
    }
  };

  const common = {
    light: {
      '--reader-bg': '#f6f5f1', '--app-bg': '#f6f5f1', '--app-bg-subtle': '#efeeea',
      '--app-surface': '#ffffff', '--app-surface-2': '#fbfaf7',
      '--app-border': '#e3e1db', '--app-border-strong': '#cfcac0',
      '--app-text': '#1f1e1b', '--app-text-muted': '#6a6862', '--app-text-soft': '#8a8780',
      '--app-accent': '#2f6f5e', '--app-accent-hover': '#25584b', '--app-accent-pale': '#e7f1ee',
      '--app-danger': '#b54a3c', '--app-danger-pale': '#fbefed',
      '--app-control-bg': '#ffffff', '--app-control-bg-alt': '#efeeea',
      '--app-control-track': '#d9d7d2', '--app-control-thumb-border': '#ffffff',
      '--app-overlay-bg': 'rgba(246,245,241,0.92)', '--app-muted-surface': '#eceae5',
      '--app-hover': 'rgba(0,0,0,0.035)', 'color-scheme': 'light',
    },
    sepia: {
      '--reader-bg': '#efe6d2', '--app-bg': '#f3ecde', '--app-bg-subtle': '#eee5d3',
      '--app-surface': '#fbf7ef', '--app-surface-2': '#f7f1e4',
      '--app-border': '#ddd2ba', '--app-border-strong': '#c9bda2',
      '--app-text': '#3f352b', '--app-text-muted': '#6e6256', '--app-text-soft': '#85796d',
      '--app-accent': '#5a7a57', '--app-accent-hover': '#4a6848', '--app-accent-pale': '#e6eee4',
      '--app-danger': '#b54a3c', '--app-danger-pale': '#f8ece8',
      '--app-control-bg': '#fbf7ef', '--app-control-bg-alt': '#eee5d3',
      '--app-control-track': '#d6ccb6', '--app-control-thumb-border': '#fbf7ef',
      '--app-overlay-bg': 'rgba(243,236,222,0.94)', '--app-muted-surface': '#e9e0cc',
      '--app-hover': 'rgba(63,53,43,0.05)', 'color-scheme': 'light',
    },
    cream: {
      '--reader-bg': '#f5f0e6', '--app-bg': '#f8f4ea', '--app-bg-subtle': '#f0eadf',
      '--app-surface': '#fffdf8', '--app-surface-2': '#faf6ee',
      '--app-border': '#e6dcc8', '--app-border-strong': '#d2c5a8',
      '--app-text': '#3a3328', '--app-text-muted': '#6f6658', '--app-text-soft': '#8a8072',
      '--app-accent': '#8a6a3d', '--app-accent-hover': '#755731', '--app-accent-pale': '#f3eadc',
      '--app-danger': '#b54a3c', '--app-danger-pale': '#fbefed',
      '--app-control-bg': '#fffdf8', '--app-control-bg-alt': '#f0eadf',
      '--app-control-track': '#ddd2bc', '--app-control-thumb-border': '#fffdf8',
      '--app-overlay-bg': 'rgba(248,244,234,0.94)', '--app-muted-surface': '#ece4d4',
      '--app-hover': 'rgba(58,51,40,0.05)', 'color-scheme': 'light',
    },
    gray: {
      '--reader-bg': '#3f3f3f', '--app-bg': '#2f2f2f', '--app-bg-subtle': '#383838',
      '--app-surface': '#3a3a3a', '--app-surface-2': '#404040',
      '--app-border': '#555555', '--app-border-strong': '#6a6a6a',
      '--app-text': '#eceae7', '--app-text-muted': '#cfcfca', '--app-text-soft': '#a8a8a3',
      '--app-accent': '#9fd3bf', '--app-accent-hover': '#b7e2d2', '--app-accent-pale': '#33413c',
      '--app-danger': '#f08a7d', '--app-danger-pale': '#4a2f2d',
      '--app-control-bg': '#444444', '--app-control-bg-alt': '#333333',
      '--app-control-track': '#666666', '--app-control-thumb-border': '#3a3a3a',
      '--app-overlay-bg': 'rgba(47,47,47,0.94)', '--app-muted-surface': '#4a4a4a',
      '--app-hover': 'rgba(255,255,255,0.06)', 'color-scheme': 'dark',
    },
    dark: {
      '--reader-bg': '#181818', '--app-bg': '#141414', '--app-bg-subtle': '#1d1d1d',
      '--app-surface': '#1a1a1a', '--app-surface-2': '#1e1e1e',
      '--app-border': '#333330', '--app-border-strong': '#4a4a46',
      '--app-text': '#e6e4df', '--app-text-muted': '#b0aea8', '--app-text-soft': '#8f8d88',
      '--app-accent': '#7fc5a9', '--app-accent-hover': '#98d6be', '--app-accent-pale': '#1f332d',
      '--app-danger': '#e07a6d', '--app-danger-pale': '#3a2523',
      '--app-control-bg': '#242424', '--app-control-bg-alt': '#2a2a2a',
      '--app-control-track': '#4a4a46', '--app-control-thumb-border': '#1a1a1a',
      '--app-overlay-bg': 'rgba(20,20,20,0.94)', '--app-muted-surface': '#2a2a2a',
      '--app-hover': 'rgba(255,255,255,0.06)', 'color-scheme': 'dark',
    },
    forest: {
      '--reader-bg': '#1a241f', '--app-bg': '#16201b', '--app-bg-subtle': '#1d2923',
      '--app-surface': '#1c2722', '--app-surface-2': '#21302a',
      '--app-border': '#34453d', '--app-border-strong': '#4a6156',
      '--app-text': '#e3ebe5', '--app-text-muted': '#b7c7be', '--app-text-soft': '#8fa39a',
      '--app-accent': '#9bcf9a', '--app-accent-hover': '#b6e0b5', '--app-accent-pale': '#25382d',
      '--app-danger': '#e08a7f', '--app-danger-pale': '#3d2a28',
      '--app-control-bg': '#22302a', '--app-control-bg-alt': '#273630',
      '--app-control-track': '#4a6156', '--app-control-thumb-border': '#1c2722',
      '--app-overlay-bg': 'rgba(22,32,27,0.94)', '--app-muted-surface': '#2a3832',
      '--app-hover': 'rgba(255,255,255,0.06)', 'color-scheme': 'dark',
    },
    navy: {
      '--reader-bg': '#141d2a', '--app-bg': '#111926', '--app-bg-subtle': '#182233',
      '--app-surface': '#172131', '--app-surface-2': '#1c2940',
      '--app-border': '#2f405a', '--app-border-strong': '#445a7a',
      '--app-text': '#e4eaf1', '--app-text-muted': '#b9c7d8', '--app-text-soft': '#93a5bb',
      '--app-accent': '#8fc2ff', '--app-accent-hover': '#add4ff', '--app-accent-pale': '#21324a',
      '--app-danger': '#f08a7d', '--app-danger-pale': '#3f2a2f',
      '--app-control-bg': '#1d2a3d', '--app-control-bg-alt': '#22324a',
      '--app-control-track': '#445a7a', '--app-control-thumb-border': '#172131',
      '--app-overlay-bg': 'rgba(17,25,38,0.94)', '--app-muted-surface': '#24344a',
      '--app-hover': 'rgba(255,255,255,0.06)', 'color-scheme': 'dark',
    },
  };

  const selected = common[theme] || common.light;
  setVars(selected);

  // Custom theme: keep app chrome neutral but use custom colors in the reading page.
  if (theme === 'custom') {
    setVars(common.light);
    document.documentElement.style.setProperty('--reader-bg', '#efeeea');
  }

  // Ensure color-scheme is applied on root (helps native form controls)
  const scheme = (common[theme] && common[theme]['color-scheme']) || 'light';
  document.documentElement.style.colorScheme = theme === 'custom' ? 'light' : scheme;

  document.body.classList.toggle('app-high-contrast', !!settings.highContrast);
}

function getReaderStylesheet() {
  const { bg, text } = getActiveColors();
  const fontFamily = settings.fontFamily || DEFAULT_SETTINGS.fontFamily;
  const fontSize = clamp(Number(settings.fontSize) || 19, 12, 40);
  const lineHeight = clamp(Number(settings.lineHeight) || 1.75, 1.2, 2.6);
  const letterSpacing = clamp(Number(settings.letterSpacing) || 0, -1, 5);
  const paragraphSpacing = clamp(Number(settings.paragraphSpacing) || 0, 0, 3);
  const textAlign = ['left', 'justify', 'center'].includes(settings.textAlign) ? settings.textAlign : 'left';
  const fontWeight = clamp(Number(settings.fontWeight) || 400, 300, 900);
  const fontStyle = settings.italic ? 'italic' : 'normal';
  const hyphens = settings.hyphens ? 'auto' : 'manual';
  const margin = clamp(Number(settings.margin) || 48, 16, 120);
  const highContrastExtra = settings.highContrast
    ? 'body { text-rendering: optimizeLegibility; } img, svg, video { filter: contrast(1.05); }'
    : '';

  // Use !important to override publisher styles where appropriate for readability controls.
  return {
    'html': {
      'background': `${bg} !important`,
    },
    'body': {
      'background': `${bg} !important`,
      'color': `${text} !important`,
      'font-family': `${fontFamily} !important`,
      'font-size': `${fontSize}px !important`,
      'line-height': `${lineHeight} !important`,
      'letter-spacing': `${letterSpacing}px !important`,
      'font-weight': `${fontWeight} !important`,
      'font-style': `${fontStyle} !important`,
      'padding': `24px ${margin}px 32px ${margin}px !important`,
      'margin': '0 !important',
      'text-align': `${textAlign} !important`,
      'hyphens': `${hyphens} !important`,
      '-webkit-hyphens': `${hyphens} !important`,
      'word-wrap': 'break-word',
      'overflow-wrap': 'break-word',
    },
    'p': {
      'font-family': `${fontFamily} !important`,
      'font-size': '1em !important',
      'line-height': `${lineHeight} !important`,
      'letter-spacing': `${letterSpacing}px !important`,
      'font-weight': `${fontWeight} !important`,
      'font-style': `${fontStyle} !important`,
      'text-align': `${textAlign} !important`,
      'margin-top': '0 !important',
      'margin-bottom': `${paragraphSpacing}em !important`,
      'hyphens': `${hyphens} !important`,
      '-webkit-hyphens': `${hyphens} !important`,
    },
    'li': {
      'font-family': `${fontFamily} !important`,
      'line-height': `${lineHeight} !important`,
      'letter-spacing': `${letterSpacing}px !important`,
      'text-align': `${textAlign} !important`,
    },
    'div, span, section, article, main, aside, blockquote, dd, dt, figcaption': {
      'font-family': `${fontFamily} !important`,
      'line-height': `${lineHeight} !important`,
      'letter-spacing': `${letterSpacing}px !important`,
    },
    'h1, h2, h3, h4, h5, h6': {
      'font-family': `${fontFamily} !important`,
      'color': `${text} !important`,
      'line-height': '1.3 !important',
      'text-align': 'left !important',
      'hyphens': 'none !important',
    },
    'a': {
      'color': `${({ dark: '#8fd3bf', gray: '#b7e6d4', forest: '#a8d9a7', navy: '#9fcbff', sepia: '#7a6242', cream: '#8a6a3d', light: '#2f6f5e', custom: '#2f6f5e' })[settings.theme] || '#2f6f5e'} !important`,
    },
    'img, svg, video': {
      'max-width': '100% !important',
      'height': 'auto !important',
    },
    'pre': {
      'white-space': 'pre-wrap !important',
      'word-wrap': 'break-word !important',
      'overflow-x': 'auto !important',
    },
    'code': {
      'white-space': 'pre-wrap !important',
    },
    'blockquote': {
      'border-left-color': `${['dark','gray','forest','navy'].includes(settings.theme) ? '#6a6a6a' : '#cfcac0'} !important`,
    },
    'table': {
      'max-width': '100% !important',
    },
  };
}

function applyAppearance() {
  applyAppChromeTheme();

  if (!rendition) return;

  // Register/update the default theme
  try {
    rendition.themes.default(getReaderStylesheet());
  } catch (err) {
    console.warn('Falha ao aplicar tema ao livro:', err);
  }

  // Apply font size via epub.js API too (helps with some books)
  try {
    rendition.themes.fontSize(`${settings.fontSize}px`);
  } catch {
    // ignore
  }

  // Apply spread (columns)
  applySpread();

  // Re-inject font faces into already loaded contents
  try {
    rendition.getContents().forEach((contents) => {
      injectFontsIntoContents(contents);
      // Also nudge the body styles directly for stubborn books
      applyInlineBodyStyles(contents);
    });
  } catch {
    // ignore
  }
}

function applyInlineBodyStyles(contents) {
  const doc = contents?.document;
  if (!doc || !doc.body) return;
  const { bg, text } = getActiveColors();
  const margin = clamp(Number(settings.margin) || 48, 16, 120);
  const body = doc.body;
  body.style.background = bg;
  body.style.color = text;
  body.style.paddingLeft = margin + 'px';
  body.style.paddingRight = margin + 'px';
}

function applySpread() {
  if (!rendition) return;
  const wide = window.innerWidth >= 1100;
  const wantTwo = settings.columns === 2 && wide;
  try {
    if (wantTwo) {
      rendition.spread('auto', 900);
    } else {
      rendition.spread('none');
    }
  } catch (err) {
    console.warn('Falha ao aplicar layout de colunas:', err);
  }
}

/* ===========================================
   UI SYNC
   =========================================== */
function syncControls() {
  // Theme swatches
  dom.themeSwatches.querySelectorAll('.theme-swatch').forEach((btn) => {
    const active = btn.dataset.theme === settings.theme;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  dom.customColors.classList.toggle('is-visible', settings.theme === 'custom');
  dom.textColor.value = settings.customText;
  dom.bgColor.value = settings.customBg;
  dom.textColorHex.textContent = settings.customText;
  dom.bgColorHex.textContent = settings.customBg;
  const swatchCustom = document.getElementById('swatch-custom-preview');
  if (swatchCustom) {
    swatchCustom.style.background = `linear-gradient(135deg, ${settings.customBg} 0%, ${settings.customBg} 48%, ${settings.customText} 49%, ${settings.customText} 51%, ${settings.customBg} 52%, ${settings.customBg} 100%)`;
  }

  // Font family
  ensureFontOptionExists(settings.fontFamily);
  dom.fontFamily.value = settings.fontFamily;

  // Sliders & numbers
  dom.fontSize.value = String(settings.fontSize);
  dom.fontSizeNumber.value = String(settings.fontSize);
  dom.lineHeight.value = String(settings.lineHeight);
  dom.lineHeightValue.textContent = Number(settings.lineHeight).toFixed(2).replace(/\.00$/, '.0').replace(/(\.\d)0$/, '$1');
  dom.letterSpacing.value = String(settings.letterSpacing);
  dom.letterSpacingValue.textContent = `${Number(settings.letterSpacing).toFixed(1).replace(/\.0$/, '')} px`;
  dom.paragraphSpacing.value = String(settings.paragraphSpacing);
  dom.paragraphSpacingValue.textContent = `${Number(settings.paragraphSpacing).toFixed(1).replace(/\.0$/, '')} em`;
  dom.fontWeight.value = String(settings.fontWeight);
  dom.fontWeightValue.textContent = String(settings.fontWeight);
  dom.margins.value = String(settings.margin);
  dom.marginsValue.textContent = `${settings.margin} px`;
  dom.maxWidth.value = String(settings.maxWidth);
  dom.maxWidthValue.textContent = `${settings.maxWidth} px`;
  dom.brightness.value = String(settings.brightness);
  dom.brightnessValue.textContent = `${settings.brightness}%`;

  // Toggles
  dom.italic.checked = !!settings.italic;
  dom.hyphens.checked = !!settings.hyphens;
  dom.highContrast.checked = !!settings.highContrast;

  // Segmented
  syncSegmented(dom.alignSegmented, 'align', settings.textAlign);
  syncSegmented(dom.columnsSegmented, 'columns', String(settings.columns));
}

function syncSegmented(container, attr, value) {
  container.querySelectorAll('.segmented-btn').forEach((btn) => {
    const btnValue = btn.dataset[attr];
    btn.setAttribute('aria-pressed', btnValue === value ? 'true' : 'false');
  });
}

function ensureFontOptionExists(value) {
  if (!value) return;
  const exists = Array.from(dom.fontFamily.options).some((opt) => opt.value === value);
  if (exists) return;

  // Keep the saved selection even if the imported font hasn't been loaded into the list yet.
  // Add a temporary option so the select reflects the saved preference.
  const group = dom.importedFontsOptgroup;
  if (!group) return;
  const placeholder = group.querySelector('[data-placeholder]');
  if (placeholder) placeholder.hidden = true;

  const temp = document.createElement('option');
  temp.value = value;
  temp.textContent = 'Fonte salva (carregando...)';
  temp.dataset.tempFont = 'true';
  group.appendChild(temp);
}

/* ===========================================
   FONTS UI
   =========================================== */
function refreshFontSelect() {
  const group = dom.importedFontsOptgroup;
  // Remove all existing options except placeholder
  Array.from(group.querySelectorAll('option:not([data-placeholder])')).forEach((o) => o.remove());
  const placeholder = group.querySelector('[data-placeholder]');
  const fonts = getFonts();

  if (fonts.length === 0) {
    if (placeholder) {
      placeholder.hidden = false;
      placeholder.disabled = true;
    }
  } else {
    if (placeholder) placeholder.hidden = true;
    for (const font of fonts) {
      const opt = document.createElement('option');
      opt.value = getFontFamilyValue(font);
      opt.textContent = `${font.name}`;
      opt.dataset.fontId = font.id;
      group.appendChild(opt);
    }
  }

  // Make sure current value is valid
  const currentExists = Array.from(dom.fontFamily.options).some((o) => o.value === settings.fontFamily);
  if (!currentExists) {
    settings.fontFamily = DEFAULT_SETTINGS.fontFamily;
    persistSettings();
  }
  dom.fontFamily.value = settings.fontFamily;
}

function renderImportedFontsList() {
  const list = dom.importedFontsList;
  list.innerHTML = '';
  const fonts = getFonts();

  for (const font of fonts) {
    const item = document.createElement('div');
    item.className = 'font-item';

    const info = document.createElement('div');
    info.className = 'font-item-info';

    const name = document.createElement('p');
    name.className = 'font-item-name';
    name.textContent = font.name;
    name.title = font.name;

    const preview = document.createElement('p');
    preview.className = 'font-item-preview';
    preview.textContent = 'Aa Bb Cc 123 — A rápida raposa marrom.';
    preview.style.fontFamily = getFontFamilyValue(font);

    info.appendChild(name);
    info.appendChild(preview);

    const actions = document.createElement('div');
    actions.className = 'font-item-actions';

    const useBtn = document.createElement('button');
    useBtn.className = 'font-action-btn';
    useBtn.type = 'button';
    useBtn.textContent = 'Usar';
    useBtn.addEventListener('click', () => {
      updateSetting({ fontFamily: getFontFamilyValue(font) });
      showToast(`Fonte "${font.name}" aplicada.`, 'success', 1800);
    });

    const removeBtn = document.createElement('button');
    removeBtn.className = 'font-action-btn danger';
    removeBtn.type = 'button';
    removeBtn.textContent = 'Remover';
    removeBtn.addEventListener('click', async () => {
      await handleRemoveFont(font.id);
    });

    actions.appendChild(useBtn);
    actions.appendChild(removeBtn);
    item.appendChild(info);
    item.appendChild(actions);
    list.appendChild(item);
  }
}

async function handleImportFont(file) {
  if (!file) return;
  clearFontMessage();
  dom.btnImportFont.disabled = true;
  showFontMessage('Importando fonte...');
  try {
    const record = await importFontFile(file);
    refreshFontSelect();
    renderImportedFontsList();
    // Apply immediately
    updateSetting({ fontFamily: getFontFamilyValue(record) });
    showFontMessage(`Fonte "${record.name}" importada e aplicada.`, 'success');
    showToast(`Fonte "${record.name}" importada.`, 'success');
  } catch (err) {
    console.error(err);
    showFontMessage(err.message || 'Não foi possível importar a fonte.', 'error');
    showToast(err.message || 'Não foi possível importar a fonte.', 'error', 4200);
  } finally {
    dom.btnImportFont.disabled = false;
    dom.fontInput.value = '';
  }
}

async function handleRemoveFont(fontId) {
  const fonts = getFonts();
  const font = fonts.find((f) => f.id === fontId);
  if (!font) return;
  const confirmed = window.confirm(`Remover a fonte "${font.name}"? Ela será excluída deste navegador.`);
  if (!confirmed) return;

  try {
    const familyValue = getFontFamilyValue(font);
    await removeFont(fontId);
    refreshFontSelect();
    renderImportedFontsList();

    // If it was the active font, fall back to default
    if (settings.fontFamily === familyValue) {
      updateSetting({ fontFamily: DEFAULT_SETTINGS.fontFamily });
      showToast(`Fonte removida. A fonte padrão foi restaurada.`, 'success');
    } else {
      applyAppearance(); // re-inject font faces into epub
      showToast(`Fonte "${font.name}" removida.`, 'success');
    }
  } catch (err) {
    console.error(err);
    showToast('Não foi possível remover a fonte.', 'error');
  }
}

/* ===========================================
   BOOK LOADING & RENDERING
   =========================================== */
function showReaderUI(hasBook) {
  dom.emptyState.classList.toggle('is-hidden', hasBook);
  dom.readerFrame.classList.toggle('is-visible', hasBook);
  dom.readerFooterWrap.classList.toggle('is-visible', hasBook);
  dom.readerFooterWrap.setAttribute('aria-hidden', hasBook ? 'false' : 'true');
  if (!hasBook) dom.readerFooterWrap.classList.remove('is-peek-visible');
}

function setProgressBarPeek(visible) {
  if (!dom.readerFooterWrap.classList.contains('is-visible')) return;
  dom.readerFooterWrap.classList.toggle('is-peek-visible', !!visible);
}

function toggleProgressBarPeek() {
  if (!dom.readerFooterWrap.classList.contains('is-visible')) return;
  dom.readerFooterWrap.classList.toggle('is-peek-visible');
}

function setBookMeta({ title, author, coverUrl }) {
  currentBookMeta = { title: title || '', author: author || '', coverUrl: coverUrl || null };
  dom.bookTitle.textContent = title || 'Sem título';
  dom.bookAuthor.textContent = author || 'Autor desconhecido';
  dom.tocBookTitle.textContent = title || 'Sem título';
  dom.tocBookAuthor.textContent = author || 'Autor desconhecido';

  if (coverUrl) {
    dom.bookCover.src = coverUrl;
    dom.bookCover.classList.add('is-visible');
    dom.bookCover.onload = () => { /* noop */ };
    dom.bookCover.onerror = () => {
      dom.bookCover.classList.remove('is-visible');
      dom.bookCover.removeAttribute('src');
    };
  } else {
    dom.bookCover.classList.remove('is-visible');
    dom.bookCover.removeAttribute('src');
  }
}

function clearToc() {
  dom.tocList.innerHTML = '<li class="toc-empty">Abra um livro para ver o sumário.</li>';
}

function flattenToc(items, depth = 0, out = []) {
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    out.push({ ...item, depth });
    if (Array.isArray(item.subitems) && item.subitems.length) {
      flattenToc(item.subitems, depth + 1, out);
    }
  }
  return out;
}

function renderToc() {
  const flat = flattenToc(tocItems);
  dom.tocList.innerHTML = '';
  if (!flat.length) {
    dom.tocList.innerHTML = '<li class="toc-empty">Este livro não possui sumário.</li>';
    return;
  }

  for (const item of flat) {
    const li = document.createElement('li');
    li.className = 'toc-item';
    if (item.depth === 1) li.classList.add('toc-item-sub');
    if (item.depth >= 2) li.classList.add('toc-item-sub-sub');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toc-item-btn';
    btn.textContent = item.label ? String(item.label).trim() : 'Sem título';
    btn.dataset.href = item.href || '';
    btn.title = item.label ? String(item.label).trim() : '';
    btn.addEventListener('click', async () => {
      if (!rendition || !item.href) return;
      try {
        await rendition.display(item.href);
        // Close TOC on small screens
        if (window.innerWidth <= 1024) setSidebarOpen('toc', false);
      } catch (err) {
        console.error('Erro ao navegar para capítulo:', err);
        showToast('Não foi possível abrir este capítulo.', 'error');
      }
    });

    li.appendChild(btn);
    dom.tocList.appendChild(li);
  }
}

function updateActiveToc(href) {
  const current = normalizeHref(href);
  const buttons = dom.tocList.querySelectorAll('.toc-item-btn');
  let matched = false;
  buttons.forEach((btn) => {
    const btnHref = normalizeHref(btn.dataset.href || '');
    const isActive = !!current && (btnHref === current || current.startsWith(btnHref) || btnHref.startsWith(current));
    if (isActive && !matched) {
      btn.classList.add('is-active');
      matched = true;
    } else if (isActive && matched) {
      // keep first match only
      btn.classList.remove('is-active');
    } else {
      btn.classList.remove('is-active');
    }
  });
}

function normalizeHref(href) {
  if (!href) return '';
  // Remove fragment
  let h = String(href).split('#')[0];
  // Some hrefs include full paths; keep the tail
  try {
    h = decodeURIComponent(h);
  } catch {
    // ignore
  }
  return h.replace(/^\.\//, '').trim().toLowerCase();
}

async function openEpubFile(file) {
  if (!file) return;

  const name = (file.name || '').toLowerCase();
  if (!name.endsWith('.epub')) {
    showToast('Selecione um arquivo com extensão .epub.', 'error');
    return;
  }

  if (typeof ePub === 'undefined') {
    showToast('A biblioteca de leitura (epub.js) não foi carregada. Verifique a pasta vendor/.', 'error', 5000);
    return;
  }

  setLoading(true);
  try {
    const arrayBuffer = await file.arrayBuffer();
    await loadBookFromArrayBuffer(arrayBuffer, file);
  } catch (err) {
    console.error('Erro ao abrir EPUB:', err);
    setLoading(false);
    showToast('Não foi possível abrir este EPUB. O arquivo pode estar corrompido ou ser incompatível.', 'error', 5000);
  }
}

async function destroyCurrentBook() {
  // Save current position before tearing down
  saveCurrentPositionNow();

  if (rendition) {
    try { rendition.destroy(); } catch { /* ignore */ }
    rendition = null;
  }
  if (book) {
    try { book.destroy(); } catch { /* ignore */ }
    book = null;
  }
  currentBookId = null;
  currentLocationsReady = false;
  tocItems = [];
  dom.viewer.innerHTML = '';
  clearToc();
  setProgress(0, '—');
  dom.progressSlider.value = '0';
  dom.progressSlider.disabled = true;
}

async function goHome() {
  await destroyCurrentBook();
  currentBookMeta = { title: '', author: '', coverUrl: null };
  dom.bookTitle.textContent = 'Nenhum livro aberto';
  dom.bookAuthor.textContent = 'Abra um arquivo .epub para começar';
  dom.tocBookTitle.textContent = '—';
  dom.tocBookAuthor.textContent = '—';
  dom.bookCover.classList.remove('is-visible');
  dom.bookCover.removeAttribute('src');
  dom.progressPercent.textContent = '0%';
  dom.progressLocation.textContent = '—';
  showReaderUI(false);
  clearToc();
  setSidebarOpen('toc', false);
  await renderRecents();
}

async function loadBookFromArrayBuffer(arrayBuffer, file) {
  await destroyCurrentBook();

  // Basic validation: EPUB is a zip (starts with PK)
  const header = new Uint8Array(arrayBuffer.slice(0, 4));
  const isZip = header[0] === 0x50 && header[1] === 0x4B;
  if (!isZip) {
    setLoading(false);
    throw new Error('Arquivo não é um EPUB/ZIP válido.');
  }

  book = ePub(arrayBuffer);
  currentBookId = null;

  // Wait for book ready
  await book.ready;

  // Metadata
  const metadata = await book.loaded.metadata;
  currentBookId = getBookKey(book, file);

  // Cover
  let coverUrl = null;
  try {
    const coverPath = await book.coverUrl();
    coverUrl = coverPath || null;
  } catch {
    coverUrl = null;
  }

  setBookMeta({
    title: metadata?.title || file.name.replace(/\.epub$/i, ''),
    author: metadata?.creator || '',
    coverUrl,
  });

  // TOC
  try {
    const nav = await book.loaded.navigation;
    tocItems = Array.isArray(nav?.toc) ? nav.toc : [];
  } catch {
    tocItems = [];
  }
  renderToc();

  // Render
  rendition = book.renderTo(dom.viewer, {
    width: '100%',
    height: '100%',
    spread: 'none',
    flow: 'paginated',
    manager: 'default',
    allowScriptedContent: false,
  });

  // Register font injection hook
  rendition.hooks.content.register((contents) => {
    injectFontsIntoContents(contents);
    applyInlineBodyStyles(contents);
    try {
      contents.document.addEventListener('click', (e) => {
        // Don't toggle when clicking links inside the book
        if (e.target && e.target.closest && e.target.closest('a')) return;
        window.dispatchEvent(new CustomEvent('reader:page-click'));
      });
    } catch { /* ignore */ }
  });

  // Apply appearance before displaying
  applyAppearance();

  // Events
  rendition.on('relocated', handleRelocated);
  rendition.on('rendered', (section) => {
    // Re-apply to be safe (some books override styles)
    try {
      rendition.getContents().forEach((contents) => {
        injectFontsIntoContents(contents);
        applyInlineBodyStyles(contents);
      });
    } catch { /* ignore */ }
    if (section?.href) updateActiveToc(section.href);
  });

  rendition.on('displayError', (err) => {
    console.error('Erro ao renderizar seção:', err);
  });

  // Keyboard inside iframe
  rendition.on('keyup', (event) => {
    handleKeydown(event);
  });

  // Make reader visible before display so epub.js can calculate layout correctly.
  showReaderUI(true);
  await new Promise((resolve) => requestAnimationFrame(() => resolve()));

  // Restore position
  const saved = findSavedPosition(currentBookId, file);
  const startCfi = saved?.cfi || undefined;

  let displayed = false;
  try {
    if (startCfi) {
      await rendition.display(startCfi);
      displayed = true;
    }
  } catch (err) {
    console.warn('Falha ao restaurar posição por CFI, tentando href/início:', err);
  }

  if (!displayed && saved?.href) {
    try {
      await rendition.display(saved.href);
      displayed = true;
    } catch (err) {
      console.warn('Falha ao restaurar posição por href:', err);
    }
  }

  if (!displayed) {
    await rendition.display();
  }

  // Force a resize after display to avoid blank rendering on some mobile/layout cases.
  try { rendition.resize(); } catch { /* ignore */ }
  setTimeout(() => { try { rendition?.resize(); } catch { /* ignore */ } }, 120);

  setLoading(false);
  dom.progressSlider.disabled = false;

  // Save last opened meta
  saveJson(LAST_BOOK_KEY, {
    title: currentBookMeta.title,
    author: currentBookMeta.author,
    bookId: currentBookId,
    openedAt: Date.now(),
  });

  // Generate locations for progress (async)
  generateLocations();

  // On small screens, close sidebars to focus reading
  if (window.innerWidth <= 1024) {
    setSidebarOpen('toc', false);
  }

  // Focus reader for keyboard navigation
  dom.readerFrame.focus({ preventScroll: true });

  showToast('Livro aberto com sucesso.', 'success', 1800);

  // Save to recent books (local browser cache/IndexedDB)
  saveRecentFromOpen({
    bookId: currentBookId,
    file,
    title: currentBookMeta.title,
    author: currentBookMeta.author,
    coverUrl,
    arrayBuffer,
  }).then(() => renderRecents()).catch((err) => console.warn('Falha ao salvar recente:', err));
}

async function generateLocations() {
  if (!book) return;
  currentLocationsReady = false;
  try {
    // Use a reasonable char break for pagination
    await book.locations.generate(1024);
    currentLocationsReady = true;
    // Refresh progress display based on current location
    const current = rendition?.currentLocation();
    if (current) handleRelocated(current);
  } catch (err) {
    console.warn('Não foi possível gerar localizações para progresso:', err);
    currentLocationsReady = false;
  }
}

/* ===========================================
   NAVIGATION & PROGRESS
   =========================================== */
function saveCurrentPositionNow() {
  if (!rendition || !currentBookId) return;
  try {
    const location = rendition.currentLocation();
    const cfi = location?.start?.cfi || '';
    const href = location?.start?.href || '';
    if (!cfi) return;
    let percent = 0;
    if (currentLocationsReady && book?.locations?.total > 0) {
      try { percent = (book.locations.percentageFromCfi(cfi) || 0) * 100; } catch { percent = 0; }
    }
    savePosition(currentBookId, {
      cfi,
      href,
      percent: clamp(percent, 0, 100),
      title: currentBookMeta.title,
    });
  } catch {
    // ignore
  }
}

function handleRelocated(location) {
  if (!location || !book) return;

  const cfi = location?.start?.cfi || '';
  const href = location?.start?.href || '';
  if (href) updateActiveToc(href);

  // Progress
  let percent = 0;
  if (currentLocationsReady && cfi && book.locations && book.locations.total > 0) {
    try {
      percent = book.locations.percentageFromCfi(cfi) || 0;
    } catch {
      percent = 0;
    }
  } else if (book?.spine?.items?.length && typeof location?.start?.index === 'number') {
    // Fallback: spine index based progress
    const total = book.spine.items.length;
    percent = total > 1 ? location.start.index / (total - 1) : 0;
  }
  percent = clamp(percent * 100, 0, 100);

  const pageLabel = getPageLabel(location);
  setProgress(percent, pageLabel);

  // Save position
  if (currentBookId && cfi) {
    savePosition(currentBookId, {
      cfi,
      href,
      percent,
      title: currentBookMeta.title,
    });
  }
}

function getPageLabel(location) {
  if (!location?.start) return '—';
  const start = location.start;
  if (currentLocationsReady && book?.locations?.total > 0 && start.cfi) {
    try {
      const locIndex = book.locations.locationFromCfi(start.cfi);
      if (typeof locIndex === 'number' && locIndex >= 0) {
        return `Local ${locIndex + 1} de ${book.locations.total}`;
      }
    } catch {
      // fall through
    }
  }
  if (typeof start.displayed?.page === 'number' && typeof start.displayed?.total === 'number') {
    return `Pág. ${start.displayed.page} de ${start.displayed.total}`;
  }
  if (typeof start.index === 'number') {
    return `Seção ${start.index + 1}`;
  }
  return '—';
}

function setProgress(percent, locationLabel) {
  const p = clamp(percent, 0, 100);
  dom.progressPercent.textContent = formatPercent(p);
  dom.progressLocation.textContent = locationLabel || '—';
  const sliderVal = Math.round((p / 100) * 1000);
  if (!isApplyingLocation) dom.progressSlider.value = String(sliderVal);
  dom.progressSlider.style.setProperty('--progress', `${p}%`);
}

async function goPrev() {
  if (!rendition) return;
  try { await rendition.prev(); } catch (err) { console.warn(err); }
}

async function goNext() {
  if (!rendition) return;
  try { await rendition.next(); } catch (err) { console.warn(err); }
}

async function goPrevChapter() {
  if (!book || !rendition) return;
  const current = rendition.currentLocation();
  const currentHref = normalizeHref(current?.start?.href);
  const flat = flattenToc(tocItems);
  if (!flat.length) { await goPrev(); return; }
  const idx = flat.findIndex((item) => normalizeHref(item.href) === currentHref);
  if (idx > 0) {
    await rendition.display(flat[idx - 1].href);
  } else {
    // Go to start of current or previous spine item
    await goPrev();
  }
}

async function goNextChapter() {
  if (!book || !rendition) return;
  const current = rendition.currentLocation();
  const currentHref = normalizeHref(current?.start?.href);
  const flat = flattenToc(tocItems);
  if (!flat.length) { await goNext(); return; }
  const idx = flat.findIndex((item) => normalizeHref(item.href) === currentHref);
  if (idx >= 0 && idx < flat.length - 1) {
    await rendition.display(flat[idx + 1].href);
  } else {
    await goNext();
  }
}

async function seekToPercent(percent0to100) {
  if (!book || !rendition) return;
  const p = clamp(percent0to100, 0, 100) / 100;

  if (currentLocationsReady && book.locations && book.locations.total > 0) {
    try {
      const cfi = book.locations.cfiFromPercentage(p);
      if (cfi) {
        isApplyingLocation = true;
        await rendition.display(cfi);
        isApplyingLocation = false;
        return;
      }
    } catch (err) {
      console.warn('Falha ao navegar por percentual:', err);
      isApplyingLocation = false;
    }
  }

  // Fallback: jump by spine index
  const spineItems = book.spine?.spineItems || book.spine?.items || [];
  if (spineItems.length > 0) {
    const index = clamp(Math.round(p * (spineItems.length - 1)), 0, spineItems.length - 1);
    const item = spineItems[index];
    if (item?.href) {
      isApplyingLocation = true;
      try { await rendition.display(item.href); } catch { /* ignore */ }
      isApplyingLocation = false;
    }
  }
}

/* ===========================================
   SIDEBARS
   =========================================== */
function setSidebarOpen(which, open) {
  const panel = which === 'toc' ? dom.tocPanel : dom.appearancePanel;
  const btn = which === 'toc' ? dom.btnToc : dom.btnAppearance;
  panel.setAttribute('aria-hidden', open ? 'false' : 'true');
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  btn.classList.toggle('is-active', open);
  syncBackdrop();
}

function toggleSidebar(which) {
  const panel = which === 'toc' ? dom.tocPanel : dom.appearancePanel;
  const isOpen = panel.getAttribute('aria-hidden') === 'false';
  // On small screens, close the other panel
  if (!isOpen && window.innerWidth <= 1280) {
    const other = which === 'toc' ? 'appearance' : 'toc';
    setSidebarOpen(other, false);
  }
  setSidebarOpen(which, !isOpen);
}

function syncBackdrop() {
  const tocOpen = dom.tocPanel.getAttribute('aria-hidden') === 'false';
  const appearanceOpen = dom.appearancePanel.getAttribute('aria-hidden') === 'false';
  const isMobile = window.innerWidth <= 1024;
  let backdrop = document.getElementById('sidebar-backdrop');
  const host = document.querySelector('.workspace') || document.body;
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'sidebar-backdrop';
    backdrop.className = 'sidebar-backdrop';
    backdrop.addEventListener('click', () => {
      setSidebarOpen('toc', false);
      setSidebarOpen('appearance', false);
    });
    host.appendChild(backdrop);
  } else if (backdrop.parentElement !== host) {
    host.appendChild(backdrop);
  }
  backdrop.classList.toggle('is-visible', isMobile && (tocOpen || appearanceOpen));
}

/* ===========================================
   FULLSCREEN
   =========================================== */
function toggleFullscreen() {
  if (!document.fullscreenElement) {
    const el = document.documentElement;
    if (el.requestFullscreen) {
      el.requestFullscreen().catch((err) => {
        console.warn('Fullscreen falhou:', err);
        showToast('Não foi possível entrar em tela cheia neste navegador.', 'error');
      });
    }
  } else {
    if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }
}

function syncFullscreenButton() {
  const active = !!document.fullscreenElement;
  dom.btnFullscreen.classList.toggle('is-active', active);
  dom.btnFullscreen.setAttribute('aria-label', active ? 'Sair da tela cheia' : 'Tela cheia');
  dom.btnFullscreen.title = active ? 'Sair da tela cheia (F)' : 'Tela cheia (F)';
}

/* ===========================================
   KEYBOARD
   =========================================== */
function handleKeydown(event) {
  // Ignore when typing in form controls
  const target = event.target;
  if (isTypingContext(target)) return;

  const key = event.key;
  const ctrl = event.ctrlKey || event.metaKey;
  const alt = event.altKey;

  if (ctrl || alt) return;

  switch (key) {
    case 'ArrowLeft':
      if (rendition) { event.preventDefault(); goPrev(); }
      break;
    case 'ArrowRight':
      if (rendition) { event.preventDefault(); goNext(); }
      break;
    case 'PageUp':
      if (rendition) { event.preventDefault(); goPrev(); }
      break;
    case 'PageDown':
      if (rendition) { event.preventDefault(); goNext(); }
      break;
    case 't':
    case 'T':
      event.preventDefault();
      toggleSidebar('toc');
      break;
    case 'a':
    case 'A':
      event.preventDefault();
      toggleSidebar('appearance');
      break;
    case 'o':
    case 'O':
      event.preventDefault();
      dom.fileInput.click();
      break;
    case 'f':
    case 'F':
      event.preventDefault();
      toggleFullscreen();
      break;
    case 'Escape':
      if (document.fullscreenElement) {
        // let browser handle
      } else {
        let closed = false;
        if (dom.appearancePanel.getAttribute('aria-hidden') === 'false') {
          setSidebarOpen('appearance', false);
          closed = true;
        }
        if (dom.tocPanel.getAttribute('aria-hidden') === 'false') {
          setSidebarOpen('toc', false);
          closed = true;
        }
        if (closed) event.preventDefault();
      }
      break;
    default:
      break;
  }
}

/* ===========================================
   DRAG & DROP
   =========================================== */
function setupDragAndDrop() {
  const stage = dom.readerStage;
  let dragCounter = 0;

  const hasFiles = (e) => {
    if (!e.dataTransfer) return false;
    return Array.from(e.dataTransfer.types || []).includes('Files');
  };

  stage.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragCounter++;
    dom.dropOverlay.classList.add('is-visible');
  });

  stage.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    dom.dropOverlay.classList.add('is-visible');
  });

  stage.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      dom.dropOverlay.classList.remove('is-visible');
    }
  });

  stage.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragCounter = 0;
    dom.dropOverlay.classList.remove('is-visible');
    const file = e.dataTransfer?.files?.[0];
    if (file) await openEpubFile(file);
  });

  // Prevent browser from opening the file when dropped outside
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    if (hasFiles(e) && !stage.contains(e.target)) {
      e.preventDefault();
    }
  });
}

/* ===========================================
   EVENT WIRING
   =========================================== */
function wireEvents() {
  // Open file
  dom.btnOpen.addEventListener('click', () => dom.fileInput.click());
  dom.btnOpenEmpty.addEventListener('click', () => dom.fileInput.click());
  dom.fileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) await openEpubFile(file);
    dom.fileInput.value = '';
  });

  // Sidebars
  dom.btnToc.addEventListener('click', () => toggleSidebar('toc'));
  dom.btnCloseToc.addEventListener('click', () => setSidebarOpen('toc', false));
  dom.btnAppearance.addEventListener('click', () => toggleSidebar('appearance'));
  dom.btnCloseAppearance.addEventListener('click', () => setSidebarOpen('appearance', false));

  // Home
  if (dom.btnHome) {
    dom.btnHome.addEventListener('click', async () => {
      await goHome();
    });
  }

  // Fullscreen
  dom.btnFullscreen.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', syncFullscreenButton);

  // Navigation
  dom.btnPrev.addEventListener('click', goPrev);
  dom.btnNext.addEventListener('click', goNext);
  dom.btnPrevChapter.addEventListener('click', goPrevChapter);
  dom.btnNextChapter.addEventListener('click', goNextChapter);

  // Progress slider
  dom.progressSlider.addEventListener('input', (e) => {
    const p = (Number(e.target.value) / 1000) * 100;
    setProgress(p, dom.progressLocation.textContent);
  });
  dom.progressSlider.addEventListener('change', async (e) => {
    const p = (Number(e.target.value) / 1000) * 100;
    await seekToPercent(p);
  });

  // Theme swatches
  dom.themeSwatches.addEventListener('click', (e) => {
    const btn = e.target.closest('.theme-swatch');
    if (!btn) return;
    const theme = btn.dataset.theme;
    if (!theme) return;
    updateSetting({ theme });
  });

  // Custom colors
  dom.textColor.addEventListener('input', (e) => {
    updateSetting({ customText: sanitizeCssColor(e.target.value, settings.customText), theme: 'custom' }, { syncControls: true });
  });
  dom.bgColor.addEventListener('input', (e) => {
    updateSetting({ customBg: sanitizeCssColor(e.target.value, settings.customBg), theme: 'custom' }, { syncControls: true });
  });

  // Font family
  dom.fontFamily.addEventListener('change', (e) => {
    updateSetting({ fontFamily: e.target.value });
  });

  // Font import
  dom.btnImportFont.addEventListener('click', () => dom.fontInput.click());
  dom.fontInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) await handleImportFont(file);
  });

  // Font size
  dom.fontSize.addEventListener('input', (e) => {
    const val = clamp(Number(e.target.value) || 19, 12, 40);
    updateSetting({ fontSize: val });
  });
  dom.fontSizeNumber.addEventListener('input', (e) => {
    const raw = e.target.value;
    if (raw === '') return;
    const val = clamp(Number(raw) || 19, 12, 40);
    updateSetting({ fontSize: val });
  });
  dom.fontSizeNumber.addEventListener('blur', () => {
    dom.fontSizeNumber.value = String(settings.fontSize);
  });

  // Line height
  dom.lineHeight.addEventListener('input', (e) => {
    updateSetting({ lineHeight: clamp(Number(e.target.value) || 1.75, 1.2, 2.6) });
  });

  // Letter spacing
  dom.letterSpacing.addEventListener('input', (e) => {
    updateSetting({ letterSpacing: clamp(Number(e.target.value) || 0, -1, 5) });
  });

  // Paragraph spacing
  dom.paragraphSpacing.addEventListener('input', (e) => {
    updateSetting({ paragraphSpacing: clamp(Number(e.target.value) || 0, 0, 3) });
  });

  // Alignment
  dom.alignSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-align]');
    if (!btn) return;
    updateSetting({ textAlign: btn.dataset.align });
  });

  // Font weight
  dom.fontWeight.addEventListener('input', (e) => {
    updateSetting({ fontWeight: clamp(Number(e.target.value) || 400, 300, 800) });
  });

  // Italic
  dom.italic.addEventListener('change', (e) => {
    updateSetting({ italic: e.target.checked });
  });

  // Hyphens
  dom.hyphens.addEventListener('change', (e) => {
    updateSetting({ hyphens: e.target.checked });
  });

  // Margins
  dom.margins.addEventListener('input', (e) => {
    updateSetting({ margin: clamp(Number(e.target.value) || 48, 16, 120) });
  });

  // Max width
  dom.maxWidth.addEventListener('input', (e) => {
    updateSetting({ maxWidth: clamp(Number(e.target.value) || 860, 520, 1400) });
  });

  // Columns
  dom.columnsSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-columns]');
    if (!btn) return;
    updateSetting({ columns: Number(btn.dataset.columns) === 2 ? 2 : 1 });
  });

  // Brightness
  dom.brightness.addEventListener('input', (e) => {
    updateSetting({ brightness: clamp(Number(e.target.value) || 100, 50, 120) });
  });

  // High contrast
  dom.highContrast.addEventListener('change', (e) => {
    updateSetting({ highContrast: e.target.checked });
  });

  // Reset
  dom.btnResetAppearance.addEventListener('click', () => {
    const ok = window.confirm('Restaurar todas as configurações de aparência para o padrão?');
    if (ok) resetSettings();
  });

  // Keyboard
  document.addEventListener('keydown', handleKeydown);

  // Persist reading position on exit/tab hide
  window.addEventListener('beforeunload', saveCurrentPositionNow);
  window.addEventListener('pagehide', saveCurrentPositionNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveCurrentPositionNow();
  });

  // Resize: re-apply spread and backdrop
  const onResize = debounce(() => {
    applySpread();
    syncBackdrop();
    // epub.js needs a resize nudge sometimes
    if (rendition) {
      try { rendition.resize(); } catch { /* ignore */ }
    }
  }, 150);
  window.addEventListener('resize', onResize);

  // When focus enters viewer frame, keep it focusable
  dom.viewerWrap.addEventListener('click', () => {
    dom.readerFrame.focus({ preventScroll: true });
  });

  // Toggle progress bar on click/tap in the reading area
  window.addEventListener('reader:page-click', () => {
    toggleProgressBarPeek();
  });
  dom.readerStage.addEventListener('click', (e) => {
    if (e.target.closest('.nav-arrow')) return;
    if (e.target.closest('.reader-footer-wrap')) return;
    if (e.target.closest('button')) return;
    if (e.target.closest('a')) return;
    if (e.target.closest('input')) return;
    if (!dom.readerFooterWrap.classList.contains('is-visible')) return;
    toggleProgressBarPeek();
  });

  // Recents
  if (dom.btnClearRecents) {
    dom.btnClearRecents.addEventListener('click', async () => {
      const ok = window.confirm('Limpar a lista de livros recentes? Os arquivos salvos no cache local serão removidos desta lista.');
      if (!ok) return;
      try {
        const items = await getRecentBooks();
        for (const item of items) await deleteRecentBook(item.id);
        await renderRecents();
        showToast('Lista de recentes limpa.', 'success');
      } catch (err) {
        console.error(err);
        showToast('Não foi possível limpar os recentes.', 'error');
      }
    });
  }
}

/* ===========================================
   INIT
   =========================================== */
async function init() {
  wireEvents();
  setupDragAndDrop();
  syncControls();
  applyAppChromeTheme();
  syncFullscreenButton();
  syncBackdrop();
  showReaderUI(false);
  clearToc();

  // Load saved fonts
  try {
    await loadSavedFonts();
    refreshFontSelect();
    renderImportedFontsList();
    // Re-sync after fonts are available so the saved font selection is preserved.
    syncControls();
    applyAppearance();
  } catch (err) {
    console.error('Erro ao carregar fontes salvas:', err);
    showFontMessage('Não foi possível carregar as fontes salvas.', 'error');
  }

  // Show last opened book info (we can't reopen the file automatically without permission)
  const last = loadJson(LAST_BOOK_KEY, null);
  if (last && last.title) {
    dom.bookAuthor.textContent = `Último livro: ${last.title}. Abra o arquivo para continuar.`;
  }

  // Open TOC by default on wide screens? No, keep clean. Appearance closed by default.
  // But TOC is useful: keep closed initially.
  setSidebarOpen('toc', false);
  setSidebarOpen('appearance', false);

  // Recent books (local cache)
  await renderRecents();

  // Initial responsive adjustments
  applySpread();
}

init().catch((err) => {
  console.error('Erro ao inicializar o aplicativo:', err);
  showToast('Ocorreu um erro ao inicializar o leitor.', 'error', 5000);
});
