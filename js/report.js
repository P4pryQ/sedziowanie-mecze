// Raport do druku / zapisu jako PDF (okno drukowania przeglądarki → „Zapisz jako PDF”).
import { state, monthSummary } from './store.js';
import {
  computeStats, monthKey, monthLabel, seasonOf, roundKey, groupByMonth, rolesIn, fmtMoney, fmtSignedMoney, fmtKm, fmtNum, fmtDate, fmtDateLong, dayName, todayIso, nMatches,
} from './model.js';
import { html } from './ui.js';

function select({ type, key, from, to }) {
  const s = state.settings;
  switch (type) {
    case 'month': return { title: `Raport miesięczny – ${monthLabel(key)}`, matches: state.matches.filter(m => monthKey(m.date) === key) };
    case 'round': return { title: `Raport rundy – ${key}`, matches: state.matches.filter(m => roundKey(m.date, s) === key) };
    case 'season': return { title: `Raport sezonu ${key}`, matches: state.matches.filter(m => seasonOf(m.date, s) === key) };
    default: return { title: `Raport ${fmtDate(from)} – ${fmtDate(to)}`, matches: state.matches.filter(m => m.date >= from && m.date <= to) };
  }
}

export function buildReport(opts) {
  const { title, matches } = select(opts);
  const st = computeStats(matches);
  const roles = rolesIn(matches).filter(r => st.byRole[r]);
  const month = opts.type === 'month' ? monthSummary(opts.key) : null;
  const months = opts.type !== 'month' ? groupByMonth(matches).reverse() : [];

  return html`
    <article class="report">
      <h1>${title}</h1>
      <div class="meta">
        ${st.count ? `Okres meczów: ${fmtDateLong(st.from)} – ${fmtDateLong(st.to)} · ` : ''}Wygenerowano: ${fmtDateLong(todayIso())}
      </div>

      <div class="kpis">
        <div class="kpi"><div class="l">Liczba meczów</div><div class="v">${st.count}</div></div>
        <div class="kpi"><div class="l">Zarobek netto</div><div class="v">${fmtMoney(st.earnSum)}</div></div>
        <div class="kpi"><div class="l">Przelew</div><div class="v">${fmtMoney(st.transferSum)}</div></div>
        <div class="kpi"><div class="l">Gotówka</div><div class="v">${fmtMoney(st.cashSum)}</div></div>
        <div class="kpi"><div class="l">Suma km</div><div class="v">${fmtKm(st.kmSum)}</div></div>
        <div class="kpi"><div class="l">Średnio km / mecz</div><div class="v">${fmtKm(st.kmAvg)}</div></div>
        <div class="kpi"><div class="l">Średnio / mecz</div><div class="v">${fmtMoney(st.avgPerMatch)}</div></div>
        <div class="kpi"><div class="l">zł / km</div><div class="v">${fmtMoney(st.perKm)}</div></div>
      </div>

      <h2>Role</h2>
      <table>
        <thead><tr><th>Rola</th><th class="num">Mecze</th><th class="num">Zarobek netto</th></tr></thead>
        <tbody>${roles.map(r => {
          const ms = matches.filter(m => (m.role || 'Brak roli') === r);
          return html`<tr><td>${r}</td><td class="num">${ms.length}</td><td class="num">${fmtMoney(ms.reduce((a, m) => a + (m.earnings || 0), 0))}</td></tr>`;
        })}</tbody>
      </table>

      ${month ? html`
        <h2>Rozliczenie przelewu</h2>
        <table>
          <tbody>
            <tr><td>Przelew wyliczony (${nMatches(month.transfers.length)})</td><td class="num">${fmtMoney(st.transferSum)}</td></tr>
            <tr><td>Przelew faktycznie otrzymany</td><td class="num">${month.settlement.received != null ? fmtMoney(month.settlement.received) : '— nie wpisano —'}</td></tr>
            <tr><td><strong>Różnica (otrzymany − wyliczony)</strong></td><td class="num"><strong>${month.diff != null ? fmtSignedMoney(month.diff) : '—'}</strong></td></tr>
            ${month.settlement.note ? html`<tr><td>Notatka</td><td>${month.settlement.note}</td></tr>` : ''}
          </tbody>
        </table>` : ''}

      ${months.length > 1 ? html`
        <h2>Miesiące</h2>
        <table>
          <thead><tr><th>Miesiąc</th><th class="num">Mecze</th><th class="num">km</th><th class="num">Przelew</th><th class="num">Gotówka</th><th class="num">Łącznie</th></tr></thead>
          <tbody>${months.map(g => html`<tr><td>${g.label}</td><td class="num">${g.stats.count}</td><td class="num">${fmtNum(g.stats.kmSum)}</td>
            <td class="num">${fmtMoney(g.stats.transferSum)}</td><td class="num">${fmtMoney(g.stats.cashSum)}</td><td class="num">${fmtMoney(g.stats.earnSum)}</td></tr>`)}</tbody>
        </table>` : ''}

      <h2>Mecze</h2>
      <table>
        <thead><tr><th>Data</th><th>Godz.</th><th>Drużyny</th><th>Rozgrywki</th><th>Rola</th><th class="num">km</th><th class="num">Netto</th><th>Płatność</th>${month ? html`<th>Status</th>` : ''}</tr></thead>
        <tbody>${matches.map(m => html`<tr>
          <td>${fmtDate(m.date)} <span style="color:#777">${dayName(m.date).slice(0, 3)}</span></td><td>${m.time}</td><td>${m.teams}</td><td>${m.competition}</td><td>${m.role}</td>
          <td class="num">${m.distanceKm != null ? fmtNum(m.distanceKm) : ''}</td><td class="num">${m.earnings != null ? fmtMoney(m.earnings) : ''}</td>
          <td>${m.payment}</td>${month ? html`<td>${m.payment === 'Przelew' ? `${m.checked ? '☑' : '☐'} ${m.transferStatus || ''}` : ''}</td>` : ''}</tr>`)}</tbody>
        <tfoot><tr><td colspan="5">Razem</td><td class="num">${fmtNum(st.kmSum)}</td><td class="num">${fmtMoney(st.earnSum)}</td><td></td>${month ? html`<td></td>` : ''}</tr></tfoot>
      </table>
      <div class="foot">Sędziowanie – mecze · raport wygenerowany lokalnie w przeglądarce</div>
    </article>`;
}

export function printReport(opts) {
  const root = document.getElementById('print-root');
  root.innerHTML = String(buildReport(opts));
  const prevTitle = document.title;
  // Tytuł dokumentu staje się domyślną nazwą pliku PDF.
  document.title = select(opts).title.replace(/[\\/:*?"<>|]/g, '-');
  const restore = () => { document.title = prevTitle; window.removeEventListener('afterprint', restore); };
  window.addEventListener('afterprint', restore);
  setTimeout(() => window.print(), 50);
}
