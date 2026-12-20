// Pobiera listy drużyn seniorskich z tabel 90minut.pl i zapisuje je do data/senior_teams.json.
// Uruchamiane lokalnie (Windows / Node 22), nie w przeglądarce:
//   node tools/fetch-90minut.mjs                 – pobierz wszystko, geokoduj brakujące miejscowości
//   node tools/fetch-90minut.mjs --no-geocode    – bez geokodowania
//   node tools/fetch-90minut.mjs --retry-missing – ponów geokodowanie zapytań, które wcześniej nic nie zwróciły
//
// • Strony 90minut.pl są w ISO-8859-2 – dekodowanie wg nagłówka Content-Type (domyślnie ISO-8859-2).
// • Pauza między żądaniami (90minut: 2 s, Nominatim: 1,1 s – zgodnie z zasadami OSM).
// • Wyniki geokodowania są zapamiętywane w tools/cache/geocode.json – kolejne uruchomienia nie odpytują API ponownie.
// • Błąd lub blokada jednej strony nie przerywa pracy: trafia do raportu, a drużyny z tej ligi zostają
//   z poprzedniego pliku (oznaczone „stale”). Ręczne uzupełnienia: tools/90minut-manual.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'senior_teams.json');
const CACHE = path.join(ROOT, 'tools', 'cache', 'geocode.json');
const MANUAL = path.join(ROOT, 'tools', '90minut-manual.json');

export const SOURCES = [
  'http://www.90minut.pl/liga/1/liga15175.html',
  'http://www.90minut.pl/liga/1/liga15170.html',
  'http://www.90minut.pl/liga/1/liga14856.html',
  'http://www.90minut.pl/liga/1/liga14817.html',
  'http://www.90minut.pl/liga/1/liga14959.html',
  'http://www.90minut.pl/liga/1/liga14767.html',
  'http://www.90minut.pl/liga/1/liga15119.html',
  'http://www.90minut.pl/liga/1/liga15098.html',
  'http://www.90minut.pl/liga/1/liga14928.html',
  'http://www.90minut.pl/liga/1/liga14927.html',
  'http://www.90minut.pl/liga/1/liga14747.html',
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const GEO_UA = 'sedziowanie-mecze-geocoder/1.0';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const args = new Set(process.argv.slice(2));

// ---------- Parsowanie ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodeEntities = s => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(\w+);/g, (m, n) => ENTITIES[n] ?? m);

const PREFIX = /^(KS|LKS|UKS|MKS|RKS|GKS|KKS|SKS|LTS|MUKS|UMKS|TS|GLKS|MLKS|ULKS|CKS|AKS|KP|FC|AP)$/i;
const MARKER = /^(I{1,3}|IV|V|VI{0,3}|\d+)$/;
const YOUTH = /\b(U-?\d{1,2}|junior\w*|trampkarz\w*|młodzik\w*|orlik\w*|żak\w*|rocznik)\b/i;

/** „Klasa B 2026/2027, grupa: Sosnowiec” → { league: 'B Klasa', season, group, label } */
export function parseTitle(title) {
  const t = decodeEntities(title).replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.*?)\s+(\d{4}\/\d{4})(?:,\s*grupa:?\s*(.+))?$/);
  const raw = (m ? m[1] : t).trim();
  const league = raw
    .replace(/^Klasa\s+([ABC])$/i, (_, x) => `${x.toUpperCase()} Klasa`)
    .replace(/^Klasa okręgowa$/i, 'Klasa Okręgowa')
    .replace(/^([IVX]+)\s+liga$/i, (_, x) => `${x.toUpperCase()} liga`);
  return { league, season: m?.[2] || '', group: m?.[3]?.trim() || '', label: m?.[3] ? `${league}, gr. ${m[3].trim()}` : league };
}

/** „Pionier Ujejsce (Dąbrowa Górnicza)” → nazwa, miejscowość i zapytania do geokodera (od najdokładniejszego). */
export function parseTeamName(full) {
  full = decodeEntities(full).replace(/\s+/g, ' ').trim();
  const pm = full.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  const name = (pm ? pm[1] : full).trim();
  // ↑ nawias z numerem odróżnia dwie drużyny o tej samej nazwie w jednej tabeli
  const paren = /^\d+$/.test(pm?.[2]?.trim() || '') ? '' : (pm?.[2]?.trim() || ''); // „CKS Czeladź (2)” – numer, nie miejscowość
  const near = /^k\.\s*/i.test(paren);
  const tokens = name.split(' ');
  let rest = tokens.slice();
  const isPrefix = t => PREFIX.test(t) || /^[A-Z][A-Za-z]{1,4}$/.test(t) && /[A-Z].*[A-Z]/.test(t); // KS, BKS, MOSiR
  while (rest.length > 1 && isPrefix(rest[0])) rest.shift();
  // Pierwsze słowo to zwykle nazwa klubu („Pionier”), dalej miejscowość / dzielnica.
  let place = rest.length > 1 ? rest.slice(1).filter(t => !MARKER.test(t)).join(' ') : (isPrefix(tokens[0]) ? rest[0] : '');
  if (/^[a-ząćęłńóśźż]/.test(place)) place = ''; // „Płomień w Lgociej Małej” → brak pewnej miejscowości
  const town = paren && !near ? paren : place;
  const queries = [];
  if (place && paren && !near && place !== paren) queries.push(`${place}, ${paren}`);
  if (town) queries.push(town);
  if (near && place) queries.push(place);
  // Zapasowe zapytania: „Wisła Wielka”, „Radziechowy”, ostatnie słowo („Bieruń”, „Chorzów”).
  if (!paren || near) {
    const words = rest.filter(t => !MARKER.test(t));
    if (words.length > 1) queries.push(words.join(' '));
    const last = words.at(-1);
    if (last && last.length > 3 && /^\p{Lu}/u.test(last)) { queries.push(last); if (last.includes('-')) queries.push(last.split('-')[0]); }
  }
  if (!queries.length) queries.push(name);
  const isReserve = tokens.some(t => /^(II|III|IV)$/.test(t));
  const isYouth = YOUTH.test(full);
  return { fullName: full, name, town, district: paren && !near && place !== paren ? place : '', geoQueries: [...new Set(queries)], isReserve, isYouth };
}

/** Drużyny z tabeli ligowej: linki „skarb.php?id_klub=…” z klasą „main”. */
export function parseLeaguePage(htmlText) {
  const title = htmlText.match(/<title>([^<]*)/i)?.[1] || '';
  const teams = new Map();
  for (const m of htmlText.matchAll(/<a\s+href="\/skarb\.php\?id_klub=(\d+)[^"]*"\s+class="main"\s*>([^<]+)<\/a>/gi)) {
    if (!teams.has(m[1])) teams.set(m[1], parseTeamName(m[2]));
  }
  return { ...parseTitle(title), teams: [...teams.entries()].map(([clubId, t]) => ({ clubId, ...t })) };
}

// ---------- Sieć ----------

async function fetchText(url, { retries = 2 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'pl,en;q=0.5' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const buf = await res.arrayBuffer();
      const cs = (res.headers.get('content-type') || '').match(/charset=([\w-]+)/i)?.[1] || 'iso-8859-2';
      return new TextDecoder(cs.toLowerCase() === 'windows-1250' ? 'windows-1250' : cs).decode(buf);
    } catch (e) {
      lastErr = e;
      if (i < retries) await sleep(3000 * (i + 1));
    }
  }
  throw lastErr;
}

const geoCache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
let lastGeo = 0;
/** Wszyscy kandydaci (miejscowości / dzielnice) dla zapytania – z cache albo z Nominatim. */
async function geocodeCandidates(q, box = null) {
  const key = `v2|${q}${box ? '|' + box : ''}`;
  const hit = geoCache[key];
  if (hit && (hit.list.length || !args.has('--retry-missing'))) return hit.list;
  const wait = 1100 - (Date.now() - lastGeo);
  if (wait > 0) await sleep(wait);
  lastGeo = Date.now();
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=pl&limit=10&accept-language=pl&q=${encodeURIComponent(q)}${box ? `&viewbox=${box}&bounded=1` : ''}`;
  const res = await fetch(url, { headers: { 'User-Agent': GEO_UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const list = (await res.json())
    .filter(x => ['place', 'boundary'].includes(x.category))
    .map(x => ({ lat: +(+x.lat).toFixed(5), lng: +(+x.lon).toFixed(5), name: x.name, label: x.display_name }));
  geoCache[key] = { list, at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, JSON.stringify(geoCache, null, 1));
  return list;
}

const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[-\s]+/g, ' ').trim();
/** Kandydat o dokładnie tej nazwie, której szukamy („Psary”, a nie „Jastrzębie-Zdrój” dla „Zdrój”). */
const exact = (q, c) => fold(c.name) === fold(q.split(',')[0]);
export function distKm(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

/**
 * Geokodowanie drużyn. Nazwy wsi się powtarzają (Psary, Sarnów, Rogoźnik…), więc:
 * 1) dla każdej drużyny bierzemy kandydatów o dokładnej nazwie,
 * 2) wyznaczamy środek ligi (mediana pierwszych trafień),
 * 3) wybieramy kandydata najbliższego środkowi ligi (maks. 60 km); dalej – brak współrzędnych do ręcznego uzupełnienia.
 */
async function geocodeTeams(teams) {
  const cand = new Map();
  for (const t of teams) {
    const perQuery = [];
    for (const q of t.geoQueries || []) {
      try { perQuery.push({ q, list: (await geocodeCandidates(q)).filter(c => exact(q, c)) }); }
      catch (e) { console.warn(`  geokodowanie „${q}”: ${e.message}`); }
    }
    cand.set(t.id, perQuery);
  }
  const centers = new Map();
  for (const lg of new Set(teams.map(t => t.league))) {
    // Tylko jednoznaczne trafienia (jeden kandydat o tej nazwie) – reszta mogłaby przesunąć środek ligi.
    const first = teams.filter(t => t.league === lg).map(t => cand.get(t.id).find(p => p.list.length)?.list).filter(l => l?.length === 1).map(l => l[0]);
    const center = { lat: median(first.map(c => c.lat)), lng: median(first.map(c => c.lng)) };
    // Promień ligi: IV liga obejmuje całe województwo, klasa B – kilka gmin.
    const ds = center.lat != null ? first.map(c => distKm(center, c)).sort((a, b) => a - b) : [];
    center.radius = Math.max(45, (ds[Math.floor(ds.length * 0.75)] || 0) + 20);
    centers.set(lg, center);
  }
  for (const t of teams) {
    if (t.geo === 'manual') continue;
    const center = centers.get(t.league);
    // Wszystkie ligi ze źródeł to rozgrywki Śląskiego ZPN: kandydat z województwa śląskiego ma pierwszeństwo
    // (najbliższy środkowi ligi), inne województwa tylko blisko środka ligi.
    const pick = (list, max) => {
      const scored = list.map(c => ({ c, d: center.lat != null ? distKm(center, c) : 0, sl: /województwo śląskie/.test(c.label) }));
      return (scored.filter(x => x.sl && x.d <= 150).sort((a, b) => a.d - b.d)[0] || scored.filter(x => x.d <= max).sort((a, b) => a.d - b.d)[0])?.c;
    };
    let found = null, qi = 0;
    for (const [i, p] of cand.get(t.id).entries()) { found = pick(p.list, center.radius); if (found) { qi = i; break; } }
    // Nie ma w pierwszych 10 wynikach z całej Polski → szukamy jeszcze raz tylko w okolicy ligi.
    if (!found && center.lat != null) {
      const box = [center.lng - 0.7, center.lat + 0.45, center.lng + 0.7, center.lat - 0.45].map(x => x.toFixed(2)).join(',');
      for (const [i, q] of (t.geoQueries || []).entries()) {
        try { found = pick((await geocodeCandidates(q, box)).filter(c => exact(q, c)), 40); } catch { break; }
        if (found) { qi = i; break; }
      }
    }
    if (found) Object.assign(t, { lat: found.lat, lng: found.lng, geo: qi === 0 && t.district ? 'district' : 'town', geoLabel: found.label });
  }
}

// ---------- Główny przebieg ----------

async function main() {
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { teams: [] };
  const manual = fs.existsSync(MANUAL) ? JSON.parse(fs.readFileSync(MANUAL, 'utf8')) : { teams: [], coords: {} };
  const byId = new Map();
  const sources = [];

  for (const [i, url] of SOURCES.entries()) {
    if (i) await sleep(2000);
    try {
      const page = parseLeaguePage(await fetchText(url));
      if (!page.teams.length) throw new Error('brak tabeli drużyn (zmiana układu strony albo blokada)');
      sources.push({ url, status: 'ok', league: page.label, season: page.season, teams: page.teams.length });
      console.log(`✓ ${page.label} ${page.season}: ${page.teams.length} drużyn  (${url})`);
      for (const t of page.teams) {
        const id = `90m-${t.clubId}`;
        const ex = byId.get(id);
        if (ex) { if (!ex.leagues.includes(page.label)) ex.leagues.push(page.label); continue; }
        byId.set(id, { id, ...t, league: page.label, leagues: [page.label], level: page.league, source: url });
      }
    } catch (e) {
      const kept = prev.teams.filter(t => t.source === url);
      sources.push({ url, status: 'error', error: e.message, keptFromPrevious: kept.length });
      console.warn(`✗ ${url}: ${e.message} – zostawiam ${kept.length} drużyn z poprzedniego pliku; uzupełnij ręcznie w ${path.relative(ROOT, MANUAL)}`);
      for (const t of kept) if (!byId.has(t.id)) byId.set(t.id, { ...t, stale: true });
    }
  }

  for (const t of manual.teams || []) {
    const id = t.id || `man-${t.name.toLowerCase().replace(/[^a-z0-9ąćęłńóśźż]+/g, '-')}`;
    byId.set(id, { ...parseTeamName(t.name), ...byId.get(id), ...t, id, source: 'manual' });
  }

  const teams = [...byId.values()];
  for (const t of teams) {
    t.isSenior = t.isSenior ?? (!t.isReserve && !t.isYouth);
    const man = manual.coords?.[t.id];
    if (man) { Object.assign(t, { lat: man.lat, lng: man.lng, geo: 'manual' }); continue; }
    if (args.has('--no-geocode')) {
      const old = prev.teams.find(x => x.id === t.id);
      if (old?.lat != null) Object.assign(t, { lat: old.lat, lng: old.lng, geo: old.geo });
      continue;
    }
  }
  if (!args.has('--no-geocode')) await geocodeTeams(teams);

  teams.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const out = {
    version: new Date().toISOString(),
    generator: 'tools/fetch-90minut.mjs',
    note: 'Współrzędne to środek miejscowości/dzielnicy z OpenStreetMap (Nominatim), nie dokładne położenie boiska – popraw w aplikacji.',
    sources,
    teams: teams.map(({ geoQueries, ...t }) => t),
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');

  const errs = sources.filter(s => s.status !== 'ok');
  console.log(`\nZapisano ${path.relative(ROOT, OUT)}: ${teams.length} drużyn (seniorskich: ${teams.filter(t => t.isSenior).length}, rezerw: ${teams.filter(t => t.isReserve).length}), ze współrzędnymi: ${teams.filter(t => t.lat != null).length}`);
  const noGeo = teams.filter(t => t.lat == null);
  if (noGeo.length) console.log('Bez współrzędnych (uzupełnij w aplikacji lub w tools/90minut-manual.json → coords):\n  ' + noGeo.map(t => `${t.id} ${t.fullName}`).join('\n  '));
  if (errs.length) { console.log(`\nRAPORT: ${errs.length} z ${sources.length} stron nie udało się pobrać:`); for (const e of errs) console.log(`  ${e.url} – ${e.error}`); process.exitCode = 2; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
