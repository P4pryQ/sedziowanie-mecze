// Model danych, normalizacja wartości, grupowanie (miesiąc/runda/sezon) i statystyki.

export const ROLES = ['Główny', 'Asystent', 'Główny (2)'];
export const PAYMENTS = ['Przelew', 'Gotówka', 'Nieokreślone'];
export const TRANSFER_STATUSES = ['Oczekuje', 'Zgodny', 'Niezgodny'];
export const DAY_NAMES = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
export const MONTH_NAMES = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
export const MONTH_NAMES_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];

// Ranga meczu i rozgrywki – listy zamknięte. Lista rozgrywek zależy od rangi.
export const SENIOR_RANK = 'Seniorzy';
export const RANKS = [SENIOR_RANK, 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'E1', 'E2'];
export const SENIOR_COMPETITIONS = ['V liga', 'Klasa Okręgowa', 'A Klasa', 'B Klasa', 'Sparing'];
export const YOUTH_COMPETITIONS = ['I liga', 'II liga', 'III liga', 'IV liga', 'V liga', 'VI liga', 'Sparing'];
export function competitionsFor(rank) {
  if (rank === SENIOR_RANK) return SENIOR_COMPETITIONS;
  if (RANKS.includes(rank)) return YOUTH_COMPETITIONS;
  return [...new Set([...SENIOR_COMPETITIONS, ...YOUTH_COMPETITIONS])];
}

export const DEFAULT_SETTINGS = {
  theme: 'system',          // system | light | dark
  seasonStart: '07-01',     // MM-DD – początek sezonu (i rundy jesiennej)
  springStart: '01-01',     // MM-DD – początek rundy wiosennej
  defaultRole: 'Główny',
  defaultPayment: 'Przelew',
  lastCompetition: '',
  lastRank: '',
  installDismissed: false,
};

export function newId() {
  if (self.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// ---------- Liczby ----------
export function parseNum(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().toLowerCase()
    .replace(/\u00a0|\s/g, '')
    .replace(/zł|zl|pln|km/g, '');
  if (!s) return null;
  // 1.234,56 -> 1234.56 ; 1,234.56 -> 1234.56
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}
export function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

// ---------- Daty ----------
const pad = n => String(n).padStart(2, '0');
export function isoFromParts(y, m, d) {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function isValidIso(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !!isoFromParts(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
}

/** Parsuje datę z komórki: Date, numer seryjny Excela lub tekst (dd.mm.rrrr, rrrr-mm-dd, dd/mm/rrrr…). */
export function parseDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return isoFromParts(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000 && self.XLSX?.SSF) {
      const p = XLSX.SSF.parse_date_code(v);
      return p ? isoFromParts(p.y, p.m, p.d) : null;
    }
    return null;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) return isoFromParts(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})(?!\d)/);
  if (m) return isoFromParts(+m[3], +m[2], +m[1]);
  return null;
}

/** Parsuje godzinę: ułamek doby (Excel), Date, tekst "17:30", "17.30", "17:30:00". */
export function parseTime(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date && !isNaN(v)) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  if (typeof v === 'number') {
    const frac = v % 1;
    if (v >= 0 && v < 1 || frac > 0) {
      const mins = Math.round(frac * 1440) % 1440;
      return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
    }
    if (v >= 0 && v <= 24) return `${pad(v)}:00`;
    return '';
  }
  const m = String(v).trim().match(/^(\d{1,2})[:.h](\d{2})/);
  if (m && +m[1] < 24 && +m[2] < 60) return `${pad(+m[1])}:${m[2]}`;
  const h = String(v).trim().match(/^(\d{1,2})$/);
  if (h && +h[1] < 24) return `${pad(+h[1])}:00`;
  return '';
}

export function dayName(iso) {
  if (!isValidIso(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
export function monthKey(iso) { return iso.slice(0, 7); }
export function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}
export function shiftMonth(key, delta) {
  let [y, m] = key.split('-').map(Number);
  m += delta;
  while (m < 1) { m += 12; y--; }
  while (m > 12) { m -= 12; y++; }
  return `${y}-${pad(m)}`;
}

// ---------- Sezony i rundy ----------
export function seasonStartYear(iso, settings) {
  const y = +iso.slice(0, 4);
  return iso.slice(5) >= settings.seasonStart ? y : y - 1;
}
export function seasonOf(iso, settings) {
  const s = seasonStartYear(iso, settings);
  return `${s}/${s + 1}`;
}
export function roundOf(iso, settings) {
  const s = seasonStartYear(iso, settings);
  const springYear = settings.springStart >= settings.seasonStart ? s : s + 1;
  const springIso = `${springYear}-${settings.springStart}`;
  return iso < springIso ? 'Jesień' : 'Wiosna';
}
export function roundKey(iso, settings) {
  return `${seasonOf(iso, settings)} ${roundOf(iso, settings)}`;
}
/** Zakres dat sezonu (włącznie) wg ustawień. */
export function seasonRange(season, settings) {
  const s = +season.slice(0, 4);
  const from = `${s}-${settings.seasonStart}`;
  const [mm, dd] = settings.seasonStart.split('-').map(Number);
  const end = new Date(Date.UTC(s + 1, mm - 1, dd - 1));
  const to = `${end.getUTCFullYear()}-${pad(end.getUTCMonth() + 1)}-${pad(end.getUTCDate())}`;
  return { from, to };
}

// ---------- Normalizacja ----------
export function normalizeRole(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const l = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  if (!/asyst|liniow/.test(l) && /(glowny|^g|sedzia|^sg|^ref)/.test(l) && /(\(\s*2\s*\)|\b2\b|\bii\b|drugi)/.test(l)) return 'Główny (2)';
  if (/^(glowny|sedzia glowny|sg|g|referee)$/.test(l) || /^glowny/.test(l)) return 'Główny';
  if (/^(asystent|as|ar|a|ar1|ar2|asystent ?\d|sedzia asystent|liniowy)/.test(l)) return 'Asystent';
  return s;
}
export function normalizePayment(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return 'Nieokreślone';
  if (/^(p|prz|t)$/.test(s) || /przel|trans|konto|bank|blik|pzpn|zpn/.test(s)) return 'Przelew';
  if (/^(g|got|c)$/.test(s) || /got[oó]w|cash|kesz|r[eę]ki/.test(s)) return 'Gotówka';
  return 'Nieokreślone';
}
/** „Senior” → „Seniorzy”, „b1” → „B1”; inne wartości (np. rocznik 2017, U16) zostają bez zmian. */
export function normalizeRank(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^senior/i.test(s)) return SENIOR_RANK;
  const u = s.toUpperCase().replace(/\s+/g, '');
  return RANKS.includes(u) ? u : s;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
/** „III” → „III liga”, „Liga V” → „V liga”, „Klasa A” → „A Klasa”; inne (Sparing, Turniej…) bez zmian. */
export function normalizeCompetition(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  const l = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  let m = l.match(/^(?:liga\s+)?(i|ii|iii|iv|v|vi)(?:\s+liga)?$/);
  if (m) return `${ROMAN[['i', 'ii', 'iii', 'iv', 'v', 'vi'].indexOf(m[1])]} liga`;
  if (/^(klasa\s+)?okregowa(\s+klasa)?$/.test(l)) return 'Klasa Okręgowa';
  m = l.match(/^(?:klasa\s+([ab])|([ab])\s*-?\s*klasa)$/);
  if (m) return `${(m[1] || m[2]).toUpperCase()} Klasa`;
  return s.charAt(0).toUpperCase() + s.slice(1); // „sparing” → „Sparing”
}

// ---------- Drużyny i gospodarz ----------
const TEAM_SEP = /\s+(?:vs\.?|v\.?|[-–—])\s+/i;
/** Dzieli „Gospodarz vs Gość” / „Gospodarz - Gość” / „Gospodarz – Gość”. */
export function splitTeams(teams) {
  const s = String(teams ?? '').trim();
  const m = s.match(TEAM_SEP);
  if (!m) return { home: s, away: '' };
  return { home: s.slice(0, m.index).trim(), away: s.slice(m.index + m[0].length).trim() };
}
export function joinTeams(home, away) {
  home = String(home ?? '').trim(); away = String(away ?? '').trim();
  return away ? `${home} – ${away}` : home;
}
const CLUB_PREFIX = new Set(['ks', 'lks', 'uks', 'mks', 'rks', 'gks', 'kks', 'sks', 'lts']);
function teamTokens(name) {
  const t = String(name ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')
    .replace(/\b([a-z])\.\s*([a-z])\b\.?/g, '$1$2') // „D.G.” / „D. G.” → „dg”
    .replace(/[.,]/g, ' ').split(/\s+/).filter(Boolean);
  while (t.length > 1 && CLUB_PREFIX.has(t[0])) t.shift();
  return t;
}
/**
 * Czy to ta sama drużyna, z tolerancją skrótów: „Zagłebie Sos.” = „Zagłębie Sosnowiec”,
 * „KS Preczów” = „Preczów”. Każde słowo krótszej nazwy musi być początkiem słowa dłuższej.
 */
export function sameTeam(a, b) {
  const x = teamTokens(a), y = teamTokens(b);
  if (!x.length || !y.length) return false;
  if (x.join(' ') === y.join(' ')) return true;
  if (x[0] !== y[0]) return false;
  // Oznaczenia drużyn rezerw / roczników („II”, „III”, „2012”) muszą być identyczne.
  const marker = t => /^(i{1,3}|iv|v|vi{0,3}|\d+)$/.test(t);
  const tokenEq = (a, b) => (marker(a) || marker(b)) ? a === b : (a.startsWith(b) || b.startsWith(a));
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (!short.every((t, i) => tokenEq(t, long[i]))) return false;
  // Krótsza nazwa bez miasta („Akademia 2012” = „Akademia 2012 Jaworzno”), ale nie bez oznaczenia rezerw.
  return short.length === long.length || (short.length >= 2 && !long.slice(short.length).some(marker));
}

/** Odległość edycyjna (do wykrywania literówek: „Sarmcja” / „Sarmacja”). */
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}
const RANK_SUFFIX = /^[a-e][12]$/; // „Unia Kosztowy A1” – dopisana ranga, nie część nazwy

/**
 * Ta sama drużyna z tolerancją: skrótów (sameTeam), wielkości liter i polskich znaków,
 * spacji („Java Fit” = „JavaFit”), pojedynczych literówek i dopisanej rangi („Unia Kosztowy A1”).
 */
export function similarTeam(a, b) {
  if (sameTeam(a, b)) return true;
  const x = teamTokens(a).filter(t => !RANK_SUFFIX.test(t));
  const y = teamTokens(b).filter(t => !RANK_SUFFIX.test(t));
  if (!x.length || !y.length) return false;
  if (x.join('') === y.join('')) return true;
  if (x.length !== y.length) return false;
  const marker = t => /^(i{1,3}|iv|v|vi{0,3}|\d+)$/.test(t);
  return x.every((t, i) => t === y[i] || (!marker(t) && !marker(y[i]) && Math.min(t.length, y[i].length) >= 5 && editDistance(t, y[i]) <= 1));
}

/** Nazwa ze skrótem zakończonym kropką: „Zagłebie Sos.”, „Akademia 2012 J.”, „Unia D.G.”. */
export function isAbbreviatedTeam(name) {
  return String(name ?? '').trim().split(/\s+/).some(t => /\p{L}\.$/u.test(t) || /\p{L}\.\p{L}/u.test(t));
}

/**
 * Podpowiedzi nazw drużyn: bez skrótów i bez duplikatów. Z grupy wariantów jednej drużyny
 * zostaje nazwa z polskimi znakami, bez dopisanej rangi, najczęściej używana (przy remisie pełniejsza).
 */
let clubCache = { key: null, list: [] };
export function clubSuggestions(matches) {
  // Grupowanie wariantów jest kwadratowe – wynik zapamiętujemy, dopóki nazwy drużyn się nie zmienią.
  const key = matches.map(m => m.teams).join('\n');
  if (clubCache.key === key) return clubCache.list;
  const list = clubSuggestionsUncached(matches);
  clubCache = { key, list };
  return list;
}
function clubSuggestionsUncached(matches) {
  const counts = new Map();
  for (const m of matches) {
    const { home, away } = splitTeams(m.teams);
    for (let t of [home, away]) {
      t = t.replace(/\s+/g, ' ').trim();
      if (t && !isAbbreviatedTeam(t)) counts.set(t, (counts.get(t) || 0) + 1);
    }
  }
  const score = (name, n) => {
    const toks = name.split(' ');
    return (toks.some(t => RANK_SUFFIX.test(t.toLowerCase())) ? -1000 : 0)
      + (name.match(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g) || []).length * 100
      + n * 10 + toks.length + (name.match(/\p{Lu}/gu) || []).length * 0.1;
  };
  // Warianty jednej drużyny zaczynają się tak samo („Zagłębie…”, „JavaFit” / „Java Fit”) – porównujemy
  // tylko nazwy z tego samego „kubełka” (2 pierwsze litery), zamiast każdej z każdą.
  const groups = [];
  const buckets = new Map();
  for (const [name, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    const key = teamTokens(name).filter(t => !RANK_SUFFIX.test(t)).join('').slice(0, 2);
    const bucket = buckets.get(key) || buckets.set(key, []).get(key);
    const g = bucket.find(gr => gr.names.some(x => similarTeam(x, name)));
    if (g) { g.names.push(name); g.total += n; if (score(name, n) > g.best.score) g.best = { name, score: score(name, n) }; }
    else { const ng = { names: [name], total: n, best: { name, score: score(name, n) } }; groups.push(ng); bucket.push(ng); }
  }
  return groups.sort((a, b) => b.total - a.total).map(g => g.best.name);
}

/**
 * Podpowiedź formy płatności: ostatni wcześniejszy mecz, w którym ta drużyna była gospodarzem
 * i płatność była określona (Przelew/Gotówka). Zwraca { payment, match } albo null.
 */
export function suggestPaymentForHost(matches, home, { excludeId, beforeDate } = {}) {
  if (!String(home ?? '').trim()) return null;
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i];
    if (m.id === excludeId || m.payment === 'Nieokreślone') continue;
    if (beforeDate && m.date > beforeDate) continue;
    if (similarTeam(splitTeams(m.teams).home, home)) return { payment: m.payment, match: m };
  }
  return null;
}

export function normalizeStatus(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/zgodn|ok|tak|potw/.test(s) && !/niez/.test(s)) return 'Zgodny';
  if (/niez|błąd|blad|brak|nie/.test(s)) return 'Niezgodny';
  if (/oczek|czeka/.test(s)) return 'Oczekuje';
  return null;
}

/** Tworzy kompletny, poprawny obiekt meczu z częściowych danych. */
export function makeMatch(data = {}) {
  const now = new Date().toISOString();
  const payment = PAYMENTS.includes(data.payment) ? data.payment : normalizePayment(data.payment);
  let transferStatus = TRANSFER_STATUSES.includes(data.transferStatus) ? data.transferStatus : normalizeStatus(data.transferStatus);
  if (payment === 'Przelew' && !transferStatus) transferStatus = 'Oczekuje';
  if (payment !== 'Przelew') transferStatus = null;
  return {
    id: data.id || newId(),
    date: isValidIso(data.date) ? data.date : (parseDate(data.date) || todayIso()),
    time: parseTime(data.time) || '',
    teams: String(data.teams ?? '').trim(),
    competition: normalizeCompetition(data.competition),
    rank: normalizeRank(data.rank),
    role: normalizeRole(data.role) || '',
    distanceKm: parseNum(data.distanceKm),
    earnings: parseNum(data.earnings),
    payment,
    transferStatus,
    checked: !!data.checked,
    notes: String(data.notes ?? '').trim(),
    createdAt: data.createdAt || now,
    updatedAt: now,
  };
}

export function compareMatches(a, b) {
  return a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || a.teams.localeCompare(b.teams, 'pl');
}
export function duplicateKey(m) {
  return `${m.date}|${m.time || ''}|${m.teams.toLowerCase().replace(/\s+/g, ' ')}`;
}

// ---------- Statystyki ----------
export function computeStats(matches) {
  const st = {
    count: matches.length,
    byRole: {},
    kmSum: 0, kmCount: 0,
    earnSum: 0, earnCount: 0,
    earnWithKm: 0,
    transferSum: 0, transferCount: 0,
    cashSum: 0, cashCount: 0,
    undefSum: 0, undefCount: 0,
    from: null, to: null,
  };
  for (const m of matches) {
    const role = m.role || 'Brak roli';
    st.byRole[role] = (st.byRole[role] || 0) + 1;
    const e = m.earnings ?? 0;
    if (m.distanceKm != null) { st.kmSum += m.distanceKm; st.kmCount++; if (m.earnings != null) st.earnWithKm += e; }
    if (m.earnings != null) { st.earnSum += e; st.earnCount++; }
    if (m.payment === 'Przelew') { st.transferSum += e; st.transferCount++; }
    else if (m.payment === 'Gotówka') { st.cashSum += e; st.cashCount++; }
    else { st.undefSum += e; st.undefCount++; }
    if (!st.from || m.date < st.from) st.from = m.date;
    if (!st.to || m.date > st.to) st.to = m.date;
  }
  st.kmAvg = st.kmCount ? st.kmSum / st.kmCount : 0;
  st.avgPerMatch = st.earnCount ? st.earnSum / st.earnCount : 0;
  st.perKm = st.kmSum ? st.earnWithKm / st.kmSum : 0;
  for (const k of ['kmSum', 'earnSum', 'transferSum', 'cashSum', 'undefSum', 'earnWithKm']) st[k] = round2(st[k]);
  return st;
}

/** Lista ról w stałej kolejności: najpierw podstawowe, potem pozostałe wg częstości. */
export function rolesIn(matches) {
  const extra = new Map();
  for (const m of matches) {
    const r = m.role || 'Brak roli';
    if (!ROLES.includes(r)) extra.set(r, (extra.get(r) || 0) + 1);
  }
  return [...ROLES, ...[...extra.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0])];
}

/** Grupuje mecze wg funkcji klucza; zwraca [{key, label, matches, stats}] posortowane malejąco. */
export function groupBy(matches, keyFn, labelFn = k => k, sortFn) {
  const map = new Map();
  for (const m of matches) {
    const k = keyFn(m);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(m);
  }
  const groups = [...map.entries()].map(([key, ms]) => ({
    key, label: labelFn(key), matches: ms.sort(compareMatches), stats: computeStats(ms),
  }));
  groups.sort(sortFn || ((a, b) => b.key.localeCompare(a.key)));
  return groups;
}

export function groupByMonth(matches) {
  return groupBy(matches, m => monthKey(m.date), monthLabel);
}
export function groupByRound(matches, settings) {
  return groupBy(matches, m => roundKey(m.date, settings), k => k,
    (a, b) => b.key.slice(0, 9).localeCompare(a.key.slice(0, 9)) || (a.key.endsWith('Wiosna') ? -1 : 1));
}
export function groupBySeason(matches, settings) {
  return groupBy(matches, m => seasonOf(m.date, settings), k => `Sezon ${k}`);
}

// ---------- Formatowanie ----------
/** Polska odmiana: 1 mecz, 2–4 mecze, 5+ meczów (12–14 meczów). */
export function plural(n, one, few, many) {
  const a = Math.abs(n), d = a % 10, dd = a % 100;
  if (a === 1) return one;
  if (d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14)) return few;
  return many;
}
export const nMatches = n => `${n} ${plural(n, 'mecz', 'mecze', 'meczów')}`;

const moneyFmt = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyFmt0 = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 });
const numFmt = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 });
const numFmt1 = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function fmtMoney(n, whole = false) {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return (whole ? moneyFmt0 : moneyFmt).format(n);
}
export function fmtSignedMoney(n) {
  if (n === null || n === undefined) return '–';
  const s = fmtMoney(Math.abs(n));
  return n > 0.004 ? `+${s}` : n < -0.004 ? `−${s}` : s;
}
export function fmtNum(n) { return n === null || n === undefined ? '–' : numFmt.format(n); }
export function fmtKm(n) { return n === null || n === undefined ? '–' : `${numFmt1.format(n)} km`; }
export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
export function fmtDateLong(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTH_NAMES_GEN[m - 1]} ${y}`;
}
