// Test parsera importu: node tests/import.test.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
globalThis.self = globalThis;
globalThis.XLSX = require('../vendor/xlsx.core.min.js');

const { readFile, analyzeSheet, buildPreview, readSummarySheet, defaultSheet } = await import('../js/importer.js');
const { computeStats, seasonOf, roundOf, normalizeRole, normalizePayment, DEFAULT_SETTINGS, parseNum, parseTime, parseDate, normalizeCompetition, normalizeRank, sameTeam, splitTeams, suggestPaymentForHost, makeMatch, clubSuggestions, isAbbreviatedTeam, similarTeam } = await import('../js/model.js');

// --- Arkusz w układzie z Sedziowane_mecze1.xlsx ---
const serial = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
const H = ['Data meczu', 'Dzień tygodnia', 'Godzina meczu', 'Drużyny', 'Rozgrywki / Liga', 'Ranga meczu', 'Rola', 'Dystans przebiegnięty (km)', 'Zarobek netto (zł)', ''];
const rows = [
  ['Sędziowane mecze'],
  [],
  H,
  [serial(2024, 8, 10), 'sobota', 17 / 24, 'Orzeł – Sokół', 'Klasa okręgowa', 'Seniorzy', 'Główny', 10.5, 250, 'Przelew'],
  [serial(2024, 8, 11), 'niedziela', 11.5 / 24, 'Iskra – Unia', 'A klasa', 'Seniorzy', 'Asystent', 7.2, 130, 'przelew'],
  [serial(2025, 3, 15), 'sobota', 0.5, 'Start – Huragan', 'Junior', 'Juniorzy', 'Główny (2)', 9, 90, 'gotówka'],
  ['', '', '', '', '', '', '', 26.7, 470, ''],              // suma bez etykiety
  ['24/25', '', '', '', '', '', '', 26.7, 470, ''],          // podsumowanie sezonu
  [],
  ['12.09.2025', 'piątek', '18:00', 'Pogoń – Zryw', 'IV liga', 'Seniorzy', 'główny', '11,2', '320,00 zł', ''],
  [serial(2025, 9, 13), 'sobota', 0.625, 'Wisła – Górnik', 'IV liga', 'Seniorzy', 'AR1', 8, 220, 'G'],
  ['25/26', '', '', '', '', '', '', 19.2, 540, ''],
];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Podsumowanie'], ['Liczba meczów', 5], ['Suma km', 45.9], ['Suma zarobków netto', 1010], ['Przelew', 700], ['Główny', 3], ['Asystent', 1], ['Główny (2)', 1]]), 'Podsumowanie');
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Mecze');
const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
const file = { name: 'Sedziowane_mecze1.xlsx', arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };

const r = await readFile(file);
const sheet = defaultSheet(r.sheetNames);
assert.equal(sheet, 'Mecze');
const a = analyzeSheet(r.wb, sheet);
assert.equal(a.headerIndex, 2, 'nagłówek w 3. wierszu');
assert.deepEqual(
  Object.fromEntries(Object.entries(a.mapping).map(([k, v]) => [k, v])),
  { date: 0, time: 2, teams: 3, competition: 4, rank: 5, role: 6, distanceKm: 7, earnings: 8, payment: 9 },
  'automatyczne mapowanie (płatność w kolumnie bez nagłówka)');
const p = buildPreview(a, a.mapping);
assert.equal(p.counts.match, 5, 'liczba meczów');
assert.equal(p.counts.summary, 3, 'pominięte wiersze sum/sezonów');
const st = computeStats(p.matches);
assert.equal(st.earnSum, 1010);
assert.equal(st.transferSum, 380); // wiersz 12.09.2025 bez płatności → Nieokreślone
assert.equal(st.undefSum, 320);
assert.equal(st.cashSum, 310);
assert.equal(Math.round(st.kmSum * 10) / 10, 45.9);
assert.deepEqual(st.byRole, { 'Główny': 2, 'Asystent': 2, 'Główny (2)': 1 });
const m0 = p.matches[0];
assert.equal(m0.date, '2024-08-10'); assert.equal(m0.time, '17:00'); assert.equal(m0.payment, 'Przelew'); assert.equal(m0.transferStatus, 'Oczekuje');
assert.equal(p.matches[3].date, '2025-09-12'); assert.equal(p.matches[3].earnings, 320); assert.equal(p.matches[3].distanceKm, 11.2);
assert.equal(p.matches[1].time, '11:30');
const sum = readSummarySheet(r.wb);
assert.equal(sum.count, 5); assert.equal(sum.km, 45.9); assert.equal(sum.earnings, 1010); assert.equal(sum.transfer, 700);

// --- CSV (polski Excel, średnik) ---
const csv = '\uFEFFData meczu;Godzina meczu;Drużyny;Rola;Zarobek netto (zł);Forma płatności\r\n01.10.2025;15:00;A – B;Asystent;130,50;Gotówka\r\n24/25;;;;130,50;\r\n';
const cf = { name: 'x.csv', arrayBuffer: async () => new TextEncoder().encode(csv).buffer };
const rc = await readFile(cf);
const ac = analyzeSheet(rc.wb, rc.sheetNames[0]);
const pc = buildPreview(ac, ac.mapping);
assert.equal(pc.counts.match, 1); assert.equal(pc.counts.summary, 1);
assert.equal(pc.matches[0].earnings, 130.5); assert.equal(pc.matches[0].payment, 'Gotówka'); assert.equal(pc.matches[0].date, '2025-10-01');

// --- Model ---
const S = DEFAULT_SETTINGS;
assert.equal(seasonOf('2024-08-10', S), '2024/2025');
assert.equal(seasonOf('2025-06-30', S), '2024/2025');
assert.equal(seasonOf('2025-07-01', S), '2025/2026');
assert.equal(roundOf('2024-12-31', S), 'Jesień');
assert.equal(roundOf('2025-01-01', S), 'Wiosna');
assert.equal(roundOf('2025-02-10', { ...S, springStart: '02-15' }), 'Jesień');
assert.equal(roundOf('2025-02-15', { ...S, springStart: '02-15' }), 'Wiosna');
assert.equal(normalizeRole('Sędzia asystent 2'), 'Asystent');
assert.equal(normalizeRole('Główny 2'), 'Główny (2)');
assert.equal(normalizeRole('GŁÓWNY'), 'Główny');
assert.equal(normalizePayment('na konto'), 'Przelew');
assert.equal(normalizePayment(''), 'Nieokreślone');
assert.equal(parseNum('1 234,56 zł'), 1234.56);
assert.equal(parseTime('9.30'), '09:30');
assert.equal(parseDate('2025-02-30'), null);

// --- Listy zamknięte: normalizacja wartości z arkusza ---
for (const [a, b] of [['III', 'III liga'], ['Liga V', 'V liga'], ['Klasa A', 'A Klasa'], ['Klasa B', 'B Klasa'], ['Klasa Okręgowa ', 'Klasa Okręgowa'], ['sparing', 'Sparing'], ['VI', 'VI liga']]) assert.equal(normalizeCompetition(a), b);
for (const [a, b] of [['Senior', 'Seniorzy'], ['b2', 'B2'], ['2017', '2017']]) assert.equal(normalizeRank(a), b);

// --- Drużyny i podpowiedź płatności wg gospodarza ---
assert.deepEqual(splitTeams('Zagłebie Sos. Vs Sarmacja Będzin'), { home: 'Zagłebie Sos.', away: 'Sarmacja Będzin' });
assert.deepEqual(splitTeams('Czarni Sos. - Trójka Czechowice - Dziedzice'), { home: 'Czarni Sos.', away: 'Trójka Czechowice - Dziedzice' });
for (const [a, b, e] of [['Zagłebie Sos.', 'Zagłębie Sosnowiec', true], ['KS Unia DG.', 'Unia D.G.', true], ['Akademia 2012 J.', 'Akademia 2012 Jaworzno', true],
  ['RKS Zagłębie DG', 'Zagłębie Sosnowiec', false], ['CKS II Czeladz', 'CKS III Czeladz', false], ['Zagłębie Sosnowiec', 'Zagłębie Sosnowiec II', false], ['Górnik', 'Górnik Sosnowiec', false]]) {
  assert.equal(sameTeam(a, b), e, `${a} ~ ${b}`);
}
const hist = [
  makeMatch({ date: '2026-09-01', teams: 'Unia Ząbkowice - Ostoja', payment: 'Przelew' }),
  makeMatch({ date: '2026-10-01', teams: 'Zew Sos. vs Orzeł', payment: 'Gotówka' }),
  makeMatch({ date: '2026-11-01', teams: 'Unia Ząbkowice - Łabędy', payment: '' }),
  makeMatch({ date: '2026-11-02', teams: 'Orzeł - Zew Sosnowiec', payment: 'Przelew' }),
];
assert.equal(suggestPaymentForHost(hist, 'Unia Ząbkowice')?.payment, 'Przelew', 'pomija mecz z płatnością nieokreśloną');
assert.equal(suggestPaymentForHost(hist, 'Zew Sosnowiec')?.payment, 'Gotówka', 'liczy się tylko mecz jako gospodarz');
assert.equal(suggestPaymentForHost(hist, 'Nowy Klub'), null);

// --- Podpowiedzi drużyn: bez duplikatów i bez skrótów ---
for (const n of ['Zagłebie Sos.', 'Akademia 2012 J.', 'Unia D.G.', 'KS Unia DG.', 'Promień Strzemieszyce M.']) assert.ok(isAbbreviatedTeam(n), n);
for (const n of ['Unia DG', 'Podbekidzie B-B', 'Trójka Czechowice - Dziedzice']) assert.ok(!isAbbreviatedTeam(n), n);
for (const [a, b] of [['Sarmcja Będzin', 'Sarmacja Będzin'], ['Java Fit', 'JavaFit'], ['APN Czeladz', 'APN Czeladź'], ['Mosir Sparta Zabrze', 'MOSiR Sparta Zabrze'], ['Unia Kosztowy A1', 'Unia Kosztowy'], ['SKS Łagisz', 'SKS Łagisza']]) assert.ok(similarTeam(a, b), `${a} ~ ${b}`);
for (const [a, b] of [['Warta Zawiercie', 'Warta II Zawiercie'], ['Stadion Śląski', 'Stadion II Śląski'], ['GKS Katowice', 'GKS III Katowice'], ['Akademia II Jaworzno', 'Akademia 2012 Jaworzno']]) assert.ok(!similarTeam(a, b), `${a} ≁ ${b}`);
const sugg = clubSuggestions(['Zagłebie Sos. vs Sarmcja Będzin', 'Zagłębie Sosnowiec - Sarmacja Będzin', 'Sarmacja Będzin - JavaFit', 'JavaFit vs Java Fit',
  'Zagłebie Sosnowiec - Unia Kosztowy A1', 'Unia Kosztowy - Akademia 2012', 'Akademia 2012 Jaworzno - Akademia 2012 J.'].map(teams => ({ teams })));
assert.deepEqual([...sugg].sort(), ['Akademia 2012 Jaworzno', 'JavaFit', 'Sarmacja Będzin', 'Unia Kosztowy', 'Zagłębie Sosnowiec'].sort());

// --- Scalanie danych przy synchronizacji ---
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { mergeData } = await import('../js/sync.js');
const M = (id, updatedAt, extra = {}) => ({ id, date: '2026-10-01', time: '', teams: id, updatedAt, ...extra });
const A = { matches: [M('a', 't1'), M('b', 't2', { payment: 'Przelew' }), M('c', 't1')], settlements: [{ month: '2026-10', received: 100, updatedAt: 't3' }], tombstones: { x: 't5' } };
const B = { matches: [M('a', 't1'), M('b', 't4', { payment: 'Gotówka' }), M('x', 't1'), M('d', 't2')], settlements: [{ month: '2026-10', received: 90, updatedAt: 't2' }], tombstones: { c: 't3' } };
const mg = mergeData(A, B, '2026-12-20T00:00:00Z');
assert.deepEqual(mg.matches.map(m => m.id).sort(), ['a', 'b', 'd'], 'c usunięty na B, x usunięty na A, d dodany na B');
assert.equal(mg.matches.find(m => m.id === 'b').payment, 'Gotówka', 'nowsza zmiana wygrywa');
assert.equal(mg.settlements[0].received, 100);
const back = mergeData({ matches: [M('c', 't9')], settlements: [], tombstones: {} }, { matches: [], settlements: [], tombstones: { c: 't3' } }, '2026-12-20T00:00:00Z');
assert.deepEqual(back.matches.map(m => m.id), ['c'], 'zmiana po usunięciu przywraca mecz');
assert.deepEqual(back.tombstones, {});
const old = mergeData({ matches: [], settlements: [], tombstones: { z: '2020-01-01T00:00:00Z' } }, { matches: [], settlements: [], tombstones: {} }, '2026-12-20T00:00:00Z');
assert.deepEqual(old.tombstones, {}, 'stare znaczniki są czyszczone');
assert.deepEqual(mergeData(mg, mg), mergeData(mg, mg), 'scalanie jest stabilne');

console.log('OK – wszystkie testy importu i modelu przeszły');
