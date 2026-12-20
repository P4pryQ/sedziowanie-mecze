// Dopasowanie nazw drużyn z arkusza („Zagłebie Sos.”, „Unia D.G.”, „Java Fit”) do listy drużyn seniorskich
// z 90minut.pl („Zew Kazimierz (Sosnowiec)”). Czyste funkcje – testowane w tests/teams.test.mjs.
//
// Kolejność: 1) alias zapisany przez użytkownika, 2) dopasowanie automatyczne – tylko gdy jednoznaczne.

/** Klucz aliasu: nazwa z arkusza bez wielkości liter, polskich znaków i nadmiarowych spacji. */
export function aliasKey(name) {
  return fold(name).replace(/[^a-z0-9]+/g, ' ').trim();
}

export function fold(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
}

// Skróty miejscowości spotykane w arkuszu.
const EXPAND = {
  dg: ['dabrowa', 'gornicza'],
  bb: ['bielsko', 'biala'],
  tg: ['tarnowskie', 'gory'],
  rs: ['ruda', 'slaska'],
  cz: ['czeladz'],
};
const PREFIXES = new Set(['ks', 'lks', 'uks', 'mks', 'rks', 'gks', 'kks', 'sks', 'lts', 'muks', 'umks', 'tks', 'tkkf', 'glks', 'mlks', 'ulks', 'ts', 'kp', 'fc', 'bks', 'mrks', 'gts']);
const MARKER = /^(i{1,3}|iv)$/; // oznaczenie rezerw: II, III (I/IV dla porządku)

/**
 * Nazwa → { prefix, core, markers }. Liczby (rok założenia „1917”, „09”, rocznik „2012”) są pomijane,
 * a oznaczenia rezerw („II”) muszą się zgadzać po obu stronach.
 */
export function nameTokens(name) {
  let s = fold(name)
    .replace(/\([^)]*\)/g, ' ')                          // nawias z miejscowością liczony osobno
    .replace(/\b([a-z])\.\s*([a-z])\b\.?/g, '$1$2')      // „D.G.” / „D. G.” → „dg”
    .replace(/\bb-b\b/g, 'bb');                          // „B-B” → Bielsko-Biała
  const raw = s.replace(/[.,'"`]/g, ' ').split(/[\s\-–—/]+/).filter(Boolean).filter(t => t !== 'vs');
  const out = [];
  for (const t of raw) {
    // Rok założenia („1917”, „09”) i numery pomijamy; rocznik akademii („2012”) zostaje częścią nazwy.
    if (/^\d+$/.test(t) && !(t.length === 4 && +t >= 2000)) continue;
    if (/^[a-e][12]$/.test(t) && out.length) continue;   // dopisana ranga: „Unia Kosztowy A1”
    if (EXPAND[t] && out.length) out.push(...EXPAND[t]); else out.push(t);
  }
  let prefix = '';
  while (out.length > 1 && PREFIXES.has(out[0])) prefix = out.shift();
  const markers = out.filter(t => MARKER.test(t)).sort().join(',');
  return { prefix, core: out.filter(t => !MARKER.test(t)), markers };
}

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

/** Słowo z arkusza pasuje do słowa z listy: równe, skrót („sos” → „sosnowiec”) albo literówka. */
function tokenFits(s, t, first) {
  if (s === t) return 3;
  if (t.startsWith(s) && (s.length >= 3 || !first)) return 2;   // „Sos.” = „Sosnowiec”, „M.” = „Małe”
  if (s.startsWith(t) && t.length >= 4) return 2;                // „Łagisza” ↔ „Łagisz”
  if (s.length >= 5 && t.length >= 5 && editDistance(s, t) <= 1) return 1; // „Sarmcja”
  return 0;
}

/**
 * Ocena dopasowania nazwy z arkusza do drużyny z listy (0 = nie pasuje).
 * Pierwsze słowo (przydomek klubu) musi pasować do pierwszego słowa nazwy; pozostałe słowa
 * mogą trafić w nazwę albo w miejscowość z nawiasu („Zew Sosnowiec” → „Zew Kazimierz (Sosnowiec)”).
 */
export function matchScore(sheetName, team, pre = null) {
  const s = pre || nameTokens(sheetName); // pre: nazwa już rozbita (createMatcher robi to raz na nazwę)
  const t = team._tok || nameTokens(team.name);
  if (!s.core.length || !t.core.length) return 0;
  if (s.markers !== t.markers) return 0;
  if (s.prefix && t.prefix && s.prefix !== t.prefix) return 0;   // „FC Katowice” ≠ „GKS Katowice”
  const town = team._townTok || nameTokens(team.town || '').core;

  // „Java Fit” = „JavaFit”
  const sj = s.core.join(''), tj = t.core.join('');
  if (sj === tj) return 100;
  if (sj.length >= 6 && tj.startsWith(sj) && s.core.length > 1 && t.core[0].length > s.core[0].length) return 50; // „Java Fit” → „JavaFit Sosnowiec”

  if (!tokenFits(s.core[0], t.core[0], true)) {
    return 0;
  }
  let score = tokenFits(s.core[0], t.core[0], true) * 2;
  const usedName = new Set([0]);
  const usedTown = new Set();
  for (const tok of s.core.slice(1)) {
    let best = 0, where = null, idx = -1;
    t.core.forEach((x, i) => { if (!usedName.has(i)) { const f = tokenFits(tok, x, false); if (f * 2 > best) { best = f * 2; where = 'name'; idx = i; } } });
    town.forEach((x, i) => { if (!usedTown.has(i)) { const f = tokenFits(tok, x, false); if (f > best) { best = f; where = 'town'; idx = i; } } });
    if (!best) return 0;                     // słowo z arkusza, którego nie ma w nazwie ani miejscowości
    (where === 'name' ? usedName : usedTown).add(idx);
    score += best;
  }
  // Pojedyncze słowo („Tarnowiczanka”, „Preczów”) – tylko charakterystyczne, nie „Unia” czy „Górnik”.
  if (s.core.length === 1 && t.core.length > 1 && (s.core[0].length < 6 || COMMON.has(s.core[0]))) return 0;
  score -= (t.core.length - usedName.size);  // niewykorzystane słowa nazwy z listy obniżają ocenę
  return Math.max(score, 1);
}
const COMMON = new Set(['gornik', 'unia', 'ruch', 'warta', 'jednosc', 'iskra', 'orzel', 'polonia', 'sparta', 'zaglebie', 'przemsza', 'promien', 'plomien', 'victoria', 'start', 'tempo', 'naprzod', 'czarni', 'akademia', 'silesia', 'kolejarz', 'stal', 'olimpia', 'pogon', 'piast', 'zgoda', 'grom', 'gwarek', 'rozwoj', 'strazak', 'zrodlo', 'liswarta', 'podbeskidzie', 'rekord', 'stadion']);

/**
 * Tworzy funkcję rozpoznającą nazwy z arkusza.
 * aliases: { [aliasKey]: { teamId: string|null } } – null oznacza „celowo bez drużyny” (np. spoza listy).
 * Zwraca resolve(name) → { team, via: 'alias'|'auto'|'ignored'|null, candidates: [{team, score}] }.
 */
export function createMatcher(teams, aliases = {}) {
  const prepared = teams.map(t => Object.assign(Object.create(t), { _tok: nameTokens(t.name), _townTok: nameTokens(t.town || '').core }));
  const byId = new Map(teams.map(t => [t.id, t]));
  const cache = new Map();
  return function resolve(name) {
    const key = aliasKey(name);
    if (!key) return { team: null, via: null, candidates: [] };
    if (cache.has(key)) return cache.get(key);
    let r;
    const al = aliases[key];
    if (al && (al.teamId === null || byId.has(al.teamId))) {
      r = al.teamId === null ? { team: null, via: 'ignored', candidates: [] } : { team: byId.get(al.teamId), via: 'alias', candidates: [] };
    } else {
      const tok = nameTokens(name);
      const candidates = prepared.map(p => ({ team: byId.get(p.id), score: matchScore(name, p, tok) }))
        .filter(c => c.score > 0).sort((a, b) => b.score - a.score);
      // Jednoznaczne: jeden kandydat albo wyraźnie lepszy od drugiego.
      const ok = candidates.length && (candidates.length === 1 || candidates[0].score - candidates[1].score >= 2);
      r = { team: ok ? candidates[0].team : null, via: ok ? 'auto' : null, candidates: candidates.slice(0, 5) };
    }
    cache.set(key, r);
    return r;
  };
}
