// Import .xlsx / .csv: wykrywanie nagłówka, auto-mapowanie kolumn,
// odfiltrowanie wierszy podsumowujących (np. "24/25", "Suma") i pustych.
import { parseDate, parseTime, parseNum, normalizeRole, normalizePayment, normalizeStatus, makeMatch } from './model.js';

export const FIELDS = [
  { key: 'date', label: 'Data meczu', required: true, re: /^data|data meczu|^dzien meczu$/ },
  { key: 'time', label: 'Godzina meczu', re: /godz|^czas|^time|^start/ },
  { key: 'teams', label: 'Drużyny', required: true, re: /druzyn|gospodarz|zespol|^mecz$|^spotkanie|^para/ },
  { key: 'competition', label: 'Rozgrywki / Liga', re: /rozgryw|liga|klasa|^turniej/ },
  { key: 'rank', label: 'Ranga meczu', re: /ranga|kategori|szczebel|^poziom/ },
  { key: 'role', label: 'Rola', re: /^rola|funkcj|^pozycja/ },
  { key: 'distanceKm', label: 'Dystans (km)', re: /dystans|przebie|\bkm\b|kilometr/ },
  { key: 'earnings', label: 'Zarobek netto (zł)', re: /zarob|netto|kwota|stawka|wynagr|ekwiwalent/ },
  { key: 'payment', label: 'Forma płatności', re: /platn|forma|sposob|przelew.*gotow|gotow|^przelew/ },
  { key: 'transferStatus', label: 'Status przelewu', re: /status|rozlicz|weryfik|zgodn/ },
  { key: 'notes', label: 'Notatki', re: /uwag|notat|komentarz|opis/ },
];

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').trim();
const isBlank = v => v === null || v === undefined || String(v).trim() === '';

// Wiersz podsumowujący sezon: "24/25", "2024/25", "2024/2025", "Sezon 24/25", "Suma", "Razem"…
const SEASON_TAG = /^\s*(sezon\s*)?(\d{2}|\d{4})\s*[/\\-]\s*(\d{2}|\d{4})\s*$/i;
function isSeasonTag(t) {
  const m = String(t).match(SEASON_TAG);
  if (!m) return false;
  const a = +m[2].slice(-2), b = +m[3].slice(-2);
  return (a + 1) % 100 === b; // kolejne lata: 24/25, 2024/2025
}
const SUMMARY_WORD = /\b(suma|razem|podsumowanie|lacznie|total|ogolem)\b/;

/** Wczytuje plik do skoroszytu SheetJS. */
export async function readFile(file) {
  if (!self.XLSX) await (await import('./xlsx-loader.js')).loadXlsx();
  const name = file.name || 'plik';
  const buf = await file.arrayBuffer();
  let wb;
  if (/\.(csv|txt|tsv)$/i.test(name)) {
    let text = new TextDecoder('utf-8').decode(buf);
    if (text.includes('\uFFFD')) text = new TextDecoder('windows-1250').decode(buf); // polskie Excele zapisują CSV w CP1250
    text = text.replace(/^\uFEFF/, '');
    // Wykryj separator: ; (polski Excel), tab lub przecinek.
    const firstLine = text.split(/\r?\n/, 1)[0];
    const FS = [';', '\t', ','].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
    wb = XLSX.read(text, { type: 'string', raw: true, FS });
  } else {
    wb = XLSX.read(buf, { type: 'array', cellDates: false });
  }
  return { wb, fileName: name, sheetNames: wb.SheetNames };
}

export function defaultSheet(sheetNames) {
  return sheetNames.find(n => norm(n) === 'mecze') || sheetNames.find(n => /mecz/.test(norm(n))) || sheetNames[0];
}

/** Zamienia arkusz na wiersze i wykrywa wiersz nagłówka + mapowanie. */
export function analyzeSheet(wb, sheetName) {
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
  // Nagłówek: wiersz (z pierwszych 20) z największą liczbą dopasowanych nazw kolumn.
  let headerIndex = -1, best = 0;
  rows.slice(0, 20).forEach((r, i) => {
    const score = r.filter(c => typeof c === 'string' && FIELDS.some(f => f.re.test(norm(c)))).length;
    if (score > best) { best = score; headerIndex = i; }
  });
  if (best < 2) headerIndex = -1;
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const headers = Array.from({ length: width }, (_, i) => {
    const h = headerIndex >= 0 ? String(rows[headerIndex][i] ?? '').trim() : '';
    return h || `Kolumna ${XLSX.utils.encode_col(i)}`;
  });
  const dataRows = rows.slice(headerIndex + 1).map((r, i) => ({ rowNum: headerIndex + 2 + i, cells: r }));
  const mapping = autoMap(headers, headerIndex >= 0 ? rows[headerIndex] : [], dataRows);
  return { sheetName, headers, headerIndex, dataRows, mapping };
}

function autoMap(headers, headerRow, dataRows) {
  const mapping = {};
  const used = new Set();
  for (const f of FIELDS) {
    const idx = headers.findIndex((h, i) => !used.has(i) && !isBlank(headerRow[i]) && f.re.test(norm(h)));
    if (idx >= 0) { mapping[f.key] = idx; used.add(idx); }
  }
  // Kolumna płatności bez nagłówka: szukamy kolumny z wartościami typu "przelew"/"gotówka".
  if (mapping.payment === undefined) {
    const sample = dataRows.slice(0, 300);
    let bestIdx = -1, bestHits = 0;
    headers.forEach((_, i) => {
      if (used.has(i)) return;
      const vals = sample.map(r => r.cells[i]).filter(v => !isBlank(v) && typeof v === 'string');
      const hits = vals.filter(v => /przel|got[oó]w|cash/i.test(v) || /^[pg]$/i.test(v.trim())).length;
      if (hits > bestHits && hits >= Math.max(2, vals.length * 0.5)) { bestHits = hits; bestIdx = i; }
    });
    if (bestIdx >= 0) { mapping.payment = bestIdx; used.add(bestIdx); }
  }
  return mapping;
}

/** Klasyfikuje wiersz i mapuje go na mecz. */
export function classifyRow(cells, mapping, opts = {}) {
  if (cells.every(isBlank)) return { type: 'empty', reason: 'pusty wiersz' };
  const get = k => (mapping[k] === undefined || mapping[k] === '' || mapping[k] < 0) ? '' : cells[mapping[k]];
  const texts = cells.filter(c => typeof c === 'string').map(c => c.trim());
  const tag = texts.find(isSeasonTag);
  if (tag) return { type: 'summary', reason: `podsumowanie sezonu (${tag})` };
  if (texts.some(t => SUMMARY_WORD.test(norm(t)) && t.length < 40)) return { type: 'summary', reason: 'wiersz sumy' };
  const date = parseDate(get('date'));
  if (!date) {
    const raw = get('date');
    return { type: 'summary', reason: isBlank(raw) ? 'brak daty (wiersz sumy?)' : `nieczytelna data „${String(raw).slice(0, 20)}”` };
  }
  const teams = String(get('teams') ?? '').trim();
  const role = normalizeRole(get('role'));
  if (!teams && !role) return { type: 'summary', reason: 'brak drużyn i roli (wiersz sumy?)' };
  const payRaw = get('payment');
  const data = {
    date,
    time: parseTime(get('time')),
    teams,
    competition: String(get('competition') ?? '').trim(),
    rank: String(get('rank') ?? '').trim(),
    role,
    distanceKm: parseNum(get('distanceKm')),
    earnings: parseNum(get('earnings')),
    payment: isBlank(payRaw) ? (opts.defaultPayment || 'Nieokreślone') : normalizePayment(payRaw),
    transferStatus: normalizeStatus(get('transferStatus')),
    notes: String(get('notes') ?? '').trim(),
  };
  if (data.transferStatus && data.transferStatus !== 'Oczekuje') data.checked = true;
  return { type: 'match', data };
}

/** Buduje podgląd importu. */
export function buildPreview(analysis, mapping, opts = {}) {
  const items = analysis.dataRows.map(r => ({ rowNum: r.rowNum, cells: r.cells, ...classifyRow(r.cells, mapping, opts) }));
  // Puste wiersze na końcu arkusza nie są interesujące.
  while (items.length && items[items.length - 1].type === 'empty') items.pop();
  const counts = { match: 0, summary: 0, empty: 0 };
  items.forEach(i => counts[i.type]++);
  const matches = items.filter(i => i.type === 'match').map(i => makeMatch(i.data));
  return { items, counts, matches };
}

/**
 * Odczyt arkusza "Podsumowanie" (best-effort) – do porównania sum po imporcie.
 * Obsługuje etykietę z wartością obok („Liczba meczów | 13”) albo pod spodem (nagłówki w wierszu,
 * wartości w następnym). Pola „Od”/„Do” wyznaczają zakres dat, którego dotyczy podsumowanie.
 */
export function readSummarySheet(wb) {
  const name = wb.SheetNames.find(n => /podsum/.test(norm(n)));
  if (!name) return null;
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
  const out = { sheetName: name, from: null, to: null, count: null, km: null, earnings: null, transfer: null, roles: {} };
  const num = v => (typeof v === 'boolean' || isBlank(v)) ? null : parseNum(v);
  const valueFor = (r, ri, ci) => {
    for (let i = ci + 1; i < r.length; i++) {
      if (typeof r[i] === 'string' && num(r[i]) === null && r[i].trim()) break; // kolejna etykieta
      const n = num(r[i]);
      if (n !== null) return { n, raw: r[i] };
    }
    const below = rows[ri + 1]?.[ci];
    const n = num(below);
    return n !== null ? { n, raw: below } : null;
  };
  rows.forEach((r, ri) => r.forEach((c, ci) => {
    if (typeof c !== 'string' || !c.trim()) return;
    const t = norm(c).replace(/[:()]/g, ' ').replace(/\s+/g, ' ').trim();
    const v = () => valueFor(r, ri, ci);
    if (out.from === null && /^od( data)?$/.test(t)) out.from = parseDate(v()?.raw ?? '');
    else if (out.to === null && /^do( data)?$/.test(t)) out.to = parseDate(v()?.raw ?? '');
    else if (out.count === null && /liczba mecz|ilosc mecz|^mecze$/.test(t)) out.count = v()?.n ?? null;
    else if (out.km === null && /(suma|laczn).*(km|dystans)|km.*(suma|laczn)|^dystans/.test(t)) out.km = v()?.n ?? null;
    else if (out.earnings === null && /(suma|laczn).*(zarob|netto)|zarobek netto|^zarobki/.test(t)) out.earnings = v()?.n ?? null;
    else if (out.transfer === null && /^przelew/.test(t)) out.transfer = v()?.n ?? null;
    else {
      const m = t.match(/^(?:jako )?(glowny 2|glowny|asystent)$/);
      if (m) out.roles[normalizeRole(m[1] === 'glowny 2' ? 'Główny (2)' : m[1])] = v()?.n ?? null;
    }
  }));
  return out;
}
