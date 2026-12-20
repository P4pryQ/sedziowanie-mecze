// Stan aplikacji w pamięci + zapis do IndexedDB (write-through).
import * as db from './db.js';
import { DEFAULT_SETTINGS, makeMatch, compareMatches, duplicateKey, round2, monthKey, computeStats } from './model.js';

const listeners = new Set();
const changeListeners = new Set();
const TOMB_KEY = 'sm.tombstones';
const TEAMS_KEY = 'sm.teamsOverlay';
const now = () => new Date().toISOString();

export const state = {
  matches: [],
  settlements: new Map(), // 'YYYY-MM' -> { month, received, note, updatedAt }
  settings: db.loadSettings(DEFAULT_SETTINGS),
  // Znaczniki usuniętych meczów (id → czas usunięcia) – potrzebne do synchronizacji między urządzeniami.
  tombstones: loadTombstones(),
  // Zmiany użytkownika na liście drużyn z 90minut (dodane / edytowane / usunięte) i aliasy nazw z arkusza.
  // Każdy wpis ma updatedAt – przy synchronizacji wygrywa nowszy wpis.
  teamsOverlay: loadTeamsOverlay(),
  backend: 'IndexedDB',
  demo: false,
};

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
/** Powiadomienie o zmianie danych wprowadzonej na tym urządzeniu (nie przez synchronizację). */
export function onLocalChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
function emit() { listeners.forEach(fn => fn(state)); }
function changed() { emit(); if (!state.demo) changeListeners.forEach(fn => fn()); }

function loadTombstones() {
  try { return new Map(Object.entries(JSON.parse(localStorage.getItem(TOMB_KEY) || '{}'))); } catch { return new Map(); }
}
function saveTombstones() {
  if (state.demo) return;
  localStorage.setItem(TOMB_KEY, JSON.stringify(Object.fromEntries(state.tombstones)));
}
function loadTeamsOverlay() {
  try {
    const o = JSON.parse(localStorage.getItem(TEAMS_KEY) || '{}');
    return { teams: o.teams || {}, aliases: o.aliases || {} };
  } catch { return { teams: {}, aliases: {} }; }
}
function saveTeamsOverlay() {
  if (state.demo) return;
  localStorage.setItem(TEAMS_KEY, JSON.stringify(state.teamsOverlay));
}
function bury(ids) {
  const t = now();
  ids.forEach(id => state.tombstones.set(id, t));
  saveTombstones();
}
function unbury(ids) {
  let any = false;
  ids.forEach(id => { any = state.tombstones.delete(id) || any; });
  if (any) saveTombstones();
}

export async function load({ demoData } = {}) {
  const info = await db.init();
  state.backend = info.backend;
  if (demoData) {
    // Tryb demonstracyjny (np. do zrzutów ekranu) – nic nie zapisujemy.
    state.demo = true;
    state.matches = demoData.matches.map(makeMatch).sort(compareMatches);
    state.settlements = new Map((demoData.settlements || []).map(s => [s.month, s]));
    return;
  }
  const [matches, settlements] = await Promise.all([db.getAll('matches'), db.getAll('settlements')]);
  state.matches = matches.sort(compareMatches);
  state.settlements = new Map(settlements.map(s => [s.month, s]));
}

async function persist(fn) {
  if (state.demo) return;
  try { await fn(); }
  catch (e) { console.error(e); alert('Nie udało się zapisać danych: ' + e.message); }
}

// ---------- Mecze ----------
export async function saveMatch(data) {
  const existing = data.id ? state.matches.find(m => m.id === data.id) : null;
  const m = makeMatch({ ...existing, ...data, createdAt: existing?.createdAt });
  if (existing) Object.assign(existing, m); else state.matches.push(m);
  state.matches.sort(compareMatches);
  await persist(() => db.put('matches', m));
  changed();
  return m;
}

export async function updateMatchFields(id, fields) {
  const m = state.matches.find(x => x.id === id);
  if (!m) return;
  Object.assign(m, fields, { updatedAt: new Date().toISOString() });
  await persist(() => db.put('matches', { ...m }));
  changed();
}

export async function updateManyFields(ids, fields) {
  const set = new Set(ids);
  const changed = [];
  for (const m of state.matches) {
    if (set.has(m.id)) { Object.assign(m, fields, { updatedAt: new Date().toISOString() }); changed.push({ ...m }); }
  }
  await persist(() => db.putMany('matches', changed));
  changed();
}

export async function deleteMatches(ids) {
  const set = new Set(ids);
  const removed = state.matches.filter(m => set.has(m.id));
  state.matches = state.matches.filter(m => !set.has(m.id));
  bury(removed.map(m => m.id));
  await persist(() => db.removeMany('matches', ids));
  changed();
  return removed;
}

export async function restoreMatches(list) {
  const ids = new Set(state.matches.map(m => m.id));
  // Cofnięcie usunięcia: nowszy czas zmiany wygrywa ze znacznikiem usunięcia na innych urządzeniach.
  const toAdd = list.filter(m => !ids.has(m.id)).map(m => ({ ...m, updatedAt: now() }));
  unbury(toAdd.map(m => m.id));
  state.matches.push(...toAdd);
  state.matches.sort(compareMatches);
  await persist(() => db.putMany('matches', toAdd));
  changed();
}

/**
 * Import wielu meczów. mode: 'append' (pomija duplikaty) | 'replace' (czyści wszystko).
 * Zwraca { added, skipped }.
 */
export async function importMatches(list, mode = 'append', { keepTimestamps = false } = {}) {
  const incoming = list.map(d => {
    const m = makeMatch(d);
    if (keepTimestamps && d.updatedAt) { m.updatedAt = d.updatedAt; m.createdAt = d.createdAt || d.updatedAt; }
    return m;
  });
  if (mode === 'replace') {
    const keep = new Set(incoming.map(m => m.id));
    bury(state.matches.filter(m => !keep.has(m.id)).map(m => m.id));
    unbury([...keep]);
    state.matches = incoming.sort(compareMatches);
    await persist(async () => { await db.clear('matches'); await db.putMany('matches', incoming); });
    changed();
    return { added: incoming.length, skipped: 0 };
  }
  const keys = new Set(state.matches.map(duplicateKey));
  const ids = new Set(state.matches.map(m => m.id));
  const toAdd = [];
  let skipped = 0;
  for (const m of incoming) {
    const k = duplicateKey(m);
    if (keys.has(k) || ids.has(m.id)) { skipped++; continue; }
    keys.add(k);
    ids.add(m.id);
    toAdd.push(m);
  }
  if (!keepTimestamps) unbury(toAdd.map(m => m.id));
  state.matches.push(...toAdd);
  state.matches.sort(compareMatches);
  await persist(() => db.putMany('matches', toAdd));
  if (toAdd.length) changed();
  return { added: toAdd.length, skipped };
}

// ---------- Dane startowe z arkusza (data/mecze.json) ----------
const SEEN_KEY = 'sm.seedSeen';
/**
 * Wczytuje mecze dołączone do aplikacji. Każdy mecz z pliku jest dodawany tylko raz na urządzeniu:
 * zapamiętujemy jego id, więc mecz usunięty lub zmieniony przez użytkownika nie wraca.
 * force = true → dodaj wszystkie brakujące (z pominięciem duplikatów), także wcześniej widziane.
 */
export async function loadSeed({ force = false } = {}) {
  if (state.demo) return null;
  let seed;
  try {
    const res = await fetch('data/mecze.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    seed = await res.json();
  } catch { return null; }
  if (!Array.isArray(seed?.matches)) return null;
  let seen;
  try { seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { seen = new Set(); }
  // Mecz usunięty na innym urządzeniu (znacznik usunięcia) nie wraca z arkusza, chyba że force.
  const fresh = (force ? seed.matches : seed.matches.filter(m => !seen.has(m.id) && !state.tombstones.has(m.id)))
    // Stały czas zmiany = wersja pliku: zmiany z innych urządzeń są nowsze i wygrywają przy synchronizacji.
    .map(m => ({ ...m, updatedAt: seed.version, createdAt: seed.version }));
  if (force) unbury(fresh.map(m => m.id));
  const result = fresh.length ? await importMatches(fresh, 'append', { keepTimestamps: true }) : { added: 0, skipped: 0 };
  seed.matches.forEach(m => seen.add(m.id));
  localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  return { ...result, total: seed.matches.length, source: seed.source, version: seed.version };
}

// ---------- Rozliczenia miesięczne ----------
export function getSettlement(month) {
  return state.settlements.get(month) || { month, received: null, note: '' };
}
export async function saveSettlement(month, fields) {
  const s = { ...getSettlement(month), ...fields, month, updatedAt: new Date().toISOString() };
  if (s.received != null) s.received = round2(s.received);
  state.settlements.set(month, s);
  await persist(() => db.put('settlements', s));
  changed();
}

/** Zestawienie miesiąca: mecze, przelewowe, statystyki, wpis rozliczenia i różnica. */
export function monthSummary(key) {
  const ms = state.matches.filter(m => monthKey(m.date) === key);
  const stats = computeStats(ms);
  const settlement = getSettlement(key);
  const diff = settlement.received != null ? round2(settlement.received - stats.transferSum) : null;
  const transfers = ms.filter(m => m.payment === 'Przelew');
  return { key, matches: ms, transfers, stats, settlement, diff };
}

// ---------- Ustawienia ----------
export function updateSettings(fields) {
  Object.assign(state.settings, fields);
  db.saveSettings(state.settings);
  emit();
}

// ---------- Drużyny i aliasy (nakładka na data/senior_teams.json) ----------
/** Zapisuje zmiany drużyny (z listy albo własnej). fields: name, town, league, lat, lng, isSenior… */
export function saveTeamOverlay(id, fields) {
  const cur = state.teamsOverlay.teams[id] || {};
  const { deleted, ...rest } = cur;
  state.teamsOverlay.teams[id] = { ...rest, ...fields, updatedAt: now() };
  saveTeamsOverlay();
  changed();
}
export function deleteTeamOverlay(id) {
  state.teamsOverlay.teams[id] = { deleted: true, updatedAt: now() };
  // Aliasy wskazujące na usuniętą drużynę przestają działać (wrócą do dopasowania automatycznego).
  for (const [k, a] of Object.entries(state.teamsOverlay.aliases)) if (a.teamId === id) state.teamsOverlay.aliases[k] = { removed: true, updatedAt: now() };
  saveTeamsOverlay();
  changed();
}
/** Przywraca drużynę z listy do stanu z pliku (usuwa edycję / usunięcie). */
export function resetTeamOverlay(id) {
  state.teamsOverlay.teams[id] = { reset: true, updatedAt: now() };
  saveTeamsOverlay();
  changed();
}
/** Alias: nazwa z arkusza → drużyna (teamId) albo null = „nie przypisuj do żadnej”. */
export function setAlias(key, name, teamId) {
  state.teamsOverlay.aliases[key] = { name, teamId, updatedAt: now() };
  saveTeamsOverlay();
  changed();
}
export function removeAlias(key) {
  state.teamsOverlay.aliases[key] = { removed: true, updatedAt: now() };
  saveTeamsOverlay();
  changed();
}
/** Import pliku z drużynami/aliasami (eksport z widoku Drużyny albo pełna kopia). */
export function importTeamsOverlay(obj, mode = 'merge') {
  const o = obj?.teamsOverlay || obj;
  if (!o || typeof o !== 'object' || (!o.teams && !o.aliases)) throw new Error('To nie jest plik z drużynami tej aplikacji.');
  const t = now();
  const stamp = e => ({ ...e, updatedAt: e.updatedAt && e.updatedAt > t ? t : (e.updatedAt || t) });
  if (mode === 'replace') {
    for (const k of Object.keys(state.teamsOverlay.teams)) if (!o.teams?.[k]) state.teamsOverlay.teams[k] = { reset: true, updatedAt: t };
    for (const k of Object.keys(state.teamsOverlay.aliases)) if (!o.aliases?.[k]) state.teamsOverlay.aliases[k] = { removed: true, updatedAt: t };
  }
  let n = 0;
  for (const [k, e] of Object.entries(o.teams || {})) { state.teamsOverlay.teams[k] = stamp(e); n++; }
  for (const [k, e] of Object.entries(o.aliases || {})) { state.teamsOverlay.aliases[k] = stamp(e); n++; }
  saveTeamsOverlay();
  changed();
  return n;
}

// ---------- Kopia zapasowa ----------
export function backupObject() {
  return {
    app: 'sedziowanie-mecze',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    matches: state.matches,
    settlements: [...state.settlements.values()],
    teamsOverlay: state.teamsOverlay,
  };
}

export async function restoreBackup(obj, mode = 'replace') {
  if (!obj || !Array.isArray(obj.matches)) throw new Error('To nie jest plik kopii zapasowej tej aplikacji.');
  const matches = obj.matches.map(m => ({ ...makeMatch(m), updatedAt: m.updatedAt || new Date().toISOString() }));
  const settlements = Array.isArray(obj.settlements) ? obj.settlements.filter(s => /^\d{4}-\d{2}$/.test(s.month)) : [];
  if (mode === 'replace') {
    const keep = new Set(matches.map(m => m.id));
    bury(state.matches.filter(m => !keep.has(m.id)).map(m => m.id));
    unbury([...keep]);
    state.matches = matches.sort(compareMatches);
    state.settlements = new Map(settlements.map(s => [s.month, s]));
    await persist(async () => {
      await db.clearAll();
      await db.putMany('matches', matches);
      await db.putMany('settlements', settlements);
    });
  } else {
    const byId = new Map(state.matches.map(m => [m.id, m]));
    matches.forEach(m => byId.set(m.id, m));
    state.matches = [...byId.values()].sort(compareMatches);
    settlements.forEach(s => state.settlements.set(s.month, s));
    await persist(async () => {
      await db.putMany('matches', matches);
      await db.putMany('settlements', settlements);
    });
  }
  if (obj.teamsOverlay) importTeamsOverlay(obj.teamsOverlay, mode === 'replace' ? 'replace' : 'merge');
  if (obj.settings && typeof obj.settings === 'object') {
    const { seasonStart, springStart, defaultRole, defaultPayment } = obj.settings;
    updateSettings(Object.fromEntries(Object.entries({ seasonStart, springStart, defaultRole, defaultPayment }).filter(([, v]) => v)));
  }
  changed();
  return { matches: matches.length, settlements: settlements.length };
}

export async function wipeAll() {
  bury(state.matches.map(m => m.id));
  state.matches = [];
  state.settlements = new Map();
  await persist(() => db.clearAll());
  changed();
}

// ---------- Synchronizacja ----------
/** Migawka danych do synchronizacji. */
export function syncSnapshot() {
  return {
    matches: state.matches.map(m => ({ ...m })),
    settlements: [...state.settlements.values()].map(s => ({ ...s })),
    tombstones: Object.fromEntries(state.tombstones),
    teamsOverlay: JSON.parse(JSON.stringify(state.teamsOverlay)),
  };
}

/** Podmienia dane lokalne na wynik scalenia z chmurą (bez wywoływania kolejnej synchronizacji). */
export async function applySynced(data) {
  state.matches = data.matches.map(m => ({ ...m })).sort(compareMatches);
  state.settlements = new Map(data.settlements.map(s => [s.month, { ...s }]));
  state.tombstones = new Map(Object.entries(data.tombstones || {}));
  saveTombstones();
  if (data.teamsOverlay) { state.teamsOverlay = { teams: { ...data.teamsOverlay.teams }, aliases: { ...data.teamsOverlay.aliases } }; saveTeamsOverlay(); }
  await persist(async () => {
    await db.clearAll();
    await db.putMany('matches', state.matches);
    await db.putMany('settlements', [...state.settlements.values()]);
  });
  emit();
}
