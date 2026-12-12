(function (global) {
'use strict';
const { loadJson, saveJson, getPosition, savePosition, loadPositions, getRecentBooks, getRecentBook, saveRecentBook, deleteRecentBook, getAnnotations, saveAnnotation, deleteAnnotation, getVocabulary, saveVocabEntry, deleteVocabEntry, getXRayEntries, saveXRayEntry, deleteXRayEntry } = global.EbookStorage;
const { loadSavedFonts, importFontFile, removeFont, getFonts, getFontFamilyValue, getFontByFamilyValue, getFontById, injectFontsIntoContents, getAllFontFaceCss } = global.EbookFonts;
const { convertToEpubIfNeeded } = global.EbookFormats;


const SUPPORTED_BOOK_EXTENSIONS = ['.epub', '.mobi', '.azw', '.azw3', '.prc', '.txt', '.html', '.htm', '.fb2', '.cbz', '.kfx'];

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
  amoled: { bg: '#000000', text: '#e8e8e8', name: 'AMOLED' },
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
  wordWise: false,
};

/** @type {typeof DEFAULT_SETTINGS} */
let settings = loadSettings();

/* ===========================================
   STATE
   =========================================== */
let book = null;
let rendition = null;
let currentBookId = null;
let currentBookMeta = { title: '', author: '', coverUrl: null, language: '' };
let currentLocationsReady = false;
let isApplyingLocation = false;
let tocItems = [];
let saveLocationTimer = null;
let currentSelection = null; // { cfiRange, text, sectionHref }
let annotationsCache = [];
let appliedAnnotations = []; // snapshot of what is currently drawn in the book (for removal)
let vocabCache = [];
let xrayCache = [];
let activeToolTab = 'lookup';
let lastLookupTerm = '';
let linkBackStack = []; // [{ cfi, originFile, originIds, targetFile, targetFragment }] pages to return to after internal-link jumps (footnotes/endnotes)
let modalOpenedAt = 0; // guards against the synthesized click of the very tap that opened the modal (mobile tap-through)
let topbarHideTimer = null;
let lastTopbarScheduleAt = 0;
let wantScreenWakeLock = false; // true only while a book is open
let screenWakeLock = null; // active WakeLock sentinel, if any
let lastAnnotationOpen = { id: null, at: 0 }; // dedupes epub.js firing annotation handlers on both touchstart and click for one tap

/* ===========================================
   DOM
   =========================================== */
const $ = (id) => document.getElementById(id);

const dom = {
  app: $('app'),
  fileInput: $('file-input'),
  topbar: $('topbar'),
  btnOpen: $('btn-open'),
  btnOpenEmpty: $('btn-open-empty'),
  btnToc: $('btn-toc'),
  btnCloseToc: $('btn-close-toc'),
  btnAppearance: $('btn-appearance'),
  btnCloseAppearance: $('btn-close-appearance'),
  btnSelectionMenuInline: $('btn-selection-menu-inline'),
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
  backToOrigin: $('back-to-origin'),
  btnBackToOrigin: $('btn-back-to-origin'),
  btnDismissBackToOrigin: $('btn-dismiss-back-to-origin'),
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

  // Tools / lookup
  btnSearch: $('btn-search'),
  btnTools: $('btn-tools'),
  toolsPanel: $('tools-panel'),
  btnCloseTools: $('btn-close-tools'),
  toolTabs: Array.from(document.querySelectorAll('[data-tool-tab]')),
  toolPanes: Array.from(document.querySelectorAll('[data-tool-pane]')),
  lookupInput: $('lookup-input'),
  btnLookup: $('btn-lookup'),
  btnLookupWiki: $('btn-lookup-wiki'),
  btnLookupTranslate: $('btn-lookup-translate'),
  btnLookupSearchBook: $('btn-lookup-search-book'),
  lookupResult: $('lookup-result'),
  bookSearchInput: $('book-search-input'),
  btnBookSearch: $('btn-book-search'),
  searchResults: $('search-results'),
  notesList: $('notes-list'),
  vocabList: $('vocab-list'),
  xrayList: $('xray-list'),
  btnVocabFlashcards: $('btn-vocab-flashcards'),
  btnVocabClear: $('btn-vocab-clear'),
  btnXrayAdd: $('btn-xray-add'),
  settingWordWise: $('setting-word-wise'),

  // Selection / modal
  selectionMenu: $('selection-menu'),
  highlightColors: $('highlight-colors'),
  modalOverlay: $('modal-overlay'),
  modalTitle: $('modal-title'),
  modalBody: $('modal-body'),
  modalActions: $('modal-actions'),
  modalClose: $('modal-close'),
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
    name.title = name.textContent;

    const meta = document.createElement('p');
    meta.className = 'recent-meta';
    const author = item.author ? `${item.author} • ` : '';
    meta.textContent = `${author}${formatRecentDate(item.lastOpened)}`;

    const progress = document.createElement('p');
    progress.className = 'recent-progress';
    let percent = 0;
    try {
      const saved = findSavedPosition(item.id, { name: item.fileName, size: item.size });
      if (saved && typeof saved.percent === 'number' && Number.isFinite(saved.percent)) {
        percent = clamp(saved.percent, 0, 100);
      }
    } catch { percent = 0; }
    progress.textContent = `${formatPercent(percent)} lido`;

    info.appendChild(name);
    info.appendChild(meta);
    info.appendChild(progress);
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
   TOOLS / SELECTION / ANNOTATIONS
   =========================================== */
function escapeHtml(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function uid(prefix='id') { return prefix + ':' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2,8); }
function normalizeTerm(s) { return String(s || '').trim().replace(/\s+/g,' '); }
function isSingleWord(s) { const t = normalizeTerm(s); return !!t && t.length <= 40 && /^[\p{L}\p{N}'-]+$/u.test(t); }

function isModalJustOpened() {
  // On touch devices a tap fires touchstart (which epub.js uses to open the
  // annotation popup) and then a synthesized click a few ms later. That
  // click lands on whatever is now under the finger — the freshly opened
  // modal/backdrop — and would instantly close it (or even press a button
  // such as Excluir). Ignore modal clicks in this short window.
  return Date.now() - modalOpenedAt < 700;
}

function openModal({ title, bodyHtml, actions = [] }) {
  dom.modalTitle.textContent = title || '';
  dom.modalBody.innerHTML = bodyHtml || '';
  dom.modalActions.innerHTML = '';
  for (const a of actions) {
    const btn = document.createElement('button');
    btn.className = a.className || 'btn-secondary';
    btn.type = 'button';
    btn.textContent = a.label;
    btn.addEventListener('click', () => { if (isModalJustOpened()) return; a.onClick && a.onClick(); });
    dom.modalActions.appendChild(btn);
  }
  modalOpenedAt = Date.now();
  dom.modalOverlay.classList.add('is-visible');
  dom.modalOverlay.setAttribute('aria-hidden', 'false');
}
function closeModal() {
  dom.modalOverlay.classList.remove('is-visible');
  dom.modalOverlay.setAttribute('aria-hidden', 'true');
  dom.modalBody.innerHTML = '';
  dom.modalActions.innerHTML = '';
}
function confirmModal(message, title='Confirmar') {
  return new Promise((resolve) => {
    openModal({
      title,
      bodyHtml: `<p class="note-text">${escapeHtml(message)}</p>`,
      actions: [
        { label: 'Cancelar', className: 'btn-secondary', onClick: () => { closeModal(); resolve(false); } },
        { label: 'Confirmar', className: 'btn-primary', onClick: () => { closeModal(); resolve(true); } },
      ]
    });
  });
}

function setToolsOpen(open) {
  dom.toolsPanel.setAttribute('aria-hidden', open ? 'false' : 'true');
  dom.btnTools?.setAttribute('aria-expanded', open ? 'true' : 'false');
  dom.btnSearch?.setAttribute('aria-expanded', open ? 'true' : 'false');
  syncBackdrop();
}
function toggleTools(openTab) {
  if (openTab) setToolTab(openTab);
  const isOpen = dom.toolsPanel.getAttribute('aria-hidden') === 'false';
  const sameTab = !openTab || openTab === activeToolTab;
  if (isOpen && sameTab) { setToolsOpen(false); return; }
  // close appearance on small screens feel? keep simple
  setToolsOpen(true);
}
function setToolTab(tab) {
  activeToolTab = tab;
  dom.toolTabs.forEach((btn) => {
    const on = btn.dataset.toolTab === tab;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  dom.toolPanes.forEach((pane) => pane.classList.toggle('is-active', pane.dataset.toolPane === tab));
}

function hideSelectionMenu() {
  if (dom.selectionMenu) {
    dom.selectionMenu.classList.remove('is-visible');
    dom.selectionMenu.setAttribute('aria-hidden', 'true');
  }
  dom.btnSelectionMenuInline?.setAttribute('aria-expanded', 'false');
  hideKindleHighlightBar();
}
function closeSelectionMenuOnly() {
  if (!dom.selectionMenu) return;
  dom.selectionMenu.classList.remove('is-visible');
  dom.selectionMenu.setAttribute('aria-hidden', 'true');
  dom.btnSelectionMenuInline?.setAttribute('aria-expanded', 'false');
}
function positionSelectionMenuBesideHighlightBar() {
  const menu = dom.selectionMenu;
  const bar = dom.highlightColors;
  if (!menu) return;
  if (!bar?.classList.contains('is-visible')) {
    menu.style.left = '';
    menu.style.top = '';
    menu.style.right = '';
    return;
  }
  const br = bar.getBoundingClientRect();
  const mw = menu.offsetWidth || 140;
  const mh = menu.offsetHeight || 260;
  const gap = 8;
  let left;
  let top = br.top;
  if (br.right + gap + mw <= window.innerWidth - 8) {
    left = br.right + gap;
  } else if (br.left - gap - mw >= 8) {
    left = br.left - gap - mw;
  } else {
    left = clamp(br.left, 8, Math.max(8, window.innerWidth - mw - 8));
    top = br.bottom + gap;
  }
  top = clamp(top, 70, Math.max(70, window.innerHeight - mh - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.right = 'auto';
}
function openSelectionMenuBesideHighlightBar() {
  if (!dom.selectionMenu) return;
  // Make sure the Kindle color bar is showing so the menu can sit beside it
  if (currentSelection && !dom.highlightColors?.classList.contains('is-visible')) {
    showKindleHighlightBar();
  }
  dom.selectionMenu.classList.add('is-visible');
  dom.selectionMenu.setAttribute('aria-hidden', 'false');
  dom.btnSelectionMenuInline?.setAttribute('aria-expanded', 'true');
  positionSelectionMenuBesideHighlightBar();
}
function toggleSelectionMenu() {
  if (!dom.selectionMenu) return;
  if (dom.selectionMenu.classList.contains('is-visible')) {
    closeSelectionMenuOnly();
  } else {
    openSelectionMenuBesideHighlightBar();
  }
}
function positionKindleHighlightBar(centerX, topY) {
  const bar = dom.highlightColors;
  if (!bar) return;
  const w = bar.offsetWidth || 252;
  const h = bar.offsetHeight || 52;
  let left = clamp(centerX - w / 2, 8, Math.max(8, window.innerWidth - w - 8));
  // Mobile: the OS/browser selection toolbar (Copy/Paste/Select) sits right
  // above the selection. Lift our palette by an extra margin so it stacks
  // above that native menu instead of being overlapped by it.
  const mobileLift = isCoarsePointerDevice() ? 68 : 0;
  let top = topY - h - 12 - mobileLift;
  if (top < 70) {
    // Selection is near the top (native menu goes below it): sit below the
    // native menu as well, keeping the same margin.
    const selH = currentSelection?.anchorHeight || 24;
    top = topY + selH + 12 + mobileLift;
  }
  top = clamp(top, 70, Math.max(70, window.innerHeight - h - 8));
  bar.style.left = `${left}px`;
  bar.style.top = `${top}px`;
  bar.style.right = 'auto';
}
function showKindleHighlightBar(centerX, topY) {
  const bar = dom.highlightColors;
  if (!bar) return;
  bar.classList.add('is-visible');
  bar.setAttribute('aria-hidden', 'false');
  if (typeof centerX === 'number' && typeof topY === 'number') {
    positionKindleHighlightBar(centerX, topY);
  } else if (currentSelection && typeof currentSelection.anchorX === 'number') {
    positionKindleHighlightBar(currentSelection.anchorX, currentSelection.anchorY || 120);
  } else {
    positionKindleHighlightBar(Math.min(window.innerWidth - 140, window.innerWidth / 2), 130);
  }
}
function hideKindleHighlightBar() {
  dom.highlightColors?.classList.remove('is-visible');
  dom.highlightColors?.setAttribute('aria-hidden', 'true');
}
function showSelectionMenuForContents(contents) {
  // Kindle-style: on selection show only the floating color dots near the
  // selected text. The full options list stays behind the hamburger button.
  if (!dom.highlightColors || !currentSelection) return;
  try {
    const sel = contents?.window?.getSelection?.() || contents?.document?.getSelection?.();
    const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    const rect = range?.getBoundingClientRect?.();
    const iframe = contents?.document?.defaultView?.frameElement;
    const frameRect = iframe?.getBoundingClientRect?.();
    if (rect && frameRect) {
      const cx = frameRect.left + rect.left + rect.width / 2;
      const topY = frameRect.top + rect.top;
      currentSelection.anchorX = cx;
      currentSelection.anchorY = topY;
      currentSelection.anchorHeight = rect.height || 24;
      showKindleHighlightBar(cx, topY);
      if (dom.selectionMenu?.classList.contains('is-visible')) {
        positionSelectionMenuBesideHighlightBar();
      }
      return;
    }
  } catch { /* fall through to stored/fallback anchor */ }
  showKindleHighlightBar();
  if (dom.selectionMenu?.classList.contains('is-visible')) {
    positionSelectionMenuBesideHighlightBar();
  }
}

function getSelectionContext() {
  return currentSelection ? { ...currentSelection } : null;
}
function clearCurrentSelection() {
  currentSelection = null;
  hideSelectionMenu();
  try {
    rendition?.getContents()?.forEach((c) => c.window.getSelection()?.removeAllRanges());
  } catch { /* ignore */ }
}

async function ensureBookDataLoaded() {
  if (!currentBookId) return;
  try {
    [annotationsCache, vocabCache, xrayCache] = await Promise.all([
      getAnnotations(currentBookId),
      getVocabulary(currentBookId),
      getXRayEntries(currentBookId),
    ]);
  } catch (err) {
    console.warn('Erro ao carregar dados do livro:', err);
    annotationsCache = []; vocabCache = []; xrayCache = [];
  }
  renderAnnotations();
  renderVocabulary();
  renderXRay();
  applyAnnotationsToRendition();
}

function annotationClassName(a) { return a.type === 'highlight' ? 'hl-annotation' : 'note-annotation'; }
function removeAnnotationFromRendition(cfiRange) {
  if (!rendition || !cfiRange) return;
  // epub.js Annotations has remove(cfiRange, type) but no removeAll().
  // Calling a non-existent removeAll() silently left the mark drawn in the book.
  try {
    if (typeof rendition.annotations?.remove === 'function') {
      rendition.annotations.remove(cfiRange, 'highlight');
    }
  } catch { /* ignore */ }
}
function applyAnnotationsToRendition() {
  if (!rendition) return;
  // Remove everything drawn previously (including just-deleted annotations),
  // then re-add only the annotations that still exist.
  for (const prev of (appliedAnnotations || [])) {
    removeAnnotationFromRendition(prev?.cfiRange);
  }
  appliedAnnotations = annotationsCache.map((a) => ({ id: a.id, cfiRange: a.cfiRange, type: a.type }));
  for (const a of annotationsCache) {
    if (!a.cfiRange) continue;
    if (a.type === 'highlight') {
      try {
        rendition.annotations.highlight(a.cfiRange, { id: a.id }, (e) => {
          e?.preventDefault?.();
          openAnnotationFromCfi(a.id);
        }, 'hl-annotation', { fill: a.color || '#ffe066', 'fill-opacity': '0.35', 'mix-blend-mode': 'multiply' });
      } catch (err) { console.warn('Falha ao aplicar destaque:', err); }
    } else if (a.type === 'note') {
      try {
        rendition.annotations.highlight(a.cfiRange, { id: a.id }, (e) => {
          e?.preventDefault?.();
          openAnnotationFromCfi(a.id);
        }, 'note-annotation', { fill: '#ffd8a8', 'fill-opacity': '0.28', 'mix-blend-mode': 'multiply', 'border-bottom': '2px solid #d97706' });
      } catch (err) { console.warn('Falha ao aplicar nota:', err); }
    }
  }
}

function openAnnotationFromCfi(id) {
  const a = annotationsCache.find(x => x.id === id);
  if (!a) return;
  const now = Date.now();
  if (lastAnnotationOpen.id === id && now - lastAnnotationOpen.at < 700) return;
  lastAnnotationOpen = { id, at: now };
  openAnnotationModal(a);
}
function openAnnotationModal(a) {
  const isNote = a.type === 'note' || (a.note && a.note.trim());
  const body = `
    <div class="modal-quote">${escapeHtml(a.text || '(trecho)')}</div>
    ${isNote ? `<div class="field"><label class="field-label">Nota</label><textarea id="modal-note-text" class="select-input">${escapeHtml(a.note || '')}</textarea></div>` : `<p class="field-hint">Destaque colorido salvo neste livro.</p>`}
    <p class="modal-meta">${escapeHtml(new Date(a.createdAt || Date.now()).toLocaleString('pt-BR'))}</p>
  `;
  openModal({
    title: isNote ? 'Nota' : 'Destaque',
    bodyHtml: body,
    actions: [
      { label: 'Excluir', className: 'btn-secondary', onClick: async () => { await removeAnnotation(a.id); closeModal(); } },
      { label: 'Ir para trecho', className: 'btn-secondary', onClick: async () => { closeModal(); clearLinkBackHistory(); try { await rendition.display(a.cfiRange); } catch {} } },
      ...(isNote ? [{ label: 'Salvar', className: 'btn-primary', onClick: async () => {
        const val = document.getElementById('modal-note-text')?.value || '';
        a.note = val; a.updatedAt = Date.now(); await saveAnnotation(a); await refreshBookData(); closeModal(); showToast('Nota salva.', 'success');
      }}] : [])
    ]
  });
}

async function refreshBookData() {
  if (!currentBookId) return;
  annotationsCache = await getAnnotations(currentBookId);
  vocabCache = await getVocabulary(currentBookId);
  xrayCache = await getXRayEntries(currentBookId);
  renderAnnotations(); renderVocabulary(); renderXRay(); applyAnnotationsToRendition();
}

async function addHighlight(color) {
  const sel = getSelectionContext();
  if (!sel || !sel.cfiRange || !currentBookId) { showToast('Selecione um trecho para destacar.', 'error'); return; }
  const rec = { id: uid('hl'), bookId: currentBookId, type: 'highlight', cfiRange: sel.cfiRange, text: sel.text, color: color || '#ffe066', note: '', createdAt: Date.now(), updatedAt: Date.now() };
  await saveAnnotation(rec);
  annotationsCache.push(rec);
  applyAnnotationsToRendition();
  renderAnnotations();
  clearCurrentSelection();
  showToast('Trecho destacado.', 'success');
}

async function addNoteFromSelection() {
  const sel = getSelectionContext();
  if (!sel || !sel.cfiRange || !currentBookId) { showToast('Selecione um trecho para adicionar nota.', 'error'); return; }
  openModal({
    title: 'Adicionar nota',
    bodyHtml: `<div class="modal-quote">${escapeHtml(sel.text)}</div>
      <div class="field"><label class="field-label" for="modal-note-text">Sua nota</label><textarea id="modal-note-text" class="select-input" placeholder="Escreva sua nota..."></textarea></div>`,
    actions: [
      { label: 'Cancelar', className: 'btn-secondary', onClick: () => closeModal() },
      { label: 'Salvar nota', className: 'btn-primary', onClick: async () => {
        const note = (document.getElementById('modal-note-text')?.value || '').trim();
        if (!note) { showToast('Digite uma nota.', 'error'); return; }
        const rec = { id: uid('note'), bookId: currentBookId, type: 'note', cfiRange: sel.cfiRange, text: sel.text, color: '#ffd8a8', note, createdAt: Date.now(), updatedAt: Date.now() };
        await saveAnnotation(rec);
        annotationsCache.push(rec);
        applyAnnotationsToRendition();
        renderAnnotations();
        closeModal();
        clearCurrentSelection();
        showToast('Nota salva.', 'success');
      }}
    ]
  });
}

async function removeAnnotation(id) {
  const deleted = annotationsCache.find((a) => a.id === id) || null;
  await deleteAnnotation(id);
  annotationsCache = annotationsCache.filter(a => a.id !== id);
  // Remove directly from the book rendering right away, then refresh the rest
  removeAnnotationFromRendition(deleted?.cfiRange);
  applyAnnotationsToRendition();
  renderAnnotations();
  showToast('Anotação removida.', 'success');
}

function renderAnnotations() {
  if (!dom.notesList) return;
  if (!currentBookId) { dom.notesList.innerHTML = '<p class="tool-empty">Abra um livro para ver notas e destaques.</p>'; return; }
  const items = [...annotationsCache].sort((a,b)=> (b.createdAt||0)-(a.createdAt||0));
  if (!items.length) { dom.notesList.innerHTML = '<p class="tool-empty">Nenhuma nota ou destaque ainda.</p>'; return; }
  dom.notesList.innerHTML = '';
  for (const a of items) {
    const el = document.createElement('div');
    el.className = 'note-card';
    const kind = a.type === 'note' ? 'Nota' : (a.type === 'report' ? 'Relatório' : 'Destaque');
    const colorDot = a.type === 'highlight' ? `<span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${escapeHtml(a.color||'#ffe066')};border:1px solid rgba(0,0,0,.15);vertical-align:middle;margin-right:6px;"></span>` : '';
    el.innerHTML = `
      <div class="note-card-head"><span class="note-kind">${colorDot}${kind}</span></div>
      <div class="note-text">${escapeHtml(a.text || '')}</div>
      ${a.note ? `<div class="note-meta"><strong>Nota:</strong> ${escapeHtml(a.note)}</div>` : ''}
      <div class="note-meta">${escapeHtml(new Date(a.createdAt||Date.now()).toLocaleString('pt-BR'))}</div>
      <div class="note-actions">
        <button class="mini-btn" data-act="goto">Ir para trecho</button>
        ${a.type === 'note' ? '<button class="mini-btn" data-act="edit">Editar</button>' : ''}
        <button class="mini-btn danger" data-act="del">Excluir</button>
      </div>`;
    el.querySelector('[data-act="goto"]').addEventListener('click', async () => { clearLinkBackHistory(); try { await rendition.display(a.cfiRange); } catch { showToast('Não foi possível localizar o trecho.', 'error'); } });
    el.querySelector('[data-act="del"]').addEventListener('click', async () => { if (await confirmModal('Remover esta anotação?')) await removeAnnotation(a.id); });
    if (a.type === 'note') el.querySelector('[data-act="edit"]').addEventListener('click', () => openAnnotationModal(a));
    dom.notesList.appendChild(el);
  }
}

/* Dictionary / Wikipedia / Translate / Smart Lookup */
function cleanWikitextInline(s, useTemplateFallback = true) {
  let out = String(s || '');
  let templateFallback = '';
  if (useTemplateFallback) {
    // Some wikis put the whole definition inside a template parameter
    // (e.g. Spanish {{impropia|...}}); keep the longest as a fallback.
    for (const m of out.matchAll(/\{\{[^{}]*\|([^{}]{25,})\}\}/g)) {
      if (m[1].length > templateFallback.length) templateFallback = m[1];
    }
  }
  out = out.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, ' ');
  out = out.replace(/<ref[^>]*\/?>/gi, ' ');
  let prev;
  do { prev = out; out = out.replace(/\{\{[^{}]*\}\}/g, ' '); } while (out !== prev);
  out = out.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
  out = out.replace(/\[https?:\/\/[^\s\]]+(?:\s+([^\]]*))?\]/g, '$1');
  out = out.replace(/<[^>]+>/g, ' ');
  try {
    const ta = document.createElement('textarea');
    ta.innerHTML = out;
    out = ta.value;
  } catch { /* keep as-is */ }
  out = out.replace(/'''/g, '').replace(/''/g, '');
  out = out.replace(/\s+/g, ' ').replace(/^[\s:;,.]+/, '').trim();
  if (out.length < 3 && templateFallback) {
    const fb = cleanWikitextInline(templateFallback, false);
    if (fb.length > out.length) out = fb;
  }
  return out.replace(/^[\s:;,.]+/, '').trim();
}

function cleanWikitextHeading(raw) {
  let h = String(raw || '').trim();
  // {{S|nom|fr}} -> "nom" (single-letter template name: first param is the
  // label); {{sustantivo femenino|es}} -> "sustantivo femenino" (the
  // template name itself is the label, the param is a language code).
  h = h.replace(/\{\{\s*([^{}|]+?)\s*(?:\|([^{}|]+))?(?:\|[^{}]*)?\}\}/g, (m, name, param) => {
    const n = String(name || '').trim();
    return n.length <= 1 ? ` ${String(param || '').trim()} ` : ` ${n} `;
  });
  h = h.replace(/\{\{[^{}]*\}\}/g, ' ');
  h = h.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
  h = h.replace(/'''/g, '').replace(/''/g, '').replace(/<[^>]+>/g, ' ');
  return h.replace(/\s+/g, ' ').trim();
}

const WIKTIONARY_LANG_NAMES = {
  português: 'pt', portugues: 'pt', portuguese: 'pt',
  english: 'en', español: 'es', espanol: 'es', spanish: 'es',
  français: 'fr', francais: 'fr', french: 'fr',
  deutsch: 'de', german: 'de', italiano: 'it', italian: 'it',
};
const WIKTIONARY_SKIP_RE = /(etimolog|etymolog|tradu|translat|pronunc|pronúnc|aumentativ|diminutiv|express|expres|sinônim|sinónim|synonym|antônim|antonym|derivad|ver também|see also|véase|voir aussi|ligações|enlaces|liens|referênc|referenc|conjug|flexã|flexi|abreviat|abréviat)/i;

function wiktionarySectionLang(rawHeading, cleanedHeading) {
  const codeMatch = rawHeading.match(/\{\{-([a-z]{2,3})-\}\}/) ||
    rawHeading.match(/\{\{(?:lengua|langue|language)\|([a-z]{2,3})\}\}/i);
  if (codeMatch) return codeMatch[1].toLowerCase();
  return WIKTIONARY_LANG_NAMES[cleanedHeading.toLowerCase()] || null;
}

function parseWiktionaryWikitext(wikitext, targetLang) {
  const meanings = [];
  const byPos = new Map();
  let currentPos = '';
  let currentLang = null;
  let skipSection = false;
  let lastDef = null;

  const addDef = (raw, isExample) => {
    const text = cleanWikitextInline(raw);
    if (!text) { if (!isExample) lastDef = null; return; }
    if (isExample) {
      if (lastDef && !lastDef.example) lastDef.example = text;
      return;
    }
    if (text.length < 2) return;
    const pos = currentPos || '';
    if (!byPos.has(pos)) {
      const m = { partOfSpeech: pos, definitions: [] };
      byPos.set(pos, m);
      meanings.push(m);
    }
    const arr = byPos.get(pos).definitions;
    if (arr.some(d => d.definition === text)) { lastDef = arr[arr.length - 1]; return; }
    if (arr.length >= 6) { lastDef = arr[arr.length - 1] || null; return; }
    const def = { definition: text };
    arr.push(def);
    lastDef = def;
  };

  for (const rawLine of String(wikitext || '').split('\n')) {
    const line = rawLine.trim();
    const heading = line.match(/^(={1,6})\s*(.+?)\s*\1\s*$/);
    if (heading) {
      const rawText = heading[2];
      const cleaned = cleanWikitextHeading(rawText);
      const lang = wiktionarySectionLang(rawText, cleaned);
      if (lang) {
        currentLang = lang;
        skipSection = false;
        continue;
      }
      if (currentLang && currentLang !== targetLang) { skipSection = true; continue; }
      if (WIKTIONARY_SKIP_RE.test(cleaned)) { skipSection = true; continue; }
      skipSection = false;
      if (cleaned) { currentPos = cleaned; lastDef = null; }
      continue;
    }
    if (skipSection) continue;
    if (currentLang && currentLang !== targetLang) continue;
    let m;
    if ((m = line.match(/^#\*\s*(.+)$/))) { addDef(m[1], true); continue; }
    if ((m = line.match(/^#\s+(?![*:])\s*(.+)$/))) { addDef(m[1], false); continue; }
    if ((m = line.match(/^;\s*\d+\s*(.*)$/))) { if (m[1]) addDef(m[1], false); continue; }
  }
  return meanings.filter(m => m.definitions.length);
}

async function fetchWiktionaryDefinitions(term, wikiLang) {
  const title = String(term || '').trim();
  if (!title) return null;
  try {
    const url = `https://${wikiLang}.wiktionary.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json&origin=*`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const wt = data?.parse?.wikitext?.['*'];
    if (!wt) return null;
    const meanings = parseWiktionaryWikitext(wt, wikiLang);
    if (!meanings.length) return null;
    return {
      source: `Wikcionário (${wikiLang})`,
      lang: wikiLang === 'pt' ? 'pt-BR' : wikiLang,
      entry: { word: data.parse.title || title, phonetic: '', meanings },
    };
  } catch {
    return null;
  }
}

async function fetchEnglishDictionaryApi(term) {
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(String(term).toLowerCase())}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data[0]) return { source: 'dictionaryapi.dev', lang: 'en', entry: data[0], raw: data };
  } catch { /* next */ }
  return null;
}

async function fetchDictionary(term) {
  // Strip surrounding quotes/punctuation that often come along with the
  // selected word (e.g. “casa,”) — dictionary headwords have none of that.
  const t = normalizeTerm(term).replace(/^[\s“”"'‘’«»()[\]{}]+|[\s“”"'‘’«»()[\]{}.,;:!?…]+$/g, '');
  if (!t) return null;
  const guessed = guessLang(t);
  const wiki = (l) => () => fetchWiktionaryDefinitions(t, l);
  const dictEn = () => fetchEnglishDictionaryApi(t);
  // Primary language: the book's declared language when known (disambiguates
  // homographs like "casa"/"hola" across languages), else a Spanish guess,
  // else Portuguese (this app's main reading language).
  const bookLangRaw = String(currentBookMeta.language || '').toLowerCase().split(/[-_]/)[0].trim();
  const bookLang = ['pt', 'en', 'es', 'fr', 'de', 'it'].includes(bookLangRaw) ? bookLangRaw : '';
  const primary = bookLang || (guessed === 'es' ? 'es' : 'pt');
  const attempts = [];
  const seenAttempts = new Set();
  const addAttempt = (key, fn) => {
    if (seenAttempts.has(key)) return;
    seenAttempts.add(key);
    attempts.push(fn);
  };
  const addWiki = (l) => addAttempt('wiki-' + l, wiki(l));
  // dictionaryapi.dev has no usable data outside English (its pt/es/fr/...
  // endpoints 404 even for common words), so non-English meanings come
  // from the corresponding Wiktionary, parsed from its wikitext.
  if (primary === 'en') {
    addAttempt('dict-en', dictEn);
    addWiki('en');
  } else {
    addWiki(primary);
  }
  addWiki('pt');
  addAttempt('dict-en', dictEn);
  addWiki('en');
  addWiki('es');
  addWiki('fr');
  addWiki('de');
  addWiki('it');
  for (const attempt of attempts) {
    try {
      const result = await attempt();
      if (result) return result;
    } catch { /* try next source */ }
  }
  return null;
}
function guessLang(text) {
  const t = (text || '').toLowerCase();
  if (/[ãõçáéíóúâêôà]/.test(t)) return 'pt-br';
  if (/[ñ¿¡]/.test(t)) return 'es';
  return 'en';
}
function formatDictionary(entry) {
  if (!entry) return '';
  const word = entry.word || '';
  const phon = entry.phonetic || (entry.phonetics || []).find(p=>p.text)?.text || '';
  const meanings = (entry.meanings || []).slice(0,3).map(m => {
    const defs = (m.definitions || []).slice(0,4).map(d => `- ${d.definition}${d.example ? `\n  Ex.: ${d.example}` : ''}`).join('\n');
    return `${m.partOfSpeech ? `(${m.partOfSpeech})` : ''}\n${defs}`.trim();
  }).filter(Boolean).join('\n\n');
  return [word + (phon ? ` ${phon}` : ''), meanings].filter(Boolean).join('\n');
}

async function fetchWikipediaSummary(term) {
  const t = normalizeTerm(term);
  if (!t) return null;
  // Portuguese (pt-BR content lives on pt.wikipedia.org) is always tried
  // first, regardless of the term's language; English is only a fallback
  // when there is no summary in Portuguese.
  const langs = ['pt', 'en'];
  const seen = new Set();
  for (const lang of langs) {
    if (!lang || seen.has(lang)) continue; seen.add(lang);
    try {
      const title = encodeURIComponent(t.replace(/\s+/g,'_'));
      const res = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${title}`);
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.extract) return { title: data.title, extract: data.extract, url: data.content_urls?.desktop?.page || data.content_urls?.mobile?.page || '', lang };
    } catch { /* next */ }
  }
  return null;
}

function buildTranslateUrl(text) {
  const t = normalizeTerm(text).slice(0, 1200);
  const sl = guessLang(t) === 'pt-br' ? 'pt' : 'auto';
  const tl = sl === 'pt' ? 'en' : 'pt';
  return { url: `https://translate.google.com/?sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&text=${encodeURIComponent(t)}&op=translate`, sl, tl, text: t };
}

async function lookupTerm(term, options={}) {
  const t = normalizeTerm(term);
  if (!t) { showToast('Selecione ou digite um termo.', 'error'); return; }
  lastLookupTerm = t;
  if (dom.lookupInput) dom.lookupInput.value = t;
  setToolTab('lookup');
  setToolsOpen(true);
  dom.lookupResult.innerHTML = '<p class="tool-empty">Buscando definição e referências...</p>';

  const [dict, wiki] = await Promise.all([fetchDictionary(t), fetchWikipediaSummary(t)]);
  const xrayMatches = (xrayCache || []).filter(x => (x.name||'').toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes((x.name||'').toLowerCase()));
  let html = '';
  if (dict) {
    const def = formatDictionary(dict.entry);
    html += `<div class="result-block"><div class="result-title">Dicionário</div><div class="result-meta">${escapeHtml(dict.entry.word || t)} · ${escapeHtml(dict.lang)}</div><div class="result-body">${escapeHtml(def || 'Sem definição encontrada.')}</div></div>`;
    if (options.saveVocab !== false && isSingleWord(t)) {
      saveVocabWord(t, def || '', dict.lang).catch(()=>{});
    }
  } else {
    html += `<div class="result-block"><div class="result-title">Dicionário</div><div class="result-body">Nenhuma definição encontrada para "${escapeHtml(t)}". Você ainda pode usar a Wikipédia, tradução ou busca no livro.</div></div>`;
  }
  if (wiki) {
    html += `<div class="result-block"><div class="result-title">Wikipédia</div><div class="result-meta">${escapeHtml(wiki.title)} (${escapeHtml(wiki.lang === 'pt' ? 'pt-BR' : wiki.lang)})</div><div class="result-body">${escapeHtml(wiki.extract || '')}${wiki.url ? `\n\n<a href="${escapeHtml(wiki.url)}" target="_blank" rel="noopener noreferrer">Abrir na Wikipédia</a>` : ''}</div></div>`;
  } else {
    html += `<div class="result-block"><div class="result-title">Wikipédia</div><div class="result-body">Nenhum resumo encontrado.</div></div>`;
  }
  if (xrayMatches.length) {
    html += `<div class="result-block"><div class="result-title">X-Ray (neste livro)</div><div class="result-body">${xrayMatches.map(x=>`• ${escapeHtml(x.name)}${x.type?` (${escapeHtml(x.type)})`:''}${x.description?`: ${escapeHtml(x.description)}`:''}`).join('\n')}</div></div>`;
  }
  // Smart lookup quick links
  const tr = buildTranslateUrl(t);
  html += `<div class="result-block"><div class="result-title">Ações</div><div class="result-body"><a href="${escapeHtml(tr.url)}" target="_blank" rel="noopener noreferrer">Traduzir trecho</a> · <a href="https://pt.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(t)}" target="_blank" rel="noopener noreferrer">Pesquisar na Wikipédia</a></div></div>`;
  dom.lookupResult.innerHTML = html;
}

async function saveVocabWord(word, definition='', lang='') {
  if (!currentBookId) return;
  const key = normalizeTerm(word).toLowerCase();
  if (!key) return;
  const existing = vocabCache.find(v => v.wordLower === key && v.bookId === currentBookId);
  const rec = existing ? { ...existing, definition: definition || existing.definition, lang: lang || existing.lang, updatedAt: Date.now(), count: (existing.count||1)+1 }
    : { id: uid('vocab'), bookId: currentBookId, word: normalizeTerm(word), wordLower: key, definition, lang, createdAt: Date.now(), updatedAt: Date.now(), count: 1 };
  await saveVocabEntry(rec);
  await refreshVocabOnly();
}

async function refreshVocabOnly() {
  if (!currentBookId) return;
  vocabCache = await getVocabulary(currentBookId);
  renderVocabulary();
}

function renderVocabulary() {
  if (!dom.vocabList) return;
  if (!currentBookId) { dom.vocabList.innerHTML = '<p class="tool-empty">Abra um livro para ver o vocabulário.</p>'; return; }
  if (!vocabCache.length) { dom.vocabList.innerHTML = '<p class="tool-empty">Nenhuma palavra salva ainda.</p>'; return; }
  dom.vocabList.innerHTML = '';
  for (const v of vocabCache) {
    const el = document.createElement('div');
    el.className = 'vocab-card';
    el.innerHTML = `
      <div class="vocab-card-head"><span class="vocab-word">${escapeHtml(v.word)}</span></div>
      <div class="vocab-def">${escapeHtml(v.definition || 'Sem definição salva.')}</div>
      <div class="vocab-meta">${escapeHtml(v.lang || '')}${v.count ? ` · Consultas: ${v.count}` : ''}</div>
      <div class="vocab-actions">
        <button class="mini-btn" data-act="lookup">Consultar</button>
        <button class="mini-btn danger" data-act="del">Remover</button>
      </div>`;
    el.querySelector('[data-act="lookup"]').addEventListener('click', () => lookupTerm(v.word));
    el.querySelector('[data-act="del"]').addEventListener('click', async () => { await deleteVocabEntry(v.id); await refreshVocabOnly(); });
    dom.vocabList.appendChild(el);
  }
}

function openFlashcards() {
  if (!vocabCache.length) { showToast('Nenhuma palavra no vocabulário.', 'error'); return; }
  let idx = 0;
  let showDef = false;
  const render = () => {
    const v = vocabCache[idx];
    openModal({
      title: `Flashcards (${idx+1}/${vocabCache.length})`,
      bodyHtml: `
        <div class="flashcard">
          <div class="flashcard-word">${escapeHtml(v.word)}</div>
          <div class="flashcard-def" id="flashcard-def" style="${showDef?'':'display:none'}">${escapeHtml(v.definition || 'Sem definição salva.')}</div>
          <div class="field-hint" id="flashcard-hint" style="${showDef?'display:none':''}">Clique em "Mostrar definição" para revelar.</div>
        </div>
        <div class="flashcard-nav">
          <button class="btn-secondary" id="fc-prev" type="button">Anterior</button>
          <button class="btn-secondary" id="fc-toggle" type="button">${showDef?'Ocultar':'Mostrar definição'}</button>
          <button class="btn-secondary" id="fc-next" type="button">Próxima</button>
        </div>`,
      actions: [{ label: 'Fechar', className: 'btn-primary', onClick: () => closeModal() }]
    });
    document.getElementById('fc-prev').onclick = () => { idx = (idx - 1 + vocabCache.length) % vocabCache.length; showDef = false; render(); };
    document.getElementById('fc-next').onclick = () => { idx = (idx + 1) % vocabCache.length; showDef = false; render(); };
    document.getElementById('fc-toggle').onclick = () => { showDef = !showDef; render(); };
  };
  render();
}

/* X-Ray */
function renderXRay() {
  if (!dom.xrayList) return;
  if (!currentBookId) { dom.xrayList.innerHTML = '<p class="tool-empty">Abra um livro para ver o X-Ray.</p>'; return; }
  if (!xrayCache.length) { dom.xrayList.innerHTML = '<p class="tool-empty">Nenhum item no X-Ray deste livro. Adicione personagens, lugares, temas ou termos.</p>'; return; }
  dom.xrayList.innerHTML = '';
  for (const item of xrayCache) {
    const el = document.createElement('div');
    el.className = 'xray-card';
    el.innerHTML = `
      <div class="xray-card-head"><span class="xray-name">${escapeHtml(item.name)}</span><span class="xray-type">${escapeHtml(item.type || '')}</span></div>
      <div class="xray-desc">${escapeHtml(item.description || '')}</div>
      <div class="xray-meta">${item.mentions ? `Menções encontradas: ${item.mentions}` : ''}</div>
      <div class="xray-actions">
        <button class="mini-btn" data-act="search">Buscar no livro</button>
        <button class="mini-btn" data-act="edit">Editar</button>
        <button class="mini-btn danger" data-act="del">Excluir</button>
      </div>`;
    el.querySelector('[data-act="search"]').addEventListener('click', () => { dom.bookSearchInput.value = item.name; searchInBook(item.name); setToolTab('lookup'); });
    el.querySelector('[data-act="edit"]').addEventListener('click', () => openXRayEditor(item));
    el.querySelector('[data-act="del"]').addEventListener('click', async () => { await deleteXRayEntry(item.id); await refreshBookData(); });
    dom.xrayList.appendChild(el);
  }
}

function openXRayEditor(item=null, presetName='') {
  const isEdit = !!item;
  const name = item?.name || presetName || '';
  const type = item?.type || 'personagem';
  const desc = item?.description || '';
  openModal({
    title: isEdit ? 'Editar item X-Ray' : 'Adicionar ao X-Ray',
    bodyHtml: `
      <div class="field"><label class="field-label" for="xray-name">Nome</label><input id="xray-name" class="select-input" value="${escapeHtml(name)}" /></div>
      <div class="field"><label class="field-label" for="xray-type">Tipo</label>
        <select id="xray-type" class="select-input">
          ${['personagem','lugar','tema','termo','outro'].map(t=>`<option value="${t}" ${t===type?'selected':''}>${t.charAt(0).toUpperCase()+t.slice(1)}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label class="field-label" for="xray-desc">Descrição</label><textarea id="xray-desc" class="select-input" placeholder="Quem é / o que é / por que importa...">${escapeHtml(desc)}</textarea></div>
    `,
    actions: [
      { label: 'Cancelar', className: 'btn-secondary', onClick: () => closeModal() },
      { label: 'Salvar', className: 'btn-primary', onClick: async () => {
        const nm = normalizeTerm(document.getElementById('xray-name')?.value || '');
        const tp = document.getElementById('xray-type')?.value || 'termo';
        const ds = (document.getElementById('xray-desc')?.value || '').trim();
        if (!nm) { showToast('Informe um nome.', 'error'); return; }
        const rec = { id: item?.id || uid('xray'), bookId: currentBookId, name: nm, type: tp, description: ds, createdAt: item?.createdAt || Date.now(), updatedAt: Date.now(), mentions: item?.mentions || 0 };
        await saveXRayEntry(rec);
        closeModal();
        await refreshBookData();
        setToolTab('xray'); setToolsOpen(true);
        showToast('Item X-Ray salvo.', 'success');
      }}
    ]
  });
}

/* Search in book */
async function searchInBook(term) {
  const q = normalizeTerm(term);
  if (!q) { showToast('Digite um termo para pesquisar.', 'error'); return; }
  if (!book) { showToast('Abra um livro primeiro.', 'error'); return; }
  setToolTab('lookup'); setToolsOpen(true);
  dom.searchResults.innerHTML = '<p class="tool-empty">Pesquisando no livro...</p>';
  const results = [];
  try {
    const spineItems = book.spine?.spineItems || [];
    for (const item of spineItems) {
      try {
        if (item.load) await item.load(book.load.bind(book));
        const matches = item.find ? item.find(q) : [];
        if (Array.isArray(matches)) {
          for (const m of matches) {
            results.push({ cfi: m.cfi, excerpt: m.excerpt || '', sectionHref: item.href || '' });
            if (results.length >= 60) break;
          }
        }
        if (item.unload) item.unload();
      } catch { /* ignore section */ }
      if (results.length >= 60) break;
    }
  } catch (err) {
    console.error('Erro na busca:', err);
  }

  if (!results.length) {
    dom.searchResults.innerHTML = `<p class="tool-empty">Nenhum resultado para "${escapeHtml(q)}".</p>`;
    return;
  }
  dom.searchResults.innerHTML = '';
  const info = document.createElement('p');
  info.className = 'field-hint';
  info.textContent = `${results.length}${results.length>=60?'+':''} resultado(s) para "${q}"`;
  dom.searchResults.appendChild(info);
  for (const r of results) {
    const card = document.createElement('div');
    card.className = 'search-card';
    const ex = escapeHtml(r.excerpt || '');
    const qEsc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const highlighted = ex.replace(new RegExp(qEsc, 'ig'), (m)=>`<mark>${m}</mark>`);
    card.innerHTML = `<div class="search-excerpt">${highlighted || '(trecho encontrado)'}</div>`;
    card.addEventListener('click', async () => {
      clearLinkBackHistory();
      try { await rendition.display(r.cfi); } catch (err) { console.warn(err); showToast('Não foi possível abrir este resultado.', 'error'); }
    });
    dom.searchResults.appendChild(card);
  }
}

/* Share / report / translate */
async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the legacy fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch {
    return false;
  }
}

function openShareOptionsModal({ title, text }) {
  // Site-generated fallback used only on Firefox desktop, which does not
  // expose the Web Share API by default: system e-mail/Messages handlers
  // (mailto:/sms: open the default apps), WhatsApp, or copying the text.
  const mailtoUrl = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`;
  const smsUrl = `sms:?&body=${encodeURIComponent(text)}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
  openModal({
    title: 'Compartilhar trecho',
    bodyHtml: `
      <div class="modal-quote">${escapeHtml(text)}</div>
      <p class="field-hint">O Firefox desktop não oferece a folha de compartilhamento do sistema. Escolha uma opção para enviar o trecho:</p>`,
    actions: [
      { label: 'E-mail do sistema', className: 'btn-primary', onClick: () => { closeModal(); window.location.href = mailtoUrl; } },
      { label: 'Mensagens do sistema', className: 'btn-secondary', onClick: () => { closeModal(); window.location.href = smsUrl; } },
      { label: 'WhatsApp', className: 'btn-secondary', onClick: () => { closeModal(); window.open(whatsappUrl, '_blank', 'noopener,noreferrer'); } },
      {
        label: 'Copiar texto',
        className: 'btn-secondary',
        onClick: async () => {
          closeModal();
          if (await copyTextToClipboard(text)) showToast('Trecho copiado para a área de transferência.', 'success');
          else showToast('Não foi possível copiar o trecho.', 'error');
        },
      },
      { label: 'Cancelar', className: 'btn-secondary', onClick: () => closeModal() },
    ],
  });
}

async function shareSelection() {
  const sel = getSelectionContext();
  if (!sel?.text) { showToast('Selecione um trecho para compartilhar.', 'error'); return; }
  const title = currentBookMeta.title || 'Trecho do livro';
  const author = (currentBookMeta.author || '').trim();
  // Shared text format:
  //   “<selected excerpt>”
  //
  //   — <author>, <book name>
  // Only title (book name) + this text are sent. Do not add a url field:
  // many share targets prioritize the URL and drop the text, which would
  // send only the link to this site instead of the excerpt from the book.
  const attribution = author ? `— ${author}, ${title}` : `— ${title}`;
  const text = `\u201C${sel.text}\u201D\n\n${attribution}`;
  const shareData = { title, text };

  // Firefox desktop does not expose the Web Share API by default, so there
  // use the site-generated sharing options instead of the native sheet.
  const userAgent = navigator.userAgent || '';
  const isFirefoxDesktop = /\bFirefox\//.test(userAgent) && !/Android/.test(userAgent);
  if (isFirefoxDesktop) {
    openShareOptionsModal({ title, text });
    return;
  }

  // Invoke the operating system's native share sheet (Web Share API), which
  // offers every installed app that accepts shared text/URLs. This must be
  // called synchronously from the click handler (transient activation).
  if (typeof navigator.share !== 'function') {
    showToast('Este navegador não oferece a folha de compartilhamento do sistema. Use Chrome, Edge ou Safari atualizados.', 'error', 5000);
    return;
  }
  let canShare = true;
  try {
    canShare = typeof navigator.canShare !== 'function' || navigator.canShare(shareData);
  } catch { canShare = false; }
  if (!canShare) {
    showToast('Este navegador não oferece a folha de compartilhamento do sistema. Use Chrome, Edge ou Safari atualizados.', 'error', 5000);
    return;
  }
  try {
    await navigator.share(shareData);
    showToast('Trecho compartilhado.', 'success');
  } catch (err) {
    // User dismissed the native share sheet: nothing else should happen.
    if (err?.name === 'AbortError') return;
    console.warn('Falha ao abrir a folha de compartilhamento do sistema:', err);
    showToast('Não foi possível abrir a folha de compartilhamento do sistema.', 'error', 5000);
  }
}

function openTranslateForText(text) {
  const t = normalizeTerm(text);
  if (!t) { showToast('Selecione um trecho para traduzir.', 'error'); return; }
  const tr = buildTranslateUrl(t);
  window.open(tr.url, '_blank', 'noopener,noreferrer');
}

async function reportContentError() {
  const sel = getSelectionContext();
  if (!sel || !currentBookId) { showToast('Selecione um trecho para reportar erro.', 'error'); return; }
  openModal({
    title: 'Informar erro de conteúdo',
    bodyHtml: `
      <div class="modal-quote">${escapeHtml(sel.text)}</div>
      <div class="field"><label class="field-label" for="report-desc">Descreva o problema</label><textarea id="report-desc" class="select-input" placeholder="Ex.: erro de formatação, palavra faltando, quebra incorreta..."></textarea></div>
      <p class="modal-meta">O relatório é salvo localmente neste navegador. Você pode copiar e enviar ao fornecedor do livro.</p>
    `,
    actions: [
      { label: 'Cancelar', className: 'btn-secondary', onClick: () => closeModal() },
      { label: 'Salvar relatório', className: 'btn-primary', onClick: async () => {
        const desc = (document.getElementById('report-desc')?.value || '').trim();
        if (!desc) { showToast('Descreva o problema.', 'error'); return; }
        const rec = { id: uid('report'), bookId: currentBookId, type: 'report', cfiRange: sel.cfiRange, text: sel.text, note: desc, color: '#fca5a5', createdAt: Date.now(), updatedAt: Date.now() };
        await saveAnnotation(rec);
        await refreshBookData();
        closeModal();
        clearCurrentSelection();
        showToast('Relatório salvo localmente.', 'success');
      }}
    ]
  });
}

function showXRayForSelection() {
  const sel = getSelectionContext();
  const term = normalizeTerm(sel?.text || dom.lookupInput?.value || '');
  if (!term) { showToast('Selecione um termo para consultar no X-Ray.', 'error'); return; }
  setToolTab('xray'); setToolsOpen(true);
  // Filter display by highlighting matches? simple: show matches at top via modal-like? just scroll; also open editor prefill.
  const matches = xrayCache.filter(x => (x.name||'').toLowerCase().includes(term.toLowerCase()) || term.toLowerCase().includes((x.name||'').toLowerCase()));
  if (matches.length) {
    renderXRay();
    showToast(`${matches.length} item(ns) X-Ray relacionado(s).`, 'success');
  } else {
    openXRayEditor(null, term);
  }
}

async function handleSelectionAction(action) {
  const sel = getSelectionContext();
  const text = normalizeTerm(sel?.text || '');
  switch (action) {
    case 'dictionary':
      if (!text) return showToast('Selecione um trecho.', 'error');
      await lookupTerm(text);
      break;
    case 'wiki':
      if (!text) return showToast('Selecione um trecho.', 'error');
      dom.lookupInput.value = text;
      setToolTab('lookup'); setToolsOpen(true);
      dom.lookupResult.innerHTML = '<p class="tool-empty">Buscando na Wikipédia...</p>';
      { const wiki = await fetchWikipediaSummary(text);
        const url = wiki?.url || `https://pt.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(text)}`;
        dom.lookupResult.innerHTML = wiki
          ? `<div class="result-block"><div class="result-title">Wikipédia</div><div class="result-meta">${escapeHtml(wiki.title)}</div><div class="result-body">${escapeHtml(wiki.extract || '')}\n\n<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Abrir na Wikipédia</a></div></div>`
          : `<div class="result-block"><div class="result-title">Wikipédia</div><div class="result-body">Sem resumo. <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Pesquisar na Wikipédia</a></div></div>`; }
      break;
    case 'note':
      await addNoteFromSelection();
      break;
    case 'highlight': {
      // Close the options menu and keep/show the color dots beside the selection
      closeSelectionMenuOnly();
      showKindleHighlightBar();
      break;
    }
    case 'translate':
      openTranslateForText(text);
      break;
    case 'share':
      await shareSelection();
      break;
    default:
      break;
  }
}

/* ===========================================
   SETTINGS
   =========================================== */
function loadSettings() {
  const saved = loadJson(SETTINGS_KEY, {});
  const merged = { ...DEFAULT_SETTINGS, ...saved };
  // Validate/sanitize
  merged.theme = ['light', 'sepia', 'cream', 'gray', 'dark', 'amoled', 'forest', 'navy', 'custom'].includes(merged.theme) ? merged.theme : DEFAULT_SETTINGS.theme;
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
  merged.wordWise = !!merged.wordWise;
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
    // AMOLED: true black (#000) so OLED/AMOLED pixels stay off; the paper
    // texture is still layered over it (see paperTextureUrl/reader styles).
    amoled: {
      '--reader-bg': '#000000', '--app-bg': '#000000', '--app-bg-subtle': '#050505',
      '--app-surface': '#000000', '--app-surface-2': '#0a0a0a',
      '--app-border': '#232323', '--app-border-strong': '#3a3a3a',
      '--app-text': '#e8e8e8', '--app-text-muted': '#a8a8a8', '--app-text-soft': '#7d7d7d',
      '--app-accent': '#7fc5a9', '--app-accent-hover': '#98d6be', '--app-accent-pale': '#14231e',
      '--app-danger': '#e07a6d', '--app-danger-pale': '#2a1512',
      '--app-control-bg': '#0a0a0a', '--app-control-bg-alt': '#000000',
      '--app-control-track': '#2e2e2e', '--app-control-thumb-border': '#0a0a0a',
      '--app-overlay-bg': 'rgba(0,0,0,0.92)', '--app-muted-surface': '#111111',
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

  // Paper texture strength follows the theme: a bit more visible on light
  // pages, subtler on dark ones (JS overrides the :root fallback).
  document.documentElement.style.setProperty('--paper-texture', paperTextureUrl());
}

function paperTextureUrl() {
  // Paper-grain texture (Kindle-like sheet): fine grain + faint horizontal/vertical fibres.
  let lum = 1;
  try {
    const { bg } = getActiveColors();
    const m = /^#([0-9a-f]{6})$/i.exec(String(bg || '').trim());
    if (m) {
      const n = parseInt(m[1], 16);
      const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    }
  } catch { /* keep defaults */ }
  const strong = !settings.highContrast && lum > 0.6;
  const oN = strong ? '0.16' : '0.1';
  const oH = strong ? '0.09' : '0.06';
  const oV = strong ? '0.06' : '0.04';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' seed='7' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='240' height='240' filter='url(#n)' opacity='${oN}'/><filter id='h'><feTurbulence type='fractalNoise' baseFrequency='0.012 0.22' numOctaves='2' seed='11' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='240' height='240' filter='url(#h)' opacity='${oH}'/><filter id='v'><feTurbulence type='fractalNoise' baseFrequency='0.22 0.012' numOctaves='2' seed='4' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='240' height='240' filter='url(#v)' opacity='${oV}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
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
  const margin = effectiveBookSideMargin();
  const highContrastExtra = settings.highContrast
    ? 'body { text-rendering: optimizeLegibility; } img, svg, video { filter: contrast(1.05); }'
    : '';

  // Use !important to override publisher styles where appropriate for readability controls.
  return {
    'html': {
      'background': `${bg} !important`,
      'background-image': `${paperTextureUrl()} !important`,
      'background-repeat': 'repeat !important',
      'background-size': '240px 240px !important',
    },
    'body': {
      'background': `${bg} !important`,
      'background-image': `${paperTextureUrl()} !important`,
      'background-repeat': 'repeat !important',
      'background-size': '240px 240px !important',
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
      'color': `${({ dark: '#8fd3bf', amoled: '#7fc5a9', gray: '#b7e6d4', forest: '#a8d9a7', navy: '#9fcbff', sepia: '#7a6242', cream: '#8a6a3d', light: '#2f6f5e', custom: '#2f6f5e' })[settings.theme] || '#2f6f5e'} !important`,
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
      'border-left-color': `${['dark','amoled','gray','forest','navy'].includes(settings.theme) ? '#6a6a6a' : '#cfcac0'} !important`,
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

function effectiveBookSideMargin() {
  const margin = clamp(Number(settings.margin) || 48, 16, 120);
  if (settings.columns !== 2) return margin;
  const viewerWidth = dom.viewer?.clientWidth || window.innerWidth;
  if (!viewerWidth || viewerWidth < 720) return margin;
  // epub.js lays the spread out as CSS columns filling the body content
  // box: two columns only fit if the side padding leaves room for
  // 2*columnWidth + gap. Its own intended side padding is gap/2 (gap is
  // viewportWidth/12), so cap the book margin there (minus a small safety
  // margin for rounding) whenever the two-column spread is active.
  const gap = Math.floor(viewerWidth / 12);
  return Math.max(12, Math.min(margin, Math.floor(gap / 2) - 2));
}

function applyInlineBodyStyles(contents) {
  const doc = contents?.document;
  if (!doc || !doc.body) return;
  const { bg, text } = getActiveColors();
  const margin = effectiveBookSideMargin();
  const body = doc.body;
  body.style.background = bg;
  body.style.backgroundImage = paperTextureUrl();
  body.style.backgroundRepeat = 'repeat';
  body.style.backgroundSize = '240px 240px';
  body.style.color = text;
  body.style.setProperty('padding-left', margin + 'px', 'important');
  body.style.setProperty('padding-right', margin + 'px', 'important');
}

function applySpread() {
  if (!rendition) return;
  try {
    if (settings.columns === 2) {
      // epub.js only spreads into two pages when the actual viewer width
      // reaches this minimum (it falls back to one page below it, e.g. on
      // phones or with a narrow column). 720px keeps each page >= ~360px
      // while still activating at the default 860px column width — the
      // previous 900px minimum was unreachable there, so "2 colunas"
      // looked identical to "1 coluna".
      rendition.spread('auto', 720);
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
  if (dom.settingWordWise) dom.settingWordWise.checked = !!settings.wordWise;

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
/* Topbar auto-hide while reading: hides 2s after the last interaction;
   on desktop it reappears when the mouse is over the top region, on mobile
   when the reading area is tapped. Always visible on the home screen. */
function isBookOpen() {
  return document.body.classList.contains('book-open');
}
function setTopbarHidden(hidden) {
  const shouldHide = !!hidden && isBookOpen();
  document.body.classList.toggle('topbar-is-hidden', shouldHide);
  try { dom.topbar?.toggleAttribute('inert', shouldHide); } catch { /* older browsers */ }
  if (shouldHide && dom.topbar?.contains(document.activeElement)) {
    try { document.activeElement?.blur?.(); } catch { /* ignore */ }
  }
}
function clearTopbarHideTimer() {
  if (topbarHideTimer) { clearTimeout(topbarHideTimer); topbarHideTimer = null; }
}
function scheduleTopbarHide() {
  if (!isBookOpen()) return;
  const now = Date.now();
  if (topbarHideTimer && now - lastTopbarScheduleAt < 200) return; // throttle mousemove resets
  lastTopbarScheduleAt = now;
  clearTopbarHideTimer();
  topbarHideTimer = setTimeout(() => {
    topbarHideTimer = null;
    // Focus inside the topbar keeps it visible; focusout reschedules.
    if (dom.topbar?.contains(document.activeElement)) return;
    setTopbarHidden(true);
  }, 2000);
}
function pokeTopbar() {
  if (!isBookOpen()) return;
  setTopbarHidden(false);
  scheduleTopbarHide();
}
function handleTopbarMouseMoveAt(clientY) {
  if (!isBookOpen() || !isFinePointerDevice()) return;
  if (clientY < 70) {
    // Mouse over the topbar/peek region: show and keep visible while there.
    if (document.body.classList.contains('topbar-is-hidden')) setTopbarHidden(false);
    clearTopbarHideTimer();
  } else {
    scheduleTopbarHide();
  }
}
function handleTopbarMouseMove(event) {
  handleTopbarMouseMoveAt(event.clientY);
}

/* Screen Wake Lock: while a book is open, keep the device from locking the
   screen automatically. Browsers without the API simply skip this. */
async function acquireScreenWakeLock() {
  if (!wantScreenWakeLock || screenWakeLock) return;
  if (typeof navigator.wakeLock?.request !== 'function') return;
  if (document.visibilityState && document.visibilityState !== 'visible') return;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    if (!wantScreenWakeLock) {
      try { await sentinel.release(); } catch { /* ignore */ }
      return;
    }
    screenWakeLock = sentinel;
    sentinel.addEventListener('release', () => {
      if (screenWakeLock === sentinel) screenWakeLock = null;
    }, { once: true });
  } catch (err) {
    screenWakeLock = null;
    console.warn(`Wake Lock não disponível (${err?.name || 'erro'}); a tela poderá bloquear automaticamente.`);
  }
}
async function releaseScreenWakeLock() {
  const sentinel = screenWakeLock;
  screenWakeLock = null;
  if (!sentinel) return;
  try { await sentinel.release(); } catch { /* ignore */ }
}
function setScreenWakeLockEnabled(enabled) {
  wantScreenWakeLock = !!enabled;
  if (wantScreenWakeLock) {
    void acquireScreenWakeLock();
  } else {
    void releaseScreenWakeLock();
  }
}

function showReaderUI(hasBook) {
  document.body.classList.toggle('book-open', !!hasBook);
  setScreenWakeLockEnabled(!!hasBook);
  if (hasBook) {
    setTopbarHidden(false);
    scheduleTopbarHide();
  } else {
    clearTopbarHideTimer();
    setTopbarHidden(false);
  }
  dom.emptyState.classList.toggle('is-hidden', hasBook);
  dom.readerFrame.classList.toggle('is-visible', hasBook);
  dom.readerFooterWrap.classList.toggle('is-visible', hasBook);
  dom.readerFooterWrap.setAttribute('aria-hidden', hasBook ? 'false' : 'true');
  if (!hasBook) dom.readerFooterWrap.classList.remove('is-peek-visible');
}

function isFinePointerDevice() {
  try {
    return window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
  } catch {
    return false;
  }
}

function isCoarsePointerDevice() {
  try {
    if (window.matchMedia) return window.matchMedia('(pointer: coarse)').matches;
    return 'ontouchstart' in window;
  } catch {
    return false;
  }
}

function setProgressBarPeek(visible) {
  if (!dom.readerFooterWrap.classList.contains('is-visible')) return;
  // Desktop with mouse: bar is hover-only, click must not pin it open
  if (isFinePointerDevice()) return;
  dom.readerFooterWrap.classList.toggle('is-peek-visible', !!visible);
}

function toggleProgressBarPeek() {
  if (!dom.readerFooterWrap.classList.contains('is-visible')) return;
  // Desktop: clicking the reading area does not show/hide the progress bar;
  // it appears only while hovering the bottom area (CSS :hover).
  if (isFinePointerDevice()) return;
  dom.readerFooterWrap.classList.toggle('is-peek-visible');
}

function syncMobileBrowserOffset() {
  let offset = 0;
  try {
    const supportsDvh = !!window.CSS?.supports?.('height: 100dvh');
    const vv = window.visualViewport;
    const isFullscreen = !!document.fullscreenElement;
    // With dvh support the layout already tracks the visible viewport, so
    // no extra offset is needed. Fallback (no dvh): lift the footer by the
    // part of the layout viewport covered by the browser bar.
    if (!supportsDvh && vv && !isFullscreen) {
      offset = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
    }
  } catch { /* ignore */ }
  document.documentElement.style.setProperty('--mobile-browser-offset', `${offset}px`);
}

function setBookMeta({ title, author, coverUrl, language }) {
  const langValue = Array.isArray(language) ? language[0] : language;
  currentBookMeta = { title: title || '', author: author || '', coverUrl: coverUrl || null, language: typeof langValue === 'string' ? langValue : '' };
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
      clearLinkBackHistory();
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
  if (!SUPPORTED_BOOK_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    showToast('Formato não suportado. Abra um arquivo EPUB, MOBI, AZW, AZW3, TXT, HTML, FB2 ou CBZ.', 'error');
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
    console.error('Erro ao abrir livro:', err);
    setLoading(false);
    showToast(err?.isUserError ? err.message : 'Não foi possível abrir este arquivo. Ele pode estar corrompido ou ser incompatível.', 'error', 5000);
  }
}

async function destroyCurrentBook() {
  // Save current position before tearing down
  saveCurrentPositionNow();
  clearLinkBackHistory();

  hideSelectionMenu();
  closeModal();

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
  annotationsCache = [];
  appliedAnnotations = [];
  vocabCache = [];
  xrayCache = [];
  currentSelection = null;
  dom.viewer.innerHTML = '';
  clearToc();
  setProgress(0, '—');
  dom.progressSlider.value = '0';
  dom.progressSlider.disabled = true;
  renderAnnotations();
  renderVocabulary();
  renderXRay();
  if (dom.searchResults) dom.searchResults.innerHTML = '';
  if (dom.lookupResult) dom.lookupResult.innerHTML = '<p class="tool-empty">Selecione uma palavra no livro para ver definição, Wikipédia e referências.</p>';
}

async function goHome() {
  await destroyCurrentBook();
  currentBookMeta = { title: '', author: '', coverUrl: null, language: '' };
  dom.bookTitle.textContent = 'Nenhum livro aberto';
  dom.bookAuthor.textContent = 'Abra um arquivo de ebook para começar';
  dom.tocBookTitle.textContent = '—';
  dom.tocBookAuthor.textContent = '—';
  dom.bookCover.classList.remove('is-visible');
  dom.bookCover.removeAttribute('src');
  dom.progressPercent.textContent = '0%';
  dom.progressLocation.textContent = '—';
  showReaderUI(false);
  clearToc();
  setSidebarOpen('toc', false);
  setToolsOpen(false);
  await renderRecents();
}

async function loadBookFromArrayBuffer(arrayBuffer, file) {
  await destroyCurrentBook();

  // Convert MOBI/AZW/AZW3/TXT/HTML/FB2/CBZ to a synthetic EPUB in the browser
  // (original bytes are kept for Recents); EPUB files pass through unchanged.
  let epubArrayBuffer = arrayBuffer;
  let keyFile = file;
  try {
    const converted = await convertToEpubIfNeeded(arrayBuffer, file);
    if (converted) {
      epubArrayBuffer = converted.arrayBuffer;
      keyFile = { name: converted.fileName, size: epubArrayBuffer.byteLength };
    }
  } catch (err) {
    setLoading(false);
    throw err;
  }

  // Basic validation: EPUB is a zip (starts with PK)
  const header = new Uint8Array(epubArrayBuffer.slice(0, 4));
  const isZip = header[0] === 0x50 && header[1] === 0x4B;
  if (!isZip) {
    setLoading(false);
    throw new Error('Arquivo não é um EPUB/ZIP válido.');
  }

  book = ePub(epubArrayBuffer);
  currentBookId = null;

  // Wait for book ready
  await book.ready;

  // Metadata
  const metadata = await book.loaded.metadata;
  currentBookId = getBookKey(book, keyFile);

  // Cover
  let coverUrl = null;
  try {
    const coverPath = await book.coverUrl();
    coverUrl = coverPath || null;
  } catch {
    coverUrl = null;
  }

  setBookMeta({
    title: metadata?.title || (file?.name || 'livro').replace(/\.[^.]+$/, ''),
    author: metadata?.creator || '',
    coverUrl,
    language: metadata?.language || '',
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
      const getPageSelection = () => {
        const sel = contents.window?.getSelection?.();
        return sel && !sel.isCollapsed && String(sel.toString() || '').trim().length > 0;
      };
      // Swipe (touch drag) to turn pages on mobile: swipe left = next,
      // swipe right = previous. Side tap zones were removed (they conflicted
      // with tap behaviour); long-press selection is untouched because a
      // selection in progress at touch-down suppresses the swipe.
      let swipeStart = null;
      let swipeConsumedAt = 0;
      const onSwipeStart = (x, y) => {
        swipeStart = { x, y, t: Date.now(), hadSelection: getPageSelection() };
      };
      const onSwipeEnd = (x, y) => {
        if (!swipeStart) return;
        const start = swipeStart;
        swipeStart = null;
        if (start.hadSelection) return;
        if (Date.now() - start.t > 800) return;
        const dx = x - start.x;
        const dy = y - start.y;
        const w = contents.window?.innerWidth || contents.document.documentElement?.clientWidth || 0;
        const threshold = Math.min(80, Math.max(40, w * 0.1));
        if (Math.abs(dx) < threshold) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.6) return;
        swipeConsumedAt = Date.now();
        if (dx < 0) goNext(); else goPrev();
      };
      if ('PointerEvent' in contents.window) {
        contents.document.addEventListener('pointerdown', (e) => {
          if (e.pointerType === 'mouse') return;
          onSwipeStart(e.clientX, e.clientY);
        }, { passive: true });
        contents.document.addEventListener('pointerup', (e) => {
          if (e.pointerType === 'mouse') return;
          onSwipeEnd(e.clientX, e.clientY);
        }, { passive: true });
      } else {
        contents.document.addEventListener('touchstart', (e) => {
          const t = e.changedTouches?.[0];
          if (t) onSwipeStart(t.clientX, t.clientY);
        }, { passive: true });
        contents.document.addEventListener('touchend', (e) => {
          const t = e.changedTouches?.[0];
          if (t) onSwipeEnd(t.clientX, t.clientY);
        }, { passive: true });
      }
      // Mouse movement inside the book page never reaches the parent
      // document, so drive the topbar auto-hide from here as well, mapping
      // the iframe-local Y to a viewport Y via the iframe's own offset.
      contents.document.addEventListener('mousemove', (e) => {
        const frameTop = contents.document.defaultView?.frameElement?.getBoundingClientRect()?.top || 0;
        handleTopbarMouseMoveAt(frameTop + (e.clientY || 0));
      }, { passive: true });
      // Internal-link jumps (footnotes/endnotes jump to another page):
      // remember the page being read before epub.js navigates, so the
      // "Voltar para onde estava" button can return to it. Capture phase
      // runs before epub.js's own link handler.
      contents.document.addEventListener('click', (e) => {
        handleInternalBookLinkClick(contents, e);
      }, true);
      contents.document.addEventListener('click', (e) => {
        // Don't toggle when clicking links inside the book
        if (e.target && e.target.closest && e.target.closest('a')) return;
        // A swipe already turned the page; swallow its trailing click
        if (Date.now() - swipeConsumedAt < 450) return;
        if (!getPageSelection()) {
          window.dispatchEvent(new CustomEvent('reader:page-click'));
          window.dispatchEvent(new CustomEvent('reader:selection-clear'));
        }
      });
    } catch { /* ignore */ }
  });

  // Apply appearance before displaying
  applyAppearance();

  // Events
  rendition.on('relocated', (location) => {
    hideSelectionMenu();
    handleRelocated(location);
  });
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

  rendition.on('selected', (cfiRange, contents) => {
    try {
      const text = normalizeTerm(contents?.window?.getSelection()?.toString() || '');
      if (!text) { clearCurrentSelection(); return; }
      currentSelection = { cfiRange, text, sectionHref: contents?.section?.href || '' };
      showSelectionMenuForContents(contents);
      if (dom.lookupInput) dom.lookupInput.value = text;

      // Word Wise: auto-lookup single words
      if (settings.wordWise && isSingleWord(text)) {
        lookupTerm(text, { saveVocab: true }).catch(() => {});
      }
    } catch (err) {
      console.warn('Erro ao capturar seleção:', err);
    }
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

  // Load annotations / vocab / xray
  await ensureBookDataLoaded();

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

/* Internal-link back history (footnotes/endnotes & cross-references).
   When a link inside the book jumps to another page, epub.js navigates on
   its own; we capture the click (capture phase, before epub.js handles it),
   remember the exact page CFI being read, and show a "Voltar para onde
   estava" button that displays that CFI again. A footnote's own backlink
   (pointing at the reference anchor's id) pops the entry instead of
   pushing a new one, so the button disappears once the reader is back. */
function normalizeBookPath(p) {
  let s = String(p || '').split('#')[0].replace(/^\/+/, '').replace(/^\.\//, '');
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  return s.toLowerCase();
}

function parseInternalBookLink(rawHref, sectionHref) {
  const raw = String(rawHref || '').trim();
  if (!raw || raw === '#') return null;
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(raw)) return null; // protocol-relative external
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null; // any scheme: http:, mailto:, javascript:, ...
  try {
    const basePath = String(sectionHref || 'book.xhtml').split('#')[0].replace(/^\/+/, '') || 'book.xhtml';
    const base = 'https://ebook.invalid/' + basePath.split('/').map(encodeURIComponent).join('/');
    const url = new URL(raw, base);
    let file = url.pathname.replace(/^\//, '');
    try { file = decodeURIComponent(file); } catch { /* keep encoded */ }
    let fragment = '';
    if (url.hash) {
      fragment = url.hash.slice(1);
      try { fragment = decodeURIComponent(fragment); } catch { /* keep raw */ }
    }
    return { file, fragment };
  } catch {
    return null;
  }
}

function collectOriginIds(anchor) {
  const ids = new Set();
  const add = (el) => {
    if (!el || typeof el.getAttribute !== 'function') return;
    const id = el.getAttribute('id') || el.id;
    if (id) ids.add(String(id));
    const nameAttr = el.getAttribute('name');
    if (nameAttr) ids.add(String(nameAttr));
  };
  add(anchor);
  try { anchor.querySelectorAll?.('[id],[name]')?.forEach(add); } catch { /* ignore */ }
  let parent = anchor.parentElement;
  for (let i = 0; parent && i < 2; i += 1) {
    add(parent);
    parent = parent.parentElement;
  }
  return [...ids];
}

function updateBackToOriginButton() {
  if (!dom.backToOrigin) return;
  dom.backToOrigin.hidden = !(linkBackStack.length && rendition);
}

function clearLinkBackHistory() {
  linkBackStack = [];
  updateBackToOriginButton();
}

async function displayInternalLinkTarget(target, rawHref) {
  if (!rendition || !target) return;
  const frag = target.fragment ? '#' + target.fragment : '';
  const candidates = [];
  const primary = target.file + frag;
  if (primary) candidates.push(primary);
  let encoded = '';
  try { encoded = encodeURI(target.file) + frag; } catch { encoded = ''; }
  if (encoded && encoded !== primary) candidates.push(encoded);
  const raw = String(rawHref || '').trim();
  if (raw && !candidates.includes(raw)) candidates.push(raw);
  let lastErr = null;
  for (const candidate of candidates) {
    try {
      await rendition.display(candidate);
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  console.warn('Não foi possível abrir o link interno:', lastErr);
  showToast('Não foi possível abrir a nota/link selecionado.', 'error');
}

async function navigateInternalBookLink(event, target, rawHref) {
  // We navigate ourselves with the package-relative path resolved above
  // instead of letting epub.js resolve the anchor's absolute href: under
  // file:// in Firefox that resolution fails ("No Section Found") for
  // links to another section file, so the note never opens there.
  try { event.preventDefault(); event.stopPropagation(); } catch { /* ignore */ }
  await displayInternalLinkTarget(target, rawHref);
}

async function handleInternalBookLinkClick(contents, event) {
  try {
    const targetEl = event?.target;
    if (!targetEl || typeof targetEl.closest !== 'function' || !rendition) return;
    const anchor = targetEl.closest('a');
    if (!anchor) return;
    const linkTarget = anchor.getAttribute?.('target') || '';
    if (linkTarget && linkTarget.toLowerCase() !== '_self') return;
    let rawHref = anchor.getAttribute?.('href') || '';
    if (!rawHref) {
      try { rawHref = anchor.getAttributeNS?.('http://www.w3.org/1999/xlink', 'href') || ''; } catch { rawHref = ''; }
    }
    let sectionHref = '';
    try { sectionHref = contents?.section?.href || ''; } catch { sectionHref = ''; }
    let location = null;
    try { location = rendition.currentLocation(); } catch { location = null; }
    if (!sectionHref) sectionHref = location?.start?.href || '';
    const target = parseInternalBookLink(rawHref, sectionHref);
    if (!target) return; // external link: epub.js/browser handles it, no back page needed

    const top = linkBackStack[linkBackStack.length - 1];
    // Footnote backlink: jumps back to the reference anchor on the origin
    // page/section, so this entry is consumed rather than a new one pushed.
    if (
      top && target.fragment &&
      normalizeBookPath(target.file) === normalizeBookPath(top.originFile || '') &&
      (top.originIds || []).includes(target.fragment)
    ) {
      linkBackStack.pop();
      updateBackToOriginButton();
      await navigateInternalBookLink(event, target, rawHref);
      return;
    }

    let originCfi = location?.start?.cfi || '';
    if (!originCfi) {
      try { originCfi = contents?.cfiFromElement?.(anchor) || ''; } catch { originCfi = ''; }
    }
    if (!originCfi) return;
    if (top?.cfi === originCfi) {
      updateBackToOriginButton();
      await navigateInternalBookLink(event, target, rawHref);
      return;
    }

    linkBackStack.push({
      cfi: originCfi,
      originFile: location?.start?.href || sectionHref,
      originIds: collectOriginIds(anchor),
      targetFile: target.file,
      targetFragment: target.fragment,
    });
    if (linkBackStack.length > 20) linkBackStack.splice(0, linkBackStack.length - 20);
    updateBackToOriginButton();
    await navigateInternalBookLink(event, target, rawHref);
  } catch (err) {
    console.warn('Falha ao registrar página anterior ao link:', err);
  }
}

async function goBackToOrigin() {
  const entry = linkBackStack.pop();
  updateBackToOriginButton();
  if (!entry?.cfi || !rendition) return;
  try {
    await rendition.display(entry.cfi);
  } catch (err) {
    console.warn('Falha ao voltar para a página anterior ao link:', err);
    linkBackStack.push(entry);
    updateBackToOriginButton();
    showToast('Não foi possível voltar para onde estava.', 'error');
  }
}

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
    clearLinkBackHistory();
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
    clearLinkBackHistory();
    await rendition.display(flat[idx + 1].href);
  } else {
    await goNext();
  }
}

async function seekToPercent(percent0to100) {
  if (!book || !rendition) return;
  clearLinkBackHistory();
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
  const toolsOpen = dom.toolsPanel?.getAttribute('aria-hidden') === 'false';
  const isMobile = window.innerWidth <= 1280; // tools panel overlays up to 1280
  const tocMobile = window.innerWidth <= 1024;
  let backdrop = document.getElementById('sidebar-backdrop');
  const host = document.querySelector('.workspace') || document.body;
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'sidebar-backdrop';
    backdrop.className = 'sidebar-backdrop';
    backdrop.addEventListener('click', () => {
      setSidebarOpen('toc', false);
      setSidebarOpen('appearance', false);
      setToolsOpen(false);
    });
    host.appendChild(backdrop);
  } else if (backdrop.parentElement !== host) {
    host.appendChild(backdrop);
  }
  const show = (tocMobile && tocOpen) || (isMobile && (appearanceOpen || toolsOpen));
  backdrop.classList.toggle('is-visible', !!show);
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
  dom.btnBackToOrigin?.addEventListener('click', () => { goBackToOrigin(); });
  dom.btnDismissBackToOrigin?.addEventListener('click', clearLinkBackHistory);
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
    if (document.visibilityState === 'hidden') {
      saveCurrentPositionNow();
    } else if (document.visibilityState === 'visible' && wantScreenWakeLock) {
      // The browser auto-releases the wake lock while hidden; reacquire it
      // when the reader returns, as long as a book is still open.
      void acquireScreenWakeLock();
    }
  });

  // Resize: re-apply spread and backdrop
  const onResize = debounce(() => {
    applySpread();
    syncBackdrop();
    syncMobileBrowserOffset();
    if (dom.selectionMenu?.classList.contains('is-visible')) {
      positionSelectionMenuBesideHighlightBar();
    }
    // epub.js needs a resize nudge sometimes
    if (rendition) {
      try { rendition.resize(); } catch { /* ignore */ }
    }
  }, 150);
  window.addEventListener('resize', onResize);
  // Mobile browser bar show/hide and fullscreen changes affect the footer position
  window.visualViewport?.addEventListener('resize', syncMobileBrowserOffset);
  document.addEventListener('fullscreenchange', syncMobileBrowserOffset);
  syncMobileBrowserOffset();

  // When focus enters viewer frame, keep it focusable
  dom.viewerWrap.addEventListener('click', () => {
    dom.readerFrame.focus({ preventScroll: true });
  });

  // Topbar auto-hide: desktop reappears on hover over the top region (and
  // hides 2s after the mouse leaves it / stops moving); never hide while a
  // topbar control has focus.
  document.addEventListener('mousemove', handleTopbarMouseMove, { passive: true });
  document.addEventListener('keydown', (e) => {
    // Keyboard users tabbing through controls must be able to reveal the
    // hidden topbar (its controls are inert/visibility-hidden while hidden).
    if (e.key === 'Tab' && isBookOpen()) setTopbarHidden(false);
  });
  dom.topbar?.addEventListener('focusin', () => {
    setTopbarHidden(false);
    clearTopbarHideTimer();
  });
  dom.topbar?.addEventListener('focusout', (e) => {
    if (!dom.topbar.contains(e.relatedTarget)) scheduleTopbarHide();
  });

  // Toggle progress bar on click/tap in the reading area; on mobile a tap
  // also brings the topbar back (it auto-hides again after 2s).
  window.addEventListener('reader:page-click', () => {
    if (isCoarsePointerDevice()) pokeTopbar();
    toggleProgressBarPeek();
  });
  window.addEventListener('reader:selection-clear', () => {
    clearCurrentSelection();
  });
  dom.readerStage.addEventListener('click', (e) => {
    if (e.target.closest('.nav-arrow')) return;
    if (e.target.closest('.reader-footer-wrap')) return;
    if (e.target.closest('button')) return;
    if (e.target.closest('a')) return;
    if (e.target.closest('input')) return;
    if (isCoarsePointerDevice()) pokeTopbar();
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

  // Tools panel
  dom.btnTools?.addEventListener('click', () => toggleTools(activeToolTab || 'lookup'));
  dom.btnSearch?.addEventListener('click', () => { toggleTools('lookup'); setTimeout(()=>dom.bookSearchInput?.focus(), 50); });
  dom.btnCloseTools?.addEventListener('click', () => setToolsOpen(false));
  dom.toolTabs.forEach((btn) => btn.addEventListener('click', () => setToolTab(btn.dataset.toolTab)));

  dom.btnLookup?.addEventListener('click', () => lookupTerm(dom.lookupInput?.value || ''));
  dom.lookupInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookupTerm(dom.lookupInput.value); } });
  dom.btnLookupWiki?.addEventListener('click', async () => {
    const t = normalizeTerm(dom.lookupInput?.value || lastLookupTerm || getSelectionContext()?.text || '');
    if (!t) return showToast('Digite ou selecione um termo.', 'error');
    const wiki = await fetchWikipediaSummary(t);
    const url = wiki?.url || `https://pt.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(t)}`;
    if (wiki) {
      dom.lookupResult.innerHTML = `<div class="result-block"><div class="result-title">Wikipédia</div><div class="result-meta">${escapeHtml(wiki.title)}</div><div class="result-body">${escapeHtml(wiki.extract || '')}\n\n<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Abrir na Wikipédia</a></div></div>`;
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  });
  dom.btnLookupTranslate?.addEventListener('click', () => openTranslateForText(dom.lookupInput?.value || lastLookupTerm || getSelectionContext()?.text || ''));
  dom.btnLookupSearchBook?.addEventListener('click', () => { const t = normalizeTerm(dom.lookupInput?.value || ''); if (t) { dom.bookSearchInput.value = t; searchInBook(t); } });

  dom.btnBookSearch?.addEventListener('click', () => searchInBook(dom.bookSearchInput?.value || ''));
  dom.bookSearchInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); searchInBook(dom.bookSearchInput.value); } });

  dom.btnVocabFlashcards?.addEventListener('click', openFlashcards);
  dom.btnVocabClear?.addEventListener('click', async () => {
    if (!currentBookId || !vocabCache.length) return;
    if (!(await confirmModal('Limpar todo o vocabulário deste livro?','Limpar vocabulário'))) return;
    for (const v of vocabCache) await deleteVocabEntry(v.id);
    await refreshVocabOnly();
  });
  dom.btnXrayAdd?.addEventListener('click', () => {
    if (!currentBookId) return showToast('Abra um livro primeiro.', 'error');
    openXRayEditor(null, normalizeTerm(getSelectionContext()?.text || dom.lookupInput?.value || ''));
  });

  dom.settingWordWise?.addEventListener('change', (e) => { updateSetting({ wordWise: !!e.target.checked }); });

  dom.selectionMenu?.addEventListener('click', async (e) => {
    const hl = e.target.closest('[data-hl]');
    if (hl) { await addHighlight(hl.dataset.hl); return; }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action !== 'highlight') hideSelectionMenu();
    await handleSelectionAction(action);
  });

  // Kindle-style highlight dots (floating palette)
  dom.highlightColors?.addEventListener('click', async (e) => {
    const hl = e.target.closest('[data-hl]');
    if (hl) await addHighlight(hl.dataset.hl);
  });
  // Hamburger inside the color palette: opens the options menu beside the palette
  dom.btnSelectionMenuInline?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSelectionMenu();
  });

  dom.modalClose?.addEventListener('click', () => { if (!isModalJustOpened()) closeModal(); });
  dom.modalOverlay?.addEventListener('click', (e) => { if (e.target === dom.modalOverlay && !isModalJustOpened()) closeModal(); });

  document.addEventListener('click', (e) => {
    if (e.target.closest('#selection-menu')) return;
    if (e.target.closest('#highlight-colors')) return;
    if (e.target.closest('.modal-overlay')) return;
    if (!e.target.closest('#viewer-wrap') && !e.target.closest('.nav-arrow')) hideSelectionMenu();
  });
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
})(window);
