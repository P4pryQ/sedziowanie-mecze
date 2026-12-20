// Zamienia arkusz Excel z meczami na data/mecze.json – dane startowe wczytywane przez aplikację.
//   node tools/excel-to-seed.mjs "C:\Users\...\Sedziowane_mecze.xlsx"
// Używa tego samego parsera co import w aplikacji (wykrycie nagłówka, pominięcie wierszy sum „24/25” itd.).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
globalThis.self = globalThis;
globalThis.XLSX = require('../vendor/xlsx.core.min.js');
const { readFile, defaultSheet, analyzeSheet, buildPreview, readSummarySheet } = await import('../js/importer.js');
const { computeStats, RANKS, competitionsFor, fmtDate } = await import('../js/model.js');

const src = process.argv[2];
if (!src || !fs.existsSync(src)) { console.error('Podaj ścieżkę do pliku .xlsx'); process.exit(1); }
const buf = fs.readFileSync(src);
const file = { name: path.basename(src), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };

const r = await readFile(file);
const a = analyzeSheet(r.wb, defaultSheet(r.sheetNames));
const p = buildPreview(a, a.mapping, { defaultPayment: 'Nieokreślone' });
const st = computeStats(p.matches);

console.log(`Arkusz „${a.sheetName}”, nagłówek w wierszu ${a.headerIndex + 1}`);
console.log('Mapowanie:', Object.fromEntries(Object.entries(a.mapping).map(([k, i]) => [k, a.headers[i]])));
console.log(`Mecze: ${p.counts.match}, pominięte: ${p.counts.summary}, puste: ${p.counts.empty}`);
for (const it of p.items.filter(i => i.type === 'summary')) console.log(`  – wiersz ${it.rowNum}: ${it.reason}`);
console.log(`Zakres: ${fmtDate(st.from)} – ${fmtDate(st.to)}, netto ${st.earnSum} zł, km ${st.kmSum}`);
console.log('Role:', st.byRole, `| przelew ${st.transferSum} zł (${st.transferCount}), gotówka ${st.cashSum} zł (${st.cashCount}), nieokreślone ${st.undefSum} zł (${st.undefCount})`);

const offRank = {}, offComp = {};
for (const m of p.matches) {
  if (!RANKS.includes(m.rank)) offRank[m.rank || '(puste)'] = (offRank[m.rank || '(puste)'] || 0) + 1;
  if (!competitionsFor(m.rank).includes(m.competition)) offComp[`${m.competition || '(puste)'} [${m.rank}]`] = (offComp[`${m.competition || '(puste)'} [${m.rank}]`] || 0) + 1;
}
console.log('Ranga spoza listy:', offRank);
console.log('Rozgrywki spoza listy:', offComp);

const sum = readSummarySheet(r.wb);
if (sum) {
  const inRange = sum.from && sum.to ? p.matches.filter(m => m.date >= sum.from && m.date <= sum.to) : p.matches;
  const cs = computeStats(inRange);
  console.log(`Kontrola z „${sum.sheetName}” (${sum.from ? `${fmtDate(sum.from)}–${fmtDate(sum.to)}` : 'całość'}):`,
    { mecze: [sum.count, cs.count], km: [sum.km, cs.kmSum], netto: [sum.earnings, cs.earnSum], przelew: [sum.transfer, cs.transferSum], role: [sum.roles, cs.byRole] });
}

// Stabilne identyfikatory: ponowne wygenerowanie pliku nie tworzy duplikatów.
const out = {
  version: new Date().toISOString(),
  source: path.basename(src),
  matches: p.matches.map(m => {
    const { createdAt, updatedAt, ...rest } = m;
    const key = `${m.date}|${m.time}|${m.teams}`.toLowerCase();
    let h = 0;
    for (const ch of key) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return { ...rest, id: `xls-${m.date}-${h.toString(36)}` };
  }),
};
fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data/mecze.json'), JSON.stringify(out, null, 1));
console.log(`\nZapisano data/mecze.json (${out.matches.length} meczów)`);
