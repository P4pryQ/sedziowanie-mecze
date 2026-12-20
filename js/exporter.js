// Eksport: kopia JSON, CSV (polski Excel: średnik, przecinek dziesiętny, BOM), XLSX.
import { state, backupObject, monthSummary } from './store.js';
import { dayName, fmtDate, groupBySeason, groupByMonth, computeStats, monthLabel, todayIso, round2 } from './model.js';
import { downloadBlob } from './ui.js';

const HEADERS = [
  'Data meczu', 'Dzień tygodnia', 'Godzina meczu', 'Drużyny', 'Rozgrywki / Liga', 'Ranga meczu', 'Rola',
  'Dystans przebiegnięty (km)', 'Zarobek netto (zł)', 'Forma płatności', 'Status przelewu', 'Sprawdzony na wyciągu', 'Notatki',
];

function rowOf(m) {
  return [
    m.date, dayName(m.date), m.time, m.teams, m.competition, m.rank, m.role,
    m.distanceKm, m.earnings, m.payment, m.transferStatus || '', m.payment === 'Przelew' ? (m.checked ? 'tak' : 'nie') : '', m.notes,
  ];
}

const stamp = () => todayIso();

export function exportJson() {
  const blob = new Blob([JSON.stringify(backupObject(), null, 2)], { type: 'application/json' });
  downloadBlob(blob, `sedziowanie-kopia-${stamp()}.json`);
}

export function exportCsv(matches = state.matches) {
  const numPl = v => v === null || v === undefined || v === '' ? '' : String(v).replace('.', ',');
  const cell = v => {
    const s = String(v ?? '');
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [HEADERS.map(cell).join(';')];
  for (const m of matches) {
    const r = rowOf(m);
    r[0] = fmtDate(m.date);
    r[7] = numPl(m.distanceKm);
    r[8] = numPl(m.earnings);
    lines.push(r.map(cell).join(';'));
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `sedziowane-mecze-${stamp()}.csv`);
}

export async function exportXlsx(matches = state.matches) {
  if (!self.XLSX) await (await import('./xlsx-loader.js')).loadXlsx();
  XLSX.writeFile(buildWorkbook(matches), `Sedziowane_mecze-${stamp()}.xlsx`, { compression: true });
}

/** Skoroszyt: Mecze + Podsumowanie (sezony) + Rozliczenia (miesiące). */
export function buildWorkbook(matches = state.matches) {
  if (!self.XLSX) throw new Error('Biblioteka XLSX nie została wczytana.');
  const s = state.settings;
  const wb = XLSX.utils.book_new();

  // --- Mecze ---
  const aoa = [HEADERS, ...matches.map(m => {
    const r = rowOf(m);
    const [y, mo, d] = m.date.split('-').map(Number);
    r[0] = new Date(Date.UTC(y, mo - 1, d)); // data jako prawdziwa data Excela
    return r;
  })];
  // Kropki w formacie trzeba escapować – inaczej SSF czyta „.” po „mm” jako ułamek sekund.
  const DATE_FMT = 'dd\\.mm\\.yyyy';
  const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true, dateNF: DATE_FMT, UTC: true });
  for (let i = 1; i < aoa.length; i++) {
    const a = XLSX.utils.encode_cell({ r: i, c: 0 });
    if (ws[a]) ws[a].z = DATE_FMT;
    for (const c of [7, 8]) {
      const ref = XLSX.utils.encode_cell({ r: i, c });
      if (ws[ref] && ws[ref].t === 'n') ws[ref].z = c === 8 ? '#,##0.00 "zł"' : '0.0';
    }
  }
  ws['!cols'] = [12, 13, 9, 38, 24, 14, 11, 12, 14, 14, 13, 11, 24].map(wch => ({ wch }));
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: HEADERS.length - 1 } }) };
  XLSX.utils.book_append_sheet(wb, ws, 'Mecze');

  // --- Podsumowanie ---
  const seasons = groupBySeason(matches, s).reverse();
  const total = computeStats(matches);
  const sumHead = ['Okres', 'Od', 'Do', 'Liczba meczów', 'Główny', 'Asystent', 'Główny (2)', 'Suma km', 'Zarobek netto (zł)', 'Przelew (zł)', 'Gotówka (zł)', 'Nieokreślone (zł)', 'Śr. stawka / mecz', 'zł / km'];
  const sumRow = (label, st) => [label, fmtDate(st.from), fmtDate(st.to), st.count, st.byRole['Główny'] || 0, st.byRole['Asystent'] || 0, st.byRole['Główny (2)'] || 0,
    round2(st.kmSum), st.earnSum, st.transferSum, st.cashSum, st.undefSum, round2(st.avgPerMatch), round2(st.perKm)];
  const sumAoa = [sumHead, ...seasons.map(g => sumRow(`Sezon ${g.key}`, g.stats)), sumRow('Łącznie', total)];
  const ws2 = XLSX.utils.aoa_to_sheet(sumAoa);
  ws2['!cols'] = [16, 11, 11, 13, 8, 9, 11, 10, 17, 13, 13, 16, 16, 9].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws2, 'Podsumowanie');

  // --- Rozliczenia miesięczne ---
  const months = groupByMonth(matches).reverse();
  const setAoa = [['Miesiąc', 'Liczba meczów', 'Przelew wyliczony (zł)', 'Gotówka (zł)', 'Łącznie (zł)', 'Przelew otrzymany (zł)', 'Różnica (zł)', 'Notatka']];
  for (const g of months) {
    const ms = monthSummary(g.key);
    setAoa.push([monthLabel(g.key), g.stats.count, g.stats.transferSum, g.stats.cashSum, g.stats.earnSum,
      ms.settlement.received ?? '', ms.diff ?? '', ms.settlement.note || '']);
  }
  const ws3 = XLSX.utils.aoa_to_sheet(setAoa);
  ws3['!cols'] = [18, 13, 20, 13, 13, 21, 12, 30].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws3, 'Rozliczenia');

  return wb;
}
