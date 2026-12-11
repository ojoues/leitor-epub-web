/**
 * Storage helpers: localStorage for settings/positions and IndexedDB for fonts.
 */

const DB_NAME = 'epub-reader-db';
const DB_VERSION = 1;
const FONT_STORE = 'fonts';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FONT_STORE)) {
        db.createObjectStore(FONT_STORE, { keyPath: 'id' });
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

export function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/* ---------- Fonts (IndexedDB) ---------- */

export async function getAllFonts() {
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

export async function saveFontRecord(record) {
  return dbRequest('readwrite', FONT_STORE, (store) => store.put(record));
}

export async function deleteFontRecord(id) {
  return dbRequest('readwrite', FONT_STORE, (store) => store.delete(id));
}

export async function getFontRecord(id) {
  return dbRequest('readonly', FONT_STORE, (store) => store.get(id));
}

/* ---------- Book positions ---------- */

const POSITIONS_KEY = 'epub-reader:positions';

export function loadPositions() {
  return loadJson(POSITIONS_KEY, {});
}

export function savePosition(bookId, location) {
  if (!bookId || !location) return;
  const positions = loadPositions();
  positions[bookId] = {
    ...location,
    updatedAt: Date.now(),
  };
  saveJson(POSITIONS_KEY, positions);
}

export function getPosition(bookId) {
  if (!bookId) return null;
  const positions = loadPositions();
  return positions[bookId] || null;
}
