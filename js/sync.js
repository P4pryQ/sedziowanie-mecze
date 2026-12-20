// Synchronizacja między urządzeniami przez sekretny GitHub Gist.
// Każde urządzenie trzyma pełną kopię danych (offline-first). Synchronizacja pobiera plik z gista,
// scala go z danymi lokalnymi (nowsza zmiana wygrywa, usunięcia są respektowane) i zapisuje wynik
// z powrotem – lokalnie i w giście.
import { syncSnapshot, applySynced, onLocalChange, state } from './store.js';

const API = 'https://api.github.com';
const FILE = 'sedziowanie-mecze.json';
const TOKEN_KEY = 'sm.gistToken';
const GIST_KEY = 'sm.gistId';
const META_KEY = 'sm.syncMeta';
const TOMB_TTL_DAYS = 365;

export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=S%C4%99dziowanie%20%E2%80%93%20synchronizacja';

const listeners = new Set();
export const sync = {
  status: 'off',        // off | idle | syncing | error | offline
  error: '',
  lastSync: null,
  login: '',
  gistId: '',
};

function meta() { try { return JSON.parse(localStorage.getItem(META_KEY) || '{}'); } catch { return {}; } }
function saveMeta(m) { localStorage.setItem(META_KEY, JSON.stringify({ ...meta(), ...m })); }
function set(fields) { Object.assign(sync, fields); listeners.forEach(fn => fn(sync)); }
export function onSyncChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function isConnected() { return !!localStorage.getItem(TOKEN_KEY) && !!localStorage.getItem(GIST_KEY); }
export function gistUrl() { return sync.gistId ? `https://gist.github.com/${sync.login ? sync.login + '/' : ''}${sync.gistId}` : ''; }

// ---------- Scalanie (czysta funkcja – testowana w tests/import.test.mjs) ----------
const newer = (a, b) => String(a || '') > String(b || '');
export function mergeData(local, remote, nowIso = new Date().toISOString()) {
  const tomb = { ...(remote.tombstones || {}) };
  for (const [id, t] of Object.entries(local.tombstones || {})) if (newer(t, tomb[id])) tomb[id] = t;

  const byId = new Map();
  for (const m of [...(remote.matches || []), ...(local.matches || [])]) {
    const cur = byId.get(m.id);
    if (!cur || newer(m.updatedAt, cur.updatedAt)) byId.set(m.id, m);
  }
  const matches = [];
  for (const m of byId.values()) {
    const t = tomb[m.id];
    if (t && !newer(m.updatedAt, t)) continue; // usunięty po ostatniej zmianie
    if (t) delete tomb[m.id];                    // przywrócony / zmieniony po usunięciu
    matches.push(m);
  }

  const byMonth = new Map();
  for (const s of [...(remote.settlements || []), ...(local.settlements || [])]) {
    const cur = byMonth.get(s.month);
    if (!cur || !newer(cur.updatedAt, s.updatedAt)) byMonth.set(s.month, s);
  }

  // Stare znaczniki usunięć nie są już potrzebne.
  const cutoff = new Date(Date.parse(nowIso) - TOMB_TTL_DAYS * 864e5).toISOString();
  for (const [id, t] of Object.entries(tomb)) if (t < cutoff) delete tomb[id];

  // Drużyny i aliasy: każdy wpis osobno, wygrywa nowszy.
  const teamsOverlay = { teams: {}, aliases: {} };
  for (const part of ['teams', 'aliases']) {
    for (const src of [remote.teamsOverlay?.[part] || {}, local.teamsOverlay?.[part] || {}]) {
      for (const [k, e] of Object.entries(src)) {
        const cur = teamsOverlay[part][k];
        if (!cur || newer(e.updatedAt, cur.updatedAt)) teamsOverlay[part][k] = e;
      }
    }
  }

  matches.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || a.id.localeCompare(b.id));
  const settlements = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  return { matches, settlements, tombstones: tomb, teamsOverlay };
}

function fingerprint(d) {
  const m = [...d.matches].sort((a, b) => a.id.localeCompare(b.id)).map(x => `${x.id}@${x.updatedAt}`).join(',');
  const s = [...d.settlements].sort((a, b) => a.month.localeCompare(b.month)).map(x => `${x.month}@${x.updatedAt}`).join(',');
  const t = Object.keys(d.tombstones || {}).sort().join(',');
  const o = d.teamsOverlay || {};
  const ov = ['teams', 'aliases'].map(p => Object.entries(o[p] || {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, e]) => `${k}@${e.updatedAt}`).join(',')).join('/');
  return `${m}|${s}|${t}|${ov}`;
}

// ---------- GitHub API ----------
async function gh(path, { method = 'GET', body, token = localStorage.getItem(TOKEN_KEY) } = {}) {
  let res;
  try {
    res = await fetch(path.startsWith('http') ? path : API + path, {
      method,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Brak połączenia z GitHubem'), { offline: true });
  }
  if (res.status === 401) throw Object.assign(new Error('Token jest nieprawidłowy lub wygasł – wklej nowy w Ustawieniach'), { auth: true });
  if (res.status === 403 || res.status === 404) {
    const txt = await res.text().catch(() => '');
    if (/rate limit/i.test(txt)) throw new Error('Przekroczono limit zapytań GitHuba – spróbuj za kilka minut');
    throw Object.assign(new Error(res.status === 404 ? 'Nie znaleziono gista (usunięty?) albo token nie ma uprawnienia „gist”' : 'Token nie ma uprawnienia „gist”'), { notFound: res.status === 404, auth: res.status === 403 });
  }
  if (!res.ok) throw new Error(`GitHub: błąd ${res.status}`);
  return res;
}

function payload(data) {
  return JSON.stringify({ app: 'sedziowanie-mecze', format: 1, updatedAt: new Date().toISOString(), ...data });
}

async function readGist(id) {
  const g = await (await gh(`/gists/${id}`)).json();
  const f = g.files?.[FILE];
  if (!f) return { matches: [], settlements: [], tombstones: {}, teamsOverlay: { teams: {}, aliases: {} } };
  const text = f.truncated ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content;
  try {
    const d = JSON.parse(text || '{}');
    return { matches: d.matches || [], settlements: d.settlements || [], tombstones: d.tombstones || {}, teamsOverlay: { teams: d.teamsOverlay?.teams || {}, aliases: d.teamsOverlay?.aliases || {} } };
  } catch {
    throw new Error(`Plik ${FILE} w giście jest uszkodzony`);
  }
}

async function findOrCreateGist() {
  for (let page = 1; page <= 5; page++) {
    const list = await (await gh(`/gists?per_page=100&page=${page}`)).json();
    const hit = list.find(g => g.files && g.files[FILE]);
    if (hit) return { id: hit.id, created: false };
    if (list.length < 100) break;
  }
  const g = await (await gh('/gists', {
    method: 'POST',
    body: {
      description: 'Sędziowanie – dane aplikacji (synchronizacja, nie edytuj ręcznie)',
      public: false,
      files: { [FILE]: { content: payload(syncSnapshot()) } },
    },
  })).json();
  return { id: g.id, created: true };
}

// ---------- Publiczne API ----------
/** Łączy z GitHubem: sprawdza token, znajduje (lub tworzy) gist i od razu synchronizuje. */
export async function connect(token, gistId = '') {
  token = String(token || '').trim();
  if (!/^(ghp_|github_pat_|gho_)[A-Za-z0-9_]{20,}$/.test(token)) throw new Error('To nie wygląda na token GitHuba (zaczyna się od ghp_ lub github_pat_)');
  set({ status: 'syncing', error: '' });
  try {
    const res = await gh('/user', { token });
    const user = await res.json();
    const scopes = res.headers.get('x-oauth-scopes');
    if (scopes !== null && scopes !== '' && !scopes.split(/,\s*/).includes('gist')) {
      throw new Error('Token nie ma uprawnienia „gist” – utwórz nowy z zaznaczonym „gist”');
    }
    localStorage.setItem(TOKEN_KEY, token);
    let created = false;
    if (gistId) {
      gistId = gistId.trim().replace(/^.*\//, '');
      await gh(`/gists/${gistId}`);
    } else {
      ({ id: gistId, created } = await findOrCreateGist());
    }
    localStorage.setItem(GIST_KEY, gistId);
    saveMeta({ login: user.login });
    set({ login: user.login, gistId });
    await syncNow();
    return { login: user.login, gistId, created };
  } catch (e) {
    if (!isConnected()) localStorage.removeItem(TOKEN_KEY);
    set({ status: isConnected() ? 'error' : 'off', error: e.message });
    throw e;
  }
}

export function disconnect() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(GIST_KEY);
  set({ status: 'off', error: '', gistId: '', login: '', lastSync: null });
  saveMeta({ lastSync: null, login: '' });
}

let running = null;
let again = false;
/** Pobiera gist, scala z danymi lokalnymi, zapisuje wynik w obu miejscach. */
export async function syncNow() {
  if (!isConnected() || state.demo) return null;
  if (running) { again = true; return running; }
  if (!navigator.onLine) { set({ status: 'offline' }); return null; }
  running = (async () => {
    set({ status: 'syncing', error: '' });
    try {
      const id = localStorage.getItem(GIST_KEY);
      const remote = await readGist(id);
      const local = syncSnapshot();
      const merged = mergeData(local, remote);
      const fm = fingerprint(merged);
      const localChanged = fm !== fingerprint(local);
      const remoteChanged = fm !== fingerprint(remote);
      if (localChanged) await applySynced(merged);
      if (remoteChanged) await gh(`/gists/${id}`, { method: 'PATCH', body: { files: { [FILE]: { content: payload(merged) } } } });
      const lastSync = new Date().toISOString();
      saveMeta({ lastSync });
      set({ status: 'idle', lastSync, error: '' });
      return { pulled: localChanged, pushed: remoteChanged };
    } catch (e) {
      set({ status: e.offline ? 'offline' : 'error', error: e.message });
      return null;
    } finally {
      running = null;
      if (again) { again = false; setTimeout(syncNow, 500); }
    }
  })();
  return running;
}

let timer = null;
function schedule(ms = 3000) {
  if (!isConnected()) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

/** Uruchamia automatyczną synchronizację: przy starcie, po zmianach, po powrocie online i do aplikacji. */
export function initSync() {
  const m = meta();
  set({
    status: isConnected() ? 'idle' : 'off',
    lastSync: m.lastSync || null,
    login: m.login || '',
    gistId: localStorage.getItem(GIST_KEY) || '',
  });
  onLocalChange(() => schedule(3000));
  window.addEventListener('online', () => schedule(500));
  window.addEventListener('offline', () => { if (isConnected()) set({ status: 'offline' }); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const last = Date.parse(sync.lastSync || 0);
    if (Date.now() - last > 60_000) schedule(300);
  });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 5 * 60_000);
  if (isConnected()) syncNow();
}
