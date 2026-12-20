// Warstwa przechowywania: IndexedDB (główna) z awaryjnym localStorage.
// Ustawienia trzymamy w localStorage (małe, potrzebne przed renderem).

const DB_NAME = 'sedziowanie-mecze';
const DB_VERSION = 1;
const STORES = ['matches', 'settlements'];
const LS_PREFIX = 'sm.';

let dbPromise = null;
let useLocalStorage = false;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in self)) { reject(new Error('Brak IndexedDB')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('matches')) {
        const s = db.createObjectStore('matches', { keyPath: 'id' });
        s.createIndex('date', 'date');
      }
      if (!db.objectStoreNames.contains('settlements')) {
        db.createObjectStore('settlements', { keyPath: 'month' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Baza zablokowana przez inną kartę'));
  });
  return dbPromise;
}

function lsRead(store) {
  try { return JSON.parse(localStorage.getItem(LS_PREFIX + store) || '[]'); } catch { return []; }
}
function lsWrite(store, rows) {
  localStorage.setItem(LS_PREFIX + store, JSON.stringify(rows));
}
function keyOf(store) { return store === 'settlements' ? 'month' : 'id'; }

function tx(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transakcja przerwana'));
  });
}

export async function init() {
  try {
    await openDb();
  } catch (e) {
    console.warn('IndexedDB niedostępne – używam localStorage', e);
    useLocalStorage = true;
  }
  return { backend: useLocalStorage ? 'localStorage' : 'IndexedDB' };
}

export async function getAll(store) {
  if (useLocalStorage) return lsRead(store);
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function put(store, value) {
  return putMany(store, [value]);
}

export async function putMany(store, values) {
  if (!values.length) return;
  if (useLocalStorage) {
    const k = keyOf(store);
    const rows = lsRead(store);
    const map = new Map(rows.map(r => [r[k], r]));
    values.forEach(v => map.set(v[k], v));
    lsWrite(store, [...map.values()]);
    return;
  }
  const db = await openDb();
  await tx(db, store, 'readwrite', s => { values.forEach(v => s.put(v)); });
}

export async function remove(store, key) {
  return removeMany(store, [key]);
}

export async function removeMany(store, keys) {
  if (!keys.length) return;
  if (useLocalStorage) {
    const k = keyOf(store);
    const set = new Set(keys);
    lsWrite(store, lsRead(store).filter(r => !set.has(r[k])));
    return;
  }
  const db = await openDb();
  await tx(db, store, 'readwrite', s => { keys.forEach(key => s.delete(key)); });
}

export async function clear(store) {
  if (useLocalStorage) { lsWrite(store, []); return; }
  const db = await openDb();
  await tx(db, store, 'readwrite', s => { s.clear(); });
}

export async function clearAll() {
  for (const s of STORES) await clear(s);
}

// ---- Ustawienia ----
export function loadSettings(defaults) {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(LS_PREFIX + 'settings') || '{}') };
  } catch {
    return { ...defaults };
  }
}
export function saveSettings(settings) {
  localStorage.setItem(LS_PREFIX + 'settings', JSON.stringify(settings));
}

export async function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) {
    try { return await navigator.storage.persist(); } catch { return false; }
  }
  return false;
}
export async function storageInfo() {
  const info = { persisted: false, usage: null, quota: null, backend: useLocalStorage ? 'localStorage' : 'IndexedDB' };
  try {
    if (navigator.storage?.persisted) info.persisted = await navigator.storage.persisted();
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      info.usage = e.usage; info.quota = e.quota;
    }
  } catch { /* brak danych */ }
  return info;
}
