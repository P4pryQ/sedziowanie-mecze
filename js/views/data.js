// Widok: import / eksport / kopia zapasowa / raporty PDF.
import { state, importMatches, restoreBackup, wipeAll, loadSeed } from '../store.js';
import { FIELDS, readFile, defaultSheet, analyzeSheet, buildPreview, readSummarySheet } from '../importer.js';
import { exportJson, exportCsv, exportXlsx } from '../exporter.js';
import { prefetchXlsx } from '../xlsx-loader.js';
import { printReport } from '../report.js';
import {
  computeStats, fmtDate, fmtMoney, fmtNum, monthKey, monthLabel, seasonOf, roundKey, todayIso, PAYMENTS, nMatches, plural, parseDate, parseTime,
} from '../model.js';
import { html, raw, $, $$, toast, confirmDialog } from '../ui.js';

export const title = 'Dane';
let root = null;
let imp = null; // { wb, fileName, sheetNames, sheet, analysis, mapping, defaultPayment, mode, summary }

export function render(el) {
  root = el;
  el.innerHTML = String(html`
    <div class="view">
      <div class="card stack">
        <div class="card-head" style="margin:0"><h3>Import z Excela / CSV</h3><span class="muted">.xlsx · .xls · .csv · kopia .json</span></div>
        <label class="dropzone" id="d-drop" tabindex="0">
          <input type="file" id="d-file" accept=".xlsx,.xls,.xlsm,.csv,.txt,.json" hidden>
          <svg viewBox="0 0 24 24" style="width:32px;height:32px"><path d="M12 15V3m0 0-4 4m4-4 4 4M4 15v5h16v-5"/></svg>
          <div><strong>Wybierz plik</strong><span class="hide-mobile"> albo upuść go tutaj (np. <code>Sedziowane_mecze.xlsx</code>)</span></div>
        </label>
        <div id="d-import"></div>
        <div class="row" style="border-top:1px solid var(--border);padding-top:12px">
          <span class="muted">Mecze z arkusza dołączonego do aplikacji (<code>data/mecze.json</code>) wczytują się automatycznie przy pierwszym uruchomieniu.</span>
          <span class="spacer"></span>
          <button class="btn btn-sm" id="d-seed">Dodaj brakujące mecze z arkusza</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card stack">
          <h3>Eksport</h3>
          <p class="muted" style="margin:0">${nMatches(state.matches.length)}. Eksport zachowuje formę płatności i status przelewu.</p>
          <div class="row">
            <button class="btn" id="d-xlsx"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zM4 10h16M10 4v16"/></svg>Excel (.xlsx)</button>
            <button class="btn" id="d-csv">CSV (;)</button>
            <button class="btn btn-accent" id="d-json"><svg viewBox="0 0 24 24"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3"/></svg>Kopia zapasowa (.json)</button>
          </div>
          <p class="muted" style="margin:0;font-size:12px">Bez synchronizacji (Ustawienia → GitHub Gist) dane są tylko na tym urządzeniu – rób regularnie kopię .json.</p>
        </div>

        <div class="card stack">
          <h3>Raport PDF</h3>
          <div class="row">
            <select id="d-rtype" aria-label="Rodzaj raportu">
              <option value="month">Miesiąc</option><option value="round">Runda</option><option value="season">Sezon</option><option value="range">Zakres dat</option>
            </select>
            <select id="d-rkey" aria-label="Okres"></select>
            <span id="d-range" class="row" hidden>
              <input type="date" id="d-from" aria-label="Od"><input type="date" id="d-to" aria-label="Do">
            </span>
          </div>
          <div class="row"><button class="btn" id="d-print"><svg viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/></svg>Podgląd i druk / PDF</button></div>
          <p class="muted" style="margin:0;font-size:12px">W oknie drukowania wybierz „Zapisz jako PDF” (Windows: „Microsoft Print to PDF”, Android: „Zapisz jako PDF”).</p>
        </div>
      </div>

      <div class="card stack">
        <h3>Usuwanie danych</h3>
        <div class="row">
          <button class="btn btn-danger" id="d-wipe">Usuń wszystkie mecze i rozliczenia</button>
          <span class="muted">Najpierw zrób kopię zapasową.</span>
        </div>
      </div>
    </div>`);

  const file = $('#d-file', el);
  const drop = $('#d-drop', el);
  file.addEventListener('change', () => { if (file.files[0]) handleFile(file.files[0]); file.value = ''; });
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => {
    e.preventDefault(); drop.classList.remove('over');
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  });

  $('#d-seed', el).onclick = async () => {
    const r = await loadSeed({ force: true });
    if (!r) { toast('Brak dołączonego arkusza'); return; }
    toast(r.added ? `Dodano ${nMatches(r.added)} z arkusza ${r.source}` : `Wszystkie ${nMatches(r.total)} z arkusza już są w aplikacji`);
  };
  $('#d-json', el).onclick = () => { exportJson(); toast('Zapisano kopię zapasową'); };
  $('#d-csv', el).onclick = () => exportCsv();
  $('#d-xlsx', el).onclick = () => exportXlsx().catch(e => toast(e.message));
  prefetchXlsx(); // import/eksport Excela bez czekania
  $('#d-wipe', el).onclick = async () => {
    if (!await confirmDialog('Na pewno usunąć wszystkie mecze i rozliczenia z tego urządzenia? Tej operacji nie można cofnąć.', { title: 'Usuwanie danych', okText: 'Usuń wszystko', danger: true })) return;
    await wipeAll();
    toast('Usunięto wszystkie dane');
  };

  const rtype = $('#d-rtype', el);
  rtype.onchange = fillReportKeys;
  $('#d-print', el).onclick = () => {
    const type = rtype.value;
    if (type === 'range') {
      const from = $('#d-from', el).value, to = $('#d-to', el).value;
      if (!from || !to) { toast('Podaj zakres dat'); return; }
      printReport({ type, from, to });
    } else {
      const key = $('#d-rkey', el).value;
      if (!key) { toast('Brak danych dla raportu'); return; }
      printReport({ type, key });
    }
  };
  fillReportKeys();
  renderImport();
}

export function update() {
  if (!root?.isConnected) return;
  fillReportKeys();
}

function fillReportKeys() {
  const type = $('#d-rtype', root).value;
  const s = state.settings;
  const keyFn = type === 'month' ? m => monthKey(m.date) : type === 'round' ? m => roundKey(m.date, s) : m => seasonOf(m.date, s);
  const labelFn = type === 'month' ? monthLabel : type === 'season' ? k => `Sezon ${k}` : k => k;
  const keys = [...new Set(state.matches.map(keyFn))].sort().reverse();
  const sel = $('#d-rkey', root);
  const prev = sel.value;
  sel.innerHTML = String(html`${keys.map(k => html`<option value="${k}" ${k === prev ? raw('selected') : ''}>${labelFn(k)}</option>`)}`);
  sel.hidden = type === 'range';
  $('#d-range', root).hidden = type !== 'range';
  if (type === 'range' && !$('#d-from', root).value) {
    $('#d-from', root).value = state.matches[0]?.date || todayIso();
    $('#d-to', root).value = todayIso();
  }
}

// ---------- Import ----------
async function handleFile(f) {
  try {
    if (/\.json$/i.test(f.name)) return restoreFromJson(f);
    const r = await readFile(f);
    const sheet = defaultSheet(r.sheetNames);
    imp = { ...r, sheet, defaultPayment: 'Nieokreślone', mode: state.matches.length ? 'append' : 'replace', summary: readSummarySheet(r.wb) };
    loadSheet(sheet);
  } catch (e) {
    console.error(e);
    toast('Nie udało się odczytać pliku: ' + e.message);
  }
}

function loadSheet(name) {
  imp.sheet = name;
  imp.analysis = analyzeSheet(imp.wb, name);
  imp.mapping = { ...imp.analysis.mapping };
  renderImport();
}

async function restoreFromJson(f) {
  let obj;
  try { obj = JSON.parse(await f.text()); } catch { toast('Nieprawidłowy plik JSON'); return; }
  const n = obj?.matches?.length ?? 0;
  const replace = await confirmDialog(
    `Plik zawiera ${nMatches(n)} (kopia z ${obj?.exportedAt ? fmtDate(obj.exportedAt.slice(0, 10)) : '?'}). ` +
    'Przywrócić kopię, ZASTĘPUJĄC obecne dane? (Anuluj = nic nie zmieniaj)',
    { title: 'Przywracanie kopii zapasowej', okText: 'Zastąp dane', danger: true });
  if (!replace) return;
  try {
    const r = await restoreBackup(obj, 'replace');
    toast(`Przywrócono ${nMatches(r.matches)} i ${r.settlements} rozliczeń`);
  } catch (e) { toast(e.message); }
}

function renderImport() {
  const box = $('#d-import', root);
  if (!imp) { box.innerHTML = ''; return; }
  const { analysis, mapping } = imp;
  const preview = buildPreview(analysis, mapping, { defaultPayment: imp.defaultPayment });
  imp.preview = preview;
  const st = computeStats(preview.matches);
  // Arkusz „Podsumowanie” może dotyczyć tylko zakresu dat (Od–Do) – porównujemy ten sam zakres.
  const summaryRange = imp.summary?.from && imp.summary?.to ? imp.summary : null;
  const cmpMatches = summaryRange ? preview.matches.filter(x => x.date >= summaryRange.from && x.date <= summaryRange.to) : preview.matches;
  const cst = computeStats(cmpMatches);
  const sampleOf = i => {
    const v = analysis.dataRows.find(r => r.cells[i] !== '' && r.cells[i] != null)?.cells[i];
    if (v === undefined) return '';
    // Liczby seryjne Excela pokazujemy jako datę / godzinę, żeby łatwiej rozpoznać kolumnę.
    if (typeof v === 'number' && v > 20000 && v < 80000 && Number.isInteger(v)) return fmtDate(parseDate(v));
    if (typeof v === 'number' && v > 0 && v < 1) return parseTime(v);
    return String(v).slice(0, 18);
  };
  const missingRequired = FIELDS.filter(f => f.required && (mapping[f.key] === undefined || mapping[f.key] === ''));
  const summary = imp.summary;
  const cmp = (label, sheetVal, ours, fmt) => sheetVal == null ? '' : html`<tr><td>${label}</td><td class="num">${fmt(sheetVal)}</td><td class="num">${fmt(ours)}</td>
    <td>${Math.abs(sheetVal - ours) < 0.01 ? html`<span class="chip ok">✓ zgodne</span>` : html`<span class="chip bad">różnica ${fmt(ours - sheetVal)}</span>`}</td></tr>`;

  box.innerHTML = String(html`
    <div class="stack">
      <div class="row">
        <strong>${imp.fileName}</strong>
        ${imp.sheetNames.length > 1 ? html`<label class="row" style="gap:6px"><span class="muted">Arkusz:</span>
          <select id="i-sheet">${imp.sheetNames.map(n => html`<option ${n === imp.sheet ? raw('selected') : ''}>${n}</option>`)}</select></label>` : ''}
        <span class="muted">${analysis.headerIndex >= 0 ? `nagłówek w wierszu ${analysis.headerIndex + 1}` : 'nie wykryto nagłówka – ustaw kolumny ręcznie'}</span>
        <span class="spacer"></span>
        <button class="btn btn-sm" id="i-cancel">Anuluj import</button>
      </div>

      <details open>
        <summary><strong>Mapowanie kolumn</strong> <span class="muted">(wykryte automatycznie – popraw w razie potrzeby)</span></summary>
        <div class="mapping-grid" style="margin-top:10px">
          ${FIELDS.map(f => html`
            <div class="field">
              <label for="map-${f.key}">${f.label}${f.required ? ' *' : ''}</label>
              <select id="map-${f.key}" data-map="${f.key}">
                <option value="">— brak —</option>
                ${analysis.headers.map((h, i) => html`<option value="${i}" ${mapping[f.key] === i ? raw('selected') : ''}>${h}${sampleOf(i) ? ` · np. ${sampleOf(i)}` : ''}</option>`)}
              </select>
            </div>`)}
          <div class="field">
            <label for="i-defpay">Płatność, gdy pusta</label>
            <select id="i-defpay">${PAYMENTS.map(p => html`<option ${p === imp.defaultPayment ? raw('selected') : ''}>${p}</option>`)}</select>
          </div>
        </div>
      </details>

      <div class="tiles">
        <div class="tile accent"><div class="label">Mecze do importu</div><div class="value">${preview.counts.match}</div><div class="sub">${Object.entries(st.byRole).map(([r, n]) => `${r}: ${n}`).join(' · ')}</div></div>
        <div class="tile"><div class="label">Pominięte (podsumowania / bez daty)</div><div class="value">${preview.counts.summary}</div><div class="sub">puste wiersze: ${preview.counts.empty}</div></div>
        <div class="tile"><div class="label">Zarobek netto</div><div class="value">${fmtMoney(st.earnSum)}</div><div class="sub">przelew ${fmtMoney(st.transferSum)} · gotówka ${fmtMoney(st.cashSum)}</div></div>
        <div class="tile"><div class="label">Dystans</div><div class="value">${fmtNum(st.kmSum)} km</div><div class="sub">${st.from ? `${fmtDate(st.from)} – ${fmtDate(st.to)}` : ''}</div></div>
      </div>

      ${summary && (summary.count != null || summary.earnings != null || summary.km != null) ? html`
        <div class="card flush">
          <div class="card-head"><h3>Kontrola z arkuszem „${summary.sheetName}”</h3>
            <span class="muted">${summaryRange ? `zakres ${fmtDate(summaryRange.from)} – ${fmtDate(summaryRange.to)}` : 'cały import'}</span></div>
          <table class="grid" style="margin-top:8px">
            <thead><tr><th>Wartość</th><th class="num">W arkuszu</th><th class="num">Z importu</th><th></th></tr></thead>
            <tbody>
              ${cmp('Liczba meczów', summary.count, cst.count, v => fmtNum(v))}
              ${cmp('Suma km', summary.km, cst.kmSum, v => fmtNum(Math.round(v * 100) / 100))}
              ${cmp('Suma zarobków netto', summary.earnings, cst.earnSum, v => fmtMoney(v))}
              ${cmp('Przelew', summary.transfer, cst.transferSum, v => fmtMoney(v))}
              ${Object.entries(summary.roles).map(([r, v]) => cmp(`Rola: ${r}`, v, cst.byRole[r] || 0, x => fmtNum(x)))}
            </tbody>
          </table>
        </div>` : ''}

      <div class="card flush">
        <div class="card-head"><h3>Podgląd wierszy</h3><span class="muted">${preview.items.length > 400 ? 'pierwsze 400 wierszy' : `${preview.items.length} ${plural(preview.items.length, 'wiersz', 'wiersze', 'wierszy')}`}</span></div>
        <div class="table-wrap" style="max-height:420px;margin-top:8px">
          <table class="grid">
            <thead><tr><th>Wiersz</th><th>Wynik</th><th>Data</th><th>Godz.</th><th>Drużyny</th><th>Rozgrywki</th><th>Rola</th><th class="num">km</th><th class="num">Netto</th><th>Płatność</th></tr></thead>
            <tbody>${preview.items.slice(0, 400).map(it => it.type === 'match' ? html`
              <tr><td class="muted">${it.rowNum}</td><td><span class="chip ok">mecz</span></td><td class="nowrap">${fmtDate(it.data.date)}</td><td>${it.data.time}</td>
                <td class="teams">${it.data.teams}</td><td>${it.data.competition}</td><td>${it.data.role}</td>
                <td class="num">${it.data.distanceKm ?? ''}</td><td class="num">${it.data.earnings != null ? fmtMoney(it.data.earnings) : ''}</td><td>${it.data.payment}</td></tr>` : html`
              <tr class="skipped"><td class="muted">${it.rowNum}</td><td><span class="chip ${it.type === 'summary' ? 'wait' : ''}">pominięty</span></td>
                <td colspan="8" style="text-decoration:none">${it.reason}: <span class="muted">${it.cells.filter(c => c !== '').slice(0, 6).join(' | ')}</span></td></tr>`)}</tbody>
          </table>
        </div>
      </div>

      <div class="row">
        <div class="segmented" role="radiogroup" aria-label="Tryb importu">
          <label><input type="radio" name="i-mode" value="append" ${imp.mode === 'append' ? raw('checked') : ''}><span>Dodaj (pomiń duplikaty)</span></label>
          <label><input type="radio" name="i-mode" value="replace" ${imp.mode === 'replace' ? raw('checked') : ''}><span>Zastąp wszystkie mecze</span></label>
        </div>
        <span class="spacer"></span>
        ${missingRequired.length ? html`<span class="neg">Wskaż kolumny: ${missingRequired.map(f => f.label).join(', ')}</span>` : ''}
        <button class="btn btn-accent" id="i-go" ${missingRequired.length || !preview.counts.match ? raw('disabled') : ''}>Importuj ${nMatches(preview.counts.match)}</button>
      </div>
    </div>`);

  $('#i-sheet', box)?.addEventListener('change', e => loadSheet(e.target.value));
  $('#i-cancel', box).onclick = () => { imp = null; renderImport(); };
  $$('[data-map]', box).forEach(sel => sel.addEventListener('change', () => {
    imp.mapping[sel.dataset.map] = sel.value === '' ? undefined : +sel.value;
    renderImport();
  }));
  $('#i-defpay', box).onchange = e => { imp.defaultPayment = e.target.value; renderImport(); };
  $$('input[name="i-mode"]', box).forEach(r => r.onchange = () => { imp.mode = r.value; });
  $('#i-go', box).onclick = async () => {
    if (imp.mode === 'replace' && state.matches.length &&
      !await confirmDialog(`Zastąpić ${state.matches.length} istniejących meczów danymi z pliku?`, { title: 'Import', okText: 'Zastąp', danger: true })) return;
    const r = await importMatches(imp.preview.matches, imp.mode);
    toast(`Zaimportowano ${nMatches(r.added)}${r.skipped ? `, pominięto ${r.skipped} duplikatów` : ''}`);
    imp = null;
    location.hash = '#/mecze';
  };
}
