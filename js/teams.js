// Drużyny i boiska: lista z data/senior_teams.json (90minut.pl) + nakładka użytkownika (store.teamsOverlay),
// dopasowanie nazw z meczów i statystyki „sędziowane / odwiedzone jako gospodarz”.
import { state } from './store.js';
import { splitTeams, SENIOR_COMPETITIONS, round2 } from './model.js';
import { createMatcher } from './teamMatch.js';

let base = { teams: [], sources: [], version: '' };
let loaded = null;

/** Wczytuje listę drużyn dołączoną do aplikacji (z cache service workera offline). */
export function loadBaseTeams() {
  loaded ??= fetch('data/senior_teams.json', { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then(d => { base = { teams: d.teams || [], sources: d.sources || [], version: d.version || '' }; return base; })
    .catch(e => { console.warn('Nie wczytano listy drużyn:', e); loaded = null; return base; });
  return loaded;
}
export const baseInfo = () => base;
/** Do testów / trybu demo. */
export function setBaseTeams(d) { base = { teams: d.teams || [], sources: d.sources || [], version: d.version || '' }; loaded = Promise.resolve(base); }

const EDITABLE = ['name', 'town', 'league', 'lat', 'lng', 'isSenior'];

/** Lista drużyn po uwzględnieniu zmian użytkownika. */
export function effectiveTeams() {
  const ov = state.teamsOverlay.teams;
  const out = [];
  for (const b of base.teams) {
    const o = ov[b.id];
    if (o?.deleted) continue;
    if (!o || o.reset) { out.push({ ...b }); continue; }
    const fields = Object.fromEntries(EDITABLE.filter(k => k in o).map(k => [k, o[k]]));
    out.push({ ...b, ...fields, edited: true });
  }
  for (const [id, o] of Object.entries(ov)) {
    if (!id.startsWith('usr-') || o.deleted || o.reset || !o.name) continue;
    out.push({ id, name: o.name, town: o.town || '', league: o.league || '', lat: o.lat ?? null, lng: o.lng ?? null, isSenior: o.isSenior !== false, custom: true });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

/** Aktywne aliasy: { aliasKey: { teamId|null, name } }. */
export function effectiveAliases() {
  return Object.fromEntries(Object.entries(state.teamsOverlay.aliases).filter(([, a]) => !a.removed));
}

/** Mecz seniorski: ranga „Seniorzy” (albo brak rangi przy rozgrywkach seniorskich). */
export function isSeniorMatch(m) {
  return m.rank === 'Seniorzy' || (!m.rank && SENIOR_COMPETITIONS.includes(m.competition));
}

export const hasCoords = t => Number.isFinite(t.lat) && Number.isFinite(t.lng);
export const teamLabel = t => (t.town && !t.name.includes(t.town) ? `${t.name} (${t.town})` : t.name);

/**
 * Statystyki drużyn.
 *  • allMatches – licz też mecze młodzieżowe (domyślnie tylko seniorskie),
 *  • allTeams – licz też rezerwy / drużyny oznaczone jako nieseniorskie.
 * „Odwiedzone” = drużyna była gospodarzem (pierwsza w kolumnie „Drużyny”) w moim meczu.
 */
let matcherCache = { key: null, teams: null, resolve: null };
/** Lista drużyn + dopasowywacz – przeliczane tylko po zmianie listy lub aliasów (dopasowania są zapamiętywane). */
function teamsAndMatcher() {
  const key = `${base.version}|${base.teams.length}|${JSON.stringify(state.teamsOverlay)}`;
  if (matcherCache.key !== key) {
    const teams = effectiveTeams();
    matcherCache = { key, teams, resolve: createMatcher(teams, effectiveAliases()) };
  }
  return matcherCache;
}

export function computeTeamStats({ allMatches = false, allTeams = false } = {}) {
  const { teams, resolve } = teamsAndMatcher();
  const per = new Map(teams.map(t => [t.id, { team: t, home: [], away: [] }]));
  const unresolved = new Map();
  const considered = state.matches.filter(m => allMatches || isSeniorMatch(m));
  for (const m of considered) {
    const { home, away } = splitTeams(m.teams);
    for (const [name, side] of [[home, 'home'], [away, 'away']]) {
      if (!name) continue;
      const r = resolve(name);
      if (r.team) { per.get(r.team.id)[side].push(m); continue; }
      if (r.via === 'ignored') continue;
      const u = unresolved.get(name) || { name, home: 0, away: 0, candidates: r.candidates };
      u[side]++;
      unresolved.set(name, u);
    }
  }
  for (const p of per.values()) {
    p.count = p.home.length + p.away.length;
    p.refereed = p.count > 0;
    p.visited = p.home.length > 0;
    p.homeKm = round2(p.home.reduce((s, m) => s + (m.km || 0), 0));
    p.homeEarn = round2(p.home.reduce((s, m) => s + (m.earnings || 0), 0));
    p.last = [...p.home, ...p.away].map(m => m.date).sort().at(-1) || '';
  }
  const universe = teams.filter(t => allTeams || t.isSenior !== false);
  const refereed = universe.filter(t => per.get(t.id).refereed).length;
  const visited = universe.filter(t => per.get(t.id).visited).length;
  return {
    teams, per, resolve, universe, refereed, visited,
    noCoords: universe.filter(t => !hasCoords(t)),
    unresolved: [...unresolved.values()].sort((a, b) => (b.home + b.away) - (a.home + a.away) || a.name.localeCompare(b.name, 'pl')),
    considered: considered.length,
  };
}

/** Nowy identyfikator drużyny dodanej ręcznie. */
export function newTeamId() {
  return `usr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
