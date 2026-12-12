(function (global) {
'use strict';
const { getAllFonts, saveFontRecord, deleteFontRecord } = global.EbookStorage;

/**
 * Font management: import, validate, persist (IndexedDB) and register (FontFace API).
 */

const ACCEPTED_EXTENSIONS = ['ttf', 'otf', 'woff', 'woff2'];
const FORMAT_MAP = {
  ttf: 'truetype',
  otf: 'opentype',
  woff: 'woff',
  woff2: 'woff2',
};
const MAX_FONT_SIZE = 15 * 1024 * 1024; // 15MB

/** @type {Array<{id:string,name:string,family:string,format:string,createdAt:number,data:ArrayBuffer}>} */
let fonts = [];

/** @type {Map<string, string>} fontId -> blob URL */
const blobUrls = new Map();

function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'font_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

function getExtension(filename) {
  const parts = String(filename || '').toLowerCase().trim().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

function sanitizeFamilyName(name) {
  // Keep it readable but safe for CSS.
  return String(name || '')
    .replace(/[\r\n\t\f"';{}()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'Fonte importada';
}

function makeFamilyId(id) {
  return `ImportedFont-${id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12) || Date.now().toString(36)}`;
}

function getMimeForFormat(format) {
  switch (format) {
    case 'woff2': return 'font/woff2';
    case 'woff': return 'font/woff';
    case 'otf': return 'font/otf';
    case 'ttf': return 'font/ttf';
    default: return 'application/octet-stream';
  }
}

function getBlobUrl(record) {
  const existing = blobUrls.get(record.id);
  if (existing) return existing;
  const blob = new Blob([record.data], { type: getMimeForFormat(record.format) });
  const url = URL.createObjectURL(blob);
  blobUrls.set(record.id, url);
  return url;
}

function revokeBlobUrl(id) {
  const url = blobUrls.get(id);
  if (url) {
    try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    blobUrls.delete(id);
  }
}

function cssFontFamily(family) {
  // Quote if needed.
  if (/^[a-zA-Z0-9_-]+$/.test(family)) return family;
  return "'" + family.replace(/'/g, "\\'") + "'";
}

function getFontFamilyValue(record) {
  return `${cssFontFamily(record.family)}, serif`;
}

function getFonts() {
  return fonts.slice();
}

function getFontById(id) {
  return fonts.find((f) => f.id === id) || null;
}

function getFontByFamilyValue(value) {
  return fonts.find((f) => getFontFamilyValue(f) === value) || null;
}

async function registerFontFace(record) {
  const sourceUrl = getBlobUrl(record);
  const format = FORMAT_MAP[record.format] || record.format;
  const face = new FontFace(record.family, `url(${sourceUrl}) format('${format}')`, {
    style: 'normal',
    weight: '100 900',
    display: 'swap',
  });
  const loaded = await face.load();
  // Replace any existing face with same family to avoid duplicates.
  try {
    const existing = Array.from(document.fonts.values()).filter((f) => f.family === record.family);
    for (const old of existing) document.fonts.delete(old);
  } catch {
    // document.fonts may not support iteration/delete in some environments
  }
  document.fonts.add(loaded);
  return loaded;
}

async function loadSavedFonts() {
  fonts = [];
  const records = await getAllFonts();
  const loaded = [];
  for (const record of records) {
    if (!record || !record.id || !record.data || !record.family) continue;
    try {
      await registerFontFace(record);
      loaded.push(record);
    } catch (err) {
      // Keep the record in memory so the user can see/remove it, but mark as failed.
      console.warn('Falha ao registrar fonte salva:', record.name, err);
      loaded.push({ ...record, _loadError: true });
    }
  }
  fonts = loaded;
  return getFonts();
}

function inferFormat(file) {
  const ext = getExtension(file.name);
  if (ACCEPTED_EXTENSIONS.includes(ext)) return ext;

  // Fallback by MIME
  const type = String(file.type || '').toLowerCase();
  if (type.includes('woff2')) return 'woff2';
  if (type.includes('woff')) return 'woff';
  if (type.includes('otf') || type.includes('opentype')) return 'otf';
  if (type.includes('ttf') || type.includes('truetype')) return 'ttf';
  return '';
}

function baseName(filename) {
  const name = String(filename || '').replace(/\.[^.]+$/, '');
  return sanitizeFamilyName(name) || 'Fonte importada';
}

async function importFontFile(file) {
  if (!file) throw new Error('Nenhum arquivo foi selecionado.');

  const format = inferFormat(file);
  if (!ACCEPTED_EXTENSIONS.includes(format)) {
    throw new Error('Formato não suportado. Use arquivos .ttf, .otf, .woff ou .woff2.');
  }

  if (file.size <= 0) {
    throw new Error('O arquivo de fonte está vazio.');
  }
  if (file.size > MAX_FONT_SIZE) {
    throw new Error('A fonte é muito grande (máximo 15 MB).');
  }

  const data = await file.arrayBuffer();
  if (!data || data.byteLength < 4) {
    throw new Error('O arquivo de fonte parece inválido.');
  }

  // Basic signature checks
  const bytes = new Uint8Array(data.slice(0, 4));
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const isTtf = bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00;
  const isOtf = tag === 'OTTO';
  const isWoff = tag === 'wOFF';
  const isWoff2 = tag === 'wOF2';
  const isTtc = tag === 'ttcf';
  const known = isTtf || isOtf || isWoff || isWoff2 || isTtc;
  if (!known) {
    // Some valid fonts may have unusual signatures, but this catches most bad files.
    // We'll still try to load via FontFace below; only warn by throwing if clearly wrong.
    // Check for HTML/zip/plain text common mistakes.
    const head = String.fromCharCode(...new Uint8Array(data.slice(0, 16))).toLowerCase();
    if (head.includes('<!do') || head.includes('<htm') || head.includes('pk\x03\x04')) {
      throw new Error('O arquivo selecionado não parece ser uma fonte válida.');
    }
  }

  const displayName = baseName(file.name);
  // Avoid duplicate names by adding a suffix when necessary.
  let finalName = displayName;
  const existingNames = new Set(fonts.map((f) => f.name.toLowerCase()));
  if (existingNames.has(finalName.toLowerCase())) {
    let n = 2;
    while (existingNames.has((displayName + ' ' + n).toLowerCase())) n++;
    finalName = displayName + ' ' + n;
  }

  const id = uid();
  const family = makeFamilyId(id);
  const record = {
    id,
    name: finalName,
    family,
    format,
    size: file.size,
    createdAt: Date.now(),
    data,
  };

  // Validate by actually loading with FontFace before saving.
  try {
    await registerFontFace(record);
  } catch (err) {
    revokeBlobUrl(id);
    console.error('Falha ao carregar fonte:', err);
    throw new Error('Não foi possível carregar esta fonte. O arquivo pode estar corrompido ou ser incompatível.');
  }

  try {
    await saveFontRecord(record);
  } catch (err) {
    // Clean up registered font if persistence fails.
    try {
      const toDelete = Array.from(document.fonts.values()).filter((f) => f.family === family);
      for (const f of toDelete) document.fonts.delete(f);
    } catch { /* ignore */ }
    revokeBlobUrl(id);
    console.error('Falha ao salvar fonte:', err);
    throw new Error('A fonte foi carregada, mas não pôde ser salva no navegador. Verifique o espaço de armazenamento.');
  }

  fonts.push(record);
  return record;
}

async function removeFont(id) {
  const record = fonts.find((f) => f.id === id);
  if (!record) return false;

  await deleteFontRecord(id);

  // Remove from document.fonts
  try {
    const toDelete = Array.from(document.fonts.values()).filter((f) => f.family === record.family);
    for (const f of toDelete) document.fonts.delete(f);
  } catch { /* ignore */ }

  revokeBlobUrl(id);
  fonts = fonts.filter((f) => f.id !== id);
  return true;
}

function getFontFaceCss(record) {
  const sourceUrl = getBlobUrl(record);
  const format = FORMAT_MAP[record.format] || record.format;
  return `@font-face{font-family:${cssFontFamily(record.family)};src:url(${sourceUrl}) format('${format}');font-weight:100 900;font-style:normal;font-display:swap;}`;
}

function getAllFontFaceCss() {
  return fonts.filter((f) => !f._loadError).map(getFontFaceCss).join('\n');
}

/**
 * Injects @font-face rules for imported fonts into an epub.js rendition content document.
 */
function injectFontsIntoContents(contents) {
  const doc = contents?.document;
  if (!doc || !doc.head) return;
  const css = getAllFontFaceCss();
  const existing = doc.getElementById('epub-reader-imported-fonts');
  if (!css) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.textContent = css;
    return;
  }
  const style = doc.createElement('style');
  style.id = 'epub-reader-imported-fonts';
  style.textContent = css;
  doc.head.appendChild(style);
}

global.EbookFonts = { getFontFamilyValue, getFonts, getFontById, getFontByFamilyValue, loadSavedFonts, importFontFile, removeFont, getFontFaceCss, getAllFontFaceCss, injectFontsIntoContents };
})(window);
