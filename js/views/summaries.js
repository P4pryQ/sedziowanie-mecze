// Widok: podsumowania – miesiące, rundy, sezony.
import { state } from '../store.js';
import {
  groupByMonth, groupByRound, groupBySeason, seasonOf, rolesIn, computeStats, fmtMoney, fmtKm, fmtNum, fmtDate, monthLabel, MONTH_NAMES, nMatches, plural,
} from '../model.js';
import { html, raw, $, $$, showTooltip, hideTooltip } from '../ui.js';
import { printReport } from '../report.js';
import { setFilter } from './matches.js';

export const title = 'Podsumowania';
const view = { mode: 'month', season: null };
let root = null;

export function render(el) {
  root = el;
  el.innerHTML = `<div class="view" id="p-view"></div>`;
  update();
}

function seasonsList() {
  return [...new Set(state.matches.map(m => seasonOf(m.date, state.settings)))].sort().reverse();
}

export function update() {
  if (!root || !root.isConnected) return;
  const s = state.settings;
  const seasons = seasonsList();
  if (view.season === null || (view.season && !seasons.includes(view.season))) view.season = seasons[0] || '';
  const scope = view.season && view.mode !== 'season'
    ? state.matches.filter(m => seasonOf(m.date, s) === view.season)
    : state.matches;
  const groups = view.mode === 'month' ? groupByMonth(scope)
    : view.mode === 'round' ? groupByRound(scope, s)
    : groupBySeason(scope, s);
  const roles = rolesIn(scope).filter(r => scope.some(m => (m.role || 'Brak roli') === r) || ['Główny', 'Asystent', 'Główny (2)'].includes(r));
  const total = computeStats(scope);
  const scopeLabel = view.mode === 'season' || !view.season ? 'Wszystkie sezony' : `Sezon ${view.season}`;

  $('#p-view', root).innerHTML = String(html`
    <div class="toolbar">
      <div class="segmented" role="tablist" aria-label="Rodzaj podsumowania">
        ${[['month', 'Miesiące'], ['round', 'Rundy'], ['season', 'Sezony']].map(([k, l]) =>
          html`<button role="tab" aria-selected="${k === view.mode}" class="${k === view.mode ? 'on' : ''}" data-mode="${k}">${l}</button>`)}
      </div>
      ${view.mode !== 'season' ? html`<select id="p-season" aria-label="Sezon">
        ${seasons.map(x => html`<option value="${x}" ${x === view.season ? raw('selected') : ''}>Sezon ${x}</option>`)}
        <option value="" ${!view.season ? raw('selected') : ''}>Wszystkie sezony</option>
      </select>` : ''}
      <span class="grow"></span>
      ${view.mode !== 'season' && view.season ? html`<button class="btn" id="p-print-season"><svg viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/></svg>Raport sezonu (PDF)</button>` : ''}
    </div>

    <div class="tiles">
      <div class="tile hero"><div class="label">Zarobek netto · ${scopeLabel}</div><div class="value">${fmtMoney(total.earnSum)}</div>
        <div class="sub">przelew ${fmtMoney(total.transferSum)} · gotówka ${fmtMoney(total.cashSum)}</div></div>
      <div class="tile"><div class="label">Mecze</div><div class="value">${total.count}</div>
        <div class="sub">${roles.map(r => `${r}: ${total.byRole[r] || 0}`).join(' · ')}</div></div>
      <div class="tile"><div class="label">Dystans</div><div class="value">${fmtKm(total.kmSum)}</div><div class="sub">śr. ${fmtKm(total.kmAvg)} / mecz</div></div>
      <div class="tile"><div class="label">Średnia stawka</div><div class="value">${fmtMoney(total.avgPerMatch)}</div><div class="sub">${fmtMoney(total.perKm)} / km</div></div>
    </div>

    ${view.mode === 'month' && groups.length > 1 ? html`
      <div class="card">
        <div class="card-head"><h3>Zarobek netto w miesiącach</h3><span class="muted">${scopeLabel}</span></div>
        <div id="p-chart"></div>
      </div>` : ''}

    <div class="group-cards hide-desktop" id="p-cards">
      ${groups.length ? groups.map(g => html`
        <button class="group-card" data-key="${g.key}">
          <span class="gc-head"><strong>${g.label}</strong><strong class="num">${fmtMoney(g.stats.earnSum)}</strong></span>
          <span class="gc-sub">${fmtDate(g.stats.from)} – ${fmtDate(g.stats.to)}</span>
          <span class="gc-grid">
            <span><b>${g.stats.count}</b> ${plural(g.stats.count, 'mecz', 'mecze', 'meczów')}</span>
            <span>${roles.filter(r => g.stats.byRole[r]).map(r => `${r}: ${g.stats.byRole[r]}`).join(' · ')}</span>
            <span><b>${fmtNum(g.stats.kmSum)}</b> km · śr. ${fmtNum(Math.round(g.stats.kmAvg * 10) / 10)}</span>
            <span>śr. ${fmtMoney(g.stats.avgPerMatch)} · ${fmtMoney(g.stats.perKm)}/km</span>
            <span>Przelew ${fmtMoney(g.stats.transferSum)}</span>
            <span>Gotówka ${fmtMoney(g.stats.cashSum)}</span>
          </span>
        </button>`) : html`<div class="empty">Brak danych do podsumowania.</div>`}
    </div>

    <div class="card flush hide-mobile">
      <div class="table-wrap">
        <table class="grid" id="p-table">
          <thead><tr>
            <th>${view.mode === 'month' ? 'Miesiąc' : view.mode === 'round' ? 'Runda' : 'Sezon'}</th>
            <th class="num">Mecze</th>
            ${roles.map(r => html`<th class="num">${r}</th>`)}
            <th class="num">Suma km</th><th class="num">Śr. km</th>
            <th class="num">Netto</th><th class="num">Śr./mecz</th><th class="num">zł/km</th>
            <th class="num">Przelew</th><th class="num">Gotówka</th>
            <th class="hide-mobile"></th>
          </tr></thead>
          <tbody>
            ${groups.length ? groups.map(g => html`
              <tr class="clickable" data-key="${g.key}" title="Pokaż mecze">
                <td class="nowrap"><strong>${g.label}</strong><div class="muted" style="font-size:11px">${fmtDate(g.stats.from)} – ${fmtDate(g.stats.to)}</div></td>
                <td class="num">${g.stats.count}</td>
                ${roles.map(r => html`<td class="num">${g.stats.byRole[r] || ''}</td>`)}
                <td class="num">${fmtNum(g.stats.kmSum)}</td>
                <td class="num">${fmtNum(Math.round(g.stats.kmAvg * 10) / 10)}</td>
                <td class="num"><strong>${fmtMoney(g.stats.earnSum)}</strong></td>
                <td class="num">${fmtMoney(g.stats.avgPerMatch)}</td>
                <td class="num">${fmtMoney(g.stats.perKm)}</td>
                <td class="num">${fmtMoney(g.stats.transferSum)}</td>
                <td class="num">${fmtMoney(g.stats.cashSum)}</td>
                <td class="hide-mobile"><button class="btn btn-sm" data-print="${g.key}" title="Raport PDF">PDF</button></td>
              </tr>`) : html`<tr><td colspan="${11 + roles.length}"><div class="empty">Brak danych do podsumowania.</div></td></tr>`}
          </tbody>
          ${groups.length > 1 ? html`<tfoot><tr>
            <td>Razem</td><td class="num">${total.count}</td>
            ${roles.map(r => html`<td class="num">${total.byRole[r] || ''}</td>`)}
            <td class="num">${fmtNum(total.kmSum)}</td><td class="num">${fmtNum(Math.round(total.kmAvg * 10) / 10)}</td>
            <td class="num">${fmtMoney(total.earnSum)}</td><td class="num">${fmtMoney(total.avgPerMatch)}</td><td class="num">${fmtMoney(total.perKm)}</td>
            <td class="num">${fmtMoney(total.transferSum)}</td><td class="num">${fmtMoney(total.cashSum)}</td><td class="hide-mobile"></td>
          </tr></tfoot>` : ''}
        </table>
      </div>
    </div>
    <p class="muted" style="margin:0;font-size:12px">Granice: sezon od ${s.seasonStart.split('-').reverse().join('.')}, runda wiosenna od ${s.springStart.split('-').reverse().join('.')} – zmienisz to w Ustawieniach. Średnie km liczone z meczów z wpisanym dystansem; zł/km = zarobek z tych meczów ÷ suma km.</p>
  `);

  $$('[data-mode]', root).forEach(b => b.onclick = () => { view.mode = b.dataset.mode; update(); });
  $('#p-season', root)?.addEventListener('change', e => { view.season = e.target.value; update(); });
  $('#p-print-season', root)?.addEventListener('click', () => printReport({ type: 'season', key: view.season }));
  $('#p-cards', root).addEventListener('click', e => {
    const c = e.target.closest('[data-key]');
    if (c) goToMatches(c.dataset.key);
  });
  $('#p-table', root).addEventListener('click', e => {
    const pb = e.target.closest('[data-print]');
    if (pb) { e.stopPropagation(); printReport({ type: view.mode, key: pb.dataset.print }); return; }
    const tr = e.target.closest('tr[data-key]');
    if (tr) goToMatches(tr.dataset.key);
  });
  const chartBox = $('#p-chart', root);
  if (chartBox) {
    const series = [...groups].reverse();
    const draw = () => { chartBox.innerHTML = barChart(series, chartBox.clientWidth || 760); bindChart(); };
    draw();
    chartResize = draw;
  } else chartResize = null;
}

let chartResize = null;
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (chartResize && root?.isConnected) chartResize(); }, 150);
});

function goToMatches(k) {
  const s = state.settings;
  if (view.mode === 'month') setFilter({ month: k, season: seasonOf(`${k}-15`, s) });
  else if (view.mode === 'season') setFilter({ season: k });
  else setFilter({ season: k.slice(0, 9) });
  location.hash = '#/mecze';
}

/** Prosty wykres słupkowy (jedna seria – bez legendy), z podpowiedzią po najechaniu. */
function barChart(groups, width) {
  const W = Math.max(280, Math.round(width)), H = W < 500 ? 180 : 220, padL = 52, padR = 8, padT = 12, padB = 28;
  const max = Math.max(...groups.map(g => g.stats.earnSum), 1);
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const iw = W - padL - padR, ih = H - padT - padB;
  const bw = iw / groups.length;
  const barW = Math.max(4, Math.min(36, bw - 2)); // co najmniej 2px przerwy
  const y = v => padT + ih - (v / top) * ih;
  let out = '';
  for (let v = 0; v <= top + 0.001; v += step) {
    out += `<line class="${v === 0 ? 'axis' : 'grid-line'}" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/>`;
    out += `<text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${fmtNum(v)}</text>`;
  }
  const labelEvery = Math.ceil(groups.length / Math.max(3, Math.floor(iw / 48)));
  groups.forEach((g, i) => {
    const cx = padL + bw * i + bw / 2;
    const v = g.stats.earnSum;
    const h = Math.max(0, y(0) - y(v));
    const r = Math.min(4, barW / 2, h);
    const x0 = cx - barW / 2, yTop = y(v);
    // Słupek zaokrąglony tylko od góry, oparty o oś.
    const path = h > 0 ? `M${x0},${y(0)} V${yTop + r} Q${x0},${yTop} ${x0 + r},${yTop} H${x0 + barW - r} Q${x0 + barW},${yTop} ${x0 + barW},${yTop + r} V${y(0)} Z` : '';
    const [yy, mm] = g.key.split('-');
    const tip = `<strong>${monthLabel(g.key)}</strong><br>${fmtMoney(v)} · ${nMatches(g.stats.count)}`;
    out += `<g data-tip="${tip.replace(/"/g, '&quot;')}">
      <rect class="bar-hit" x="${padL + bw * i}" y="${padT}" width="${bw}" height="${ih}"/>
      ${path ? `<path class="bar" d="${path}"/>` : ''}
    </g>`;
    if (i % labelEvery === 0) out += `<text x="${cx}" y="${H - 10}" text-anchor="middle">${MONTH_NAMES[+mm - 1].slice(0, 3)}${mm === '01' || i === 0 ? ` ’${yy.slice(2)}` : ''}</text>`;
  });
  return `<svg class="bar-chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wykres zarobku netto w kolejnych miesiącach; dane w tabeli poniżej">${out}</svg>`;
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function bindChart() {
  $$('.bar-chart g[data-tip]', root).forEach(g => {
    g.addEventListener('pointermove', e => showTooltip(g.dataset.tip, e.clientX, e.clientY));
    g.addEventListener('pointerleave', hideTooltip);
  });
}

export function onKey(e) {
  const map = { m: 'month', r: 'round', s: 'season' };
  const k = map[e.key.toLowerCase()];
  if (k && !e.ctrlKey && !e.altKey) { view.mode = k; update(); return true; }
  return false;
}
