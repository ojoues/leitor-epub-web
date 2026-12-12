(function (global) {
'use strict';
/**
 * Storage helpers: localStorage for settings/positions and IndexedDB for fonts.
 */

const DB_NAME = 'epub-reader-db';
const DB_VERSION = 3;
const FONT_STORE = 'fonts';
const RECENT_STORE = 'recent-books';
const ANNOTATION_STORE = 'annotations';
const VOCAB_STORE = 'vocabulary';
const XRAY_STORE = 'xray';
const MAX_RECENT_BOOKS = 10;

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FONT_STORE)) {
        db.createObjectStore(FONT_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(RECENT_STORE)) {
        const store = db.createObjectStore(RECENT_STORE, { keyPath: 'id' });
        store.createIndex('lastOpened', 'lastOpened', { unique: false });
      }
      if (!db.objectStoreNames.contains(ANNOTATION_STORE)) {
        const store = db.createObjectStore(ANNOTATION_STORE, { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
        store.createIndex('bookType', ['bookId', 'type'], { unique: false });
      }
      if (!db.objectStoreNames.contains(VOCAB_STORE)) {
        const store = db.createObjectStore(VOCAB_STORE, { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
        store.createIndex('word', 'word', { unique: false });
      }
      if (!db.objectStoreNames.contains(XRAY_STORE)) {
        const store = db.createObjectStore(XRAY_STORE, { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Não foi possível abrir o banco de dados local.'));
  });
}

async function dbRequest(mode, storeName, action) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let request;
    try {
      request = action(store);
    } catch (err) {
      db.close();
      reject(err);
      return;
    }
    tx.oncomplete = () => {
      db.close();
      resolve(request ? request.result : undefined);
    };
    tx.onerror = () => {
      const err = tx.error || request?.error || new Error('Erro no banco de dados local.');
      db.close();
      reject(err);
    };
    tx.onabort = () => {
      const err = tx.error || new Error('Operação cancelada no banco de dados local.');
      db.close();
      reject(err);
    };
  });
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeKey(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/* ---------- Fonts (IndexedDB) ---------- */

async function getAllFonts() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FONT_STORE, 'readonly');
    const store = tx.objectStore(FONT_STORE);
    const request = store.getAll();
    request.onsuccess = () => {
      const result = Array.isArray(request.result) ? request.result : [];
      // Sort by creation time, newest last
      result.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      resolve(result);
    };
    request.onerror = () => reject(request.error || new Error('Não foi possível carregar as fontes salvas.'));
    tx.oncomplete = () => db.close();
    tx.onabort = () => {
      const err = tx.error || new Error('Leitura de fontes cancelada.');
      db.close();
      reject(err);
    };
  });
}

async function saveFontRecord(record) {
  return dbRequest('readwrite', FONT_STORE, (store) => store.put(record));
}

async function deleteFontRecord(id) {
  return dbRequest('readwrite', FONT_STORE, (store) => store.delete(id));
}

async function getFontRecord(id) {
  return dbRequest('readonly', FONT_STORE, (store) => store.get(id));
}

/* ---------- Book positions ---------- */

const POSITIONS_KEY = 'epub-reader:positions';

function loadPositions() {
  return loadJson(POSITIONS_KEY, {});
}

function savePosition(bookId, location) {
  if (!bookId || !location) return;
  const positions = loadPositions();
  positions[bookId] = {
    ...location,
    updatedAt: Date.now(),
  };
  saveJson(POSITIONS_KEY, positions);
}

function getPosition(bookId) {
  if (!bookId) return null;
  const positions = loadPositions();
  return positions[bookId] || null;
}

/* ---------- Recent books (IndexedDB) ---------- */

async function getRecentBooks() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECENT_STORE, 'readonly');
    const store = tx.objectStore(RECENT_STORE);
    const request = store.getAll();
    request.onsuccess = () => {
      const items = Array.isArray(request.result) ? request.result : [];
      // Sort by lastOpened desc
      items.sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0));
      // Return without heavy data by default? We'll keep data but callers can ignore.
      resolve(items);
    };
    request.onerror = () => reject(request.error || new Error('Não foi possível carregar os livros recentes.'));
    tx.oncomplete = () => db.close();
    tx.onabort = () => { const err = tx.error || new Error('Leitura cancelada.'); db.close(); reject(err); };
  });
}

async function getRecentBook(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECENT_STORE, 'readonly');
    const store = tx.objectStore(RECENT_STORE);
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('Não foi possível carregar o livro recente.'));
    tx.oncomplete = () => db.close();
    tx.onabort = () => { const err = tx.error || new Error('Leitura cancelada.'); db.close(); reject(err); };
  });
}

async function saveRecentBook(record) {
  if (!record || !record.id) return;
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(RECENT_STORE, 'readwrite');
    const store = tx.objectStore(RECENT_STORE);
    store.put(record);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { const err = tx.error || new Error('Não foi possível salvar o livro recente.'); db.close(); reject(err); };
    tx.onabort = () => { const err = tx.error || new Error('Operação cancelada.'); db.close(); reject(err); };
  });
  await trimRecentBooks(MAX_RECENT_BOOKS);
}

async function deleteRecentBook(id) {
  if (!id) return;
  return dbRequest('readwrite', RECENT_STORE, (store) => store.delete(id));
}

async function trimRecentBooks(maxItems) {
  const items = await getRecentBooks();
  if (items.length <= maxItems) return;
  const toDelete = items.slice(maxItems);
  for (const item of toDelete) {
    try { await deleteRecentBook(item.id); } catch { /* ignore */ }
  }
}


/* ---------- Annotations (highlights/notes) ---------- */
async function getAnnotations(bookId) {
  if (!bookId) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ANNOTATION_STORE, 'readonly');
    const store = tx.objectStore(ANNOTATION_STORE);
    const idx = store.index('bookId');
    const req = idx.getAll(bookId);
    req.onsuccess = () => {
      const items = Array.isArray(req.result) ? req.result : [];
      items.sort((a,b) => (a.createdAt||0) - (b.createdAt||0));
      resolve(items);
    };
    req.onerror = () => reject(req.error || new Error('Não foi possível carregar anotações.'));
    tx.oncomplete = () => db.close();
    tx.onabort = () => { const err = tx.error || new Error('Leitura cancelada.'); db.close(); reject(err); };
  });
}

async function saveAnnotation(record) {
  return dbRequest('readwrite', ANNOTATION_STORE, (store) => store.put(record));
}

async function deleteAnnotation(id) {
  return dbRequest('readwrite', ANNOTATION_STORE, (store) => store.delete(id));
}

/* ---------- Vocabulary ---------- */
async function getVocabulary(bookId) {
  if (!bookId) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VOCAB_STORE, 'readonly');
    const store = tx.objectStore(VOCAB_STORE);
    const idx = store.index('bookId');
    const req = idx.getAll(bookId);
    req.onsuccess = () => {
      const items = Array.isArray(req.result) ? req.result : [];
      items.sort((a,b) => (b.createdAt||0) - (a.createdAt||0));
      resolve(items);
    };
    req.onerror = () => reject(req.error || new Error('Não foi possível carregar vocabulário.'));
    tx.oncomplete = () => db.close();
    tx.onabort = () => { const err = tx.error || new Error('Leitura cancelada.'); db.close(); reject(err); };
  });
}

async function saveVocabEntry(record) {
  return dbRequest('readwrite', VOCAB_STORE, (store) => store.put(record));
}

async function deleteVocabEntry(id) {
  return dbRequest('readwrite', VOCAB_STORE, (store) => store.delete(id));
}

/* ---------- X-Ray ---------- */
async function getXRayEntries(bookId) {
  if (!bookId) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(XRAY_STORE, 'readonly');
    const store = tx.objectStore(XRAY_STORE);
    const idx = store.index('bookId');
    const req = idx.getAll(bookId);
    req.onsuccess = () => {
      const items = Array.isArray(req.result) ? req.result : [];
      items.sort((a,b) => (a.name||'').localeCompare(b.name||'', 'pt-BR'));
      resolve(items);
    };
    req.onerror = () => reject(req.error || new Error('Não foi possível carregar X-Ray.'));
    tx.oncomplete = () => db.close();
    tx.onabort = () => { const err = tx.error || new Error('Leitura cancelada.'); db.close(); reject(err); };
  });
}

async function saveXRayEntry(record) {
  return dbRequest('readwrite', XRAY_STORE, (store) => store.put(record));
}

async function deleteXRayEntry(id) {
  return dbRequest('readwrite', XRAY_STORE, (store) => store.delete(id));
}

global.EbookStorage = { loadJson, saveJson, removeKey, getAllFonts, saveFontRecord, deleteFontRecord, getFontRecord, loadPositions, savePosition, getPosition, getRecentBooks, getRecentBook, saveRecentBook, deleteRecentBook, getAnnotations, saveAnnotation, deleteAnnotation, getVocabulary, saveVocabEntry, deleteVocabEntry, getXRayEntries, saveXRayEntry, deleteXRayEntry };
})(window);
