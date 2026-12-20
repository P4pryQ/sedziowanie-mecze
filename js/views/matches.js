// Widok: lista meczów (gęsta tabela na desktopie, karty na Androidzie).
import { state, deleteMatches, restoreMatches, updateManyFields } from '../store.js';
import {
  seasonOf, monthKey, monthLabel, dayName, fmtDate, fmtMoney, fmtKm, fmtNum, computeStats, rolesIn, PAYMENTS, TRANSFER_STATUSES, nMatches,
} from '../model.js';
import { phoneLayout, html, raw, $, $$, toast, debounce, confirmDialog } from '../ui.js';
import { openMatchForm } from './matchForm.js';

const view = {
  q: '', season: '', month: '', role: '', payment: '', status: '',
  sort: 'date', dir: -1,
  selected: new Set(),
  cursor: -1,
};
let root = null;
let visible = [];

const COLUMNS = [
  { key: 'date', label: 'Data', cls: 'nowrap' },
  { key: 'day', label: 'Dzień', cls: 'nowrap', noSort: true },
  { key: 'time', label: 'Godz.', cls: 'nowrap' },
  { key: 'teams', label: 'Drużyny', cls: 'teams' },
  { key: 'competition', label: 'Rozgrywki / Liga' },
  { key: 'rank', label: 'Ranga' },
  { key: 'role', label: 'Rola', cls: 'nowrap' },
  { key: 'distanceKm', label: 'km', cls: 'num' },
  { key: 'earnings', label: 'Netto', cls: 'num' },
  { key: 'payment', label: 'Płatność' },
  { key: 'transferStatus', label: 'Przelew' },
];

export const title = 'Mecze';

export function paymentChip(p) {
  const cls = p === 'Przelew' ? 'transfer' : p === 'Gotówka' ? 'cash' : '';
  return html`<span class="chip ${cls}">${p}</span>`;
}
export function statusChip(s) {
  if (!s) return '';
  const cls = s === 'Zgodny' ? 'ok' : s === 'Niezgodny' ? 'bad' : 'wait';
  const icon = s === 'Zgodny' ? '✓' : s === 'Niezgodny' ? '✕' : '○';
  return html`<span class="chip ${cls}">${icon} ${s}</span>`;
}

function filtered() {
  const s = state.settings;
  const q = view.q.trim().toLowerCase();
  let list = state.matches.filter(m =>
    (!view.season || seasonOf(m.date, s) === view.season) &&
    (!view.month || monthKey(m.date) === view.month) &&
    (!view.role || (m.role || 'Brak roli') === view.role) &&
    (!view.payment || m.payment === view.payment) &&
    (!view.status || m.transferStatus === view.status) &&
    (!q || [m.teams, m.competition, m.rank, m.role, m.notes, fmtDate(m.date)].join(' ').toLowerCase().includes(q)));
  const k = view.sort, dir = view.dir;
  list = [...list].sort((a, b) => {
    let r;
    if (k === 'date') r = a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '');
    else if (k === 'distanceKm' || k === 'earnings') r = (a[k] ?? -1) - (b[k] ?? -1);
    else r = String(a[k] ?? '').localeCompare(String(b[k] ?? ''), 'pl');
    return r * dir || a.date.localeCompare(b.date) * -1;
  });
  return list;
}

function options(values, current, allLabel, labelFn = v => v) {
  return html`<option value="">${allLabel}</option>${values.map(v => html`<option value="${v}" ${v === current ? raw('selected') : ''}>${labelFn(v)}</option>`)}`;
}

export function render(el) {
  root = el;
  view.selected.clear();
  view.cursor = -1;
  el.innerHTML = String(html`
    <div class="view">
      <div class="toolbar">
        <div class="search-row">
          <input type="search" id="m-q" placeholder="Szukaj drużyny, ligi…" value="${view.q}" aria-label="Szukaj" enterkeyhint="search">
          <button class="btn hide-desktop" id="m-filter-toggle" aria-expanded="false" aria-controls="m-filters">
            <svg viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4"/></svg><span>Filtry</span><span class="badge" id="m-filter-count" hidden></span>
          </button>
        </div>
        <div class="filters" id="m-filters">
          <select id="m-season" aria-label="Sezon"></select>
          <select id="m-month" aria-label="Miesiąc"></select>
          <select id="m-role" aria-label="Rola"></select>
          <select id="m-payment" aria-label="Płatność"></select>
          <select id="m-status" aria-label="Status przelewu"></select>
          <button class="btn btn-sm hide-desktop" id="m-filter-clear">Wyczyść filtry</button>
        </div>
        <span class="grow hide-mobile"></span>
        <button class="btn btn-accent hide-mobile" id="m-add" title="Dodaj mecz (N)">
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Dodaj mecz <kbd>N</kbd>
        </button>
      </div>
      <div class="tiles tiles-strip" id="m-tiles"></div>
      <div class="card flush matches-table">
        <div class="toolbar" id="m-bulk" hidden style="padding:8px 12px;border-bottom:1px solid var(--border)">
          <strong id="m-bulk-count"></strong>
          <span class="spacer"></span>
          <span class="muted">Ustaw płatność:</span>
          ${PAYMENTS.map(p => html`<button class="btn btn-sm" data-bulk-pay="${p}">${p}</button>`)}
          <button class="btn btn-sm btn-danger" id="m-bulk-del">Usuń zaznaczone <kbd>Del</kbd></button>
        </div>
        <div class="table-wrap" style="max-height: calc(100dvh - 300px)">
          <table class="grid" id="m-table"></table>
        </div>
      </div>
      <div class="match-cards" id="m-cards"></div>
    </div>`);

  const q = $('#m-q', el);
  q.addEventListener('input', debounce(() => { view.q = q.value; update(); }, 120));
  for (const [id, key] of [['m-season', 'season'], ['m-month', 'month'], ['m-role', 'role'], ['m-payment', 'payment'], ['m-status', 'status']]) {
    $('#' + id, el).addEventListener('change', e => {
      view[key] = e.target.value;
      if (key === 'season') view.month = '';
      update();
    });
  }
  $('#m-add', el).addEventListener('click', () => openMatchForm());
  const toggle = $('#m-filter-toggle', el);
  toggle.addEventListener('click', () => {
    const open = $('#m-filters', el).classList.toggle('open');
    toggle.setAttribute('aria-expanded', open);
  });
  $('#m-filter-clear', el).addEventListener('click', () => {
    Object.assign(view, { season: '', month: '', role: '', payment: '', status: '' });
    update();
  });
  $$('[data-bulk-pay]', el).forEach(b => b.addEventListener('click', async () => {
    const p = b.dataset.bulkPay;
    await updateManyFields([...view.selected], { payment: p, transferStatus: p === 'Przelew' ? 'Oczekuje' : null, checked: false });
    toast(`Zmieniono płatność (${nMatches(view.selected.size)}) na „${p}”`);
  }));
  $('#m-bulk-del', el).addEventListener('click', deleteSelected);

  const table = $('#m-table', el);
  table.addEventListener('click', e => {
    const th = e.target.closest('th[data-sort]');
    if (th) {
      const k = th.dataset.sort;
      if (view.sort === k) view.dir *= -1; else { view.sort = k; view.dir = k === 'date' ? -1 : 1; }
      update();
      return;
    }
    if (e.target.matches('input[data-all]')) {
      if (e.target.checked) visible.forEach(m => view.selected.add(m.id)); else view.selected.clear();
      update();
      return;
    }
    const cb = e.target.closest('input[data-sel]');
    if (cb) {
      if (cb.checked) view.selected.add(cb.dataset.sel); else view.selected.delete(cb.dataset.sel);
      updateBulk();
      cb.closest('tr').classList.toggle('selected', cb.checked);
      return;
    }
    const tr = e.target.closest('tr[data-id]');
    if (tr) edit(tr.dataset.id);
  });
  $('#m-cards', el).addEventListener('click', e => {
    const c = e.target.closest('[data-id]');
    if (c) edit(c.dataset.id);
  });
  update();
}

function edit(id) {
  const m = state.matches.find(x => x.id === id);
  if (m) openMatchForm(m);
}

async function deleteSelected() {
  const ids = [...view.selected];
  if (!ids.length) return;
  if (!await confirmDialog(`Usunąć ${ids.length} zaznaczonych meczów?`, { title: 'Usuwanie meczów', okText: 'Usuń', danger: true })) return;
  const removed = await deleteMatches(ids);
  view.selected.clear();
  toast(`Usunięto ${nMatches(removed.length)}`, { action: 'Cofnij', onAction: () => restoreMatches(removed) });
}

function updateBulk() {
  const bar = $('#m-bulk', root);
  // Usuń z zaznaczenia mecze, które zniknęły.
  const ids = new Set(state.matches.map(m => m.id));
  [...view.selected].forEach(id => { if (!ids.has(id)) view.selected.delete(id); });
  bar.hidden = view.selected.size === 0;
  $('#m-bulk-count', root).textContent = `Zaznaczono: ${view.selected.size}`;
}

export function update() {
  if (!root || !root.isConnected) return;
  const s = state.settings;
  const seasons = [...new Set(state.matches.map(m => seasonOf(m.date, s)))].sort().reverse();
  const inSeason = view.season ? state.matches.filter(m => seasonOf(m.date, s) === view.season) : state.matches;
  const months = [...new Set(inSeason.map(m => monthKey(m.date)))].sort().reverse();
  if (view.season && !seasons.includes(view.season)) view.season = '';
  if (view.month && !months.includes(view.month)) view.month = '';
  $('#m-season', root).innerHTML = String(options(seasons, view.season, 'Wszystkie sezony', v => `Sezon ${v}`));
  $('#m-month', root).innerHTML = String(options(months, view.month, 'Wszystkie miesiące', monthLabel));
  $('#m-role', root).innerHTML = String(options(rolesIn(state.matches).filter(r => state.matches.some(m => (m.role || 'Brak roli') === r)), view.role, 'Wszystkie role'));
  $('#m-payment', root).innerHTML = String(options(PAYMENTS, view.payment, 'Każda płatność'));
  $('#m-status', root).innerHTML = String(options(TRANSFER_STATUSES, view.status, 'Każdy status'));

  const active = ['season', 'month', 'role', 'payment', 'status'].filter(k => view[k]).length;
  const badge = $('#m-filter-count', root);
  badge.hidden = !active;
  badge.textContent = active;

  visible = filtered();
  const st = computeStats(visible);
  $('#m-tiles', root).innerHTML = String(html`
    <div class="tile"><div class="label">Mecze</div><div class="value">${st.count}</div>
      <div class="sub">${Object.entries(st.byRole).map(([r, n]) => `${r}: ${n}`).join(' · ') || '—'}</div></div>
    <div class="tile"><div class="label">Zarobek netto</div><div class="value">${fmtMoney(st.earnSum)}</div>
      <div class="sub">śr. ${fmtMoney(st.avgPerMatch)} / mecz</div></div>
    <div class="tile"><div class="label">Przelew / gotówka</div><div class="value" style="font-size:16px;margin-top:6px">${fmtMoney(st.transferSum)}<span class="muted"> / </span>${fmtMoney(st.cashSum)}</div>
      <div class="sub">${st.undefCount ? `nieokreślone: ${fmtMoney(st.undefSum)}` : `${st.transferCount} przelewowych · ${st.cashCount} gotówkowych`}</div></div>
    <div class="tile"><div class="label">Dystans</div><div class="value">${fmtKm(st.kmSum)}</div>
      <div class="sub">śr. ${fmtKm(st.kmAvg)} / mecz</div></div>`);

  // Budujemy tylko widoczny wariant: tabela (komputer) albo karty (telefon) – połowa węzłów DOM.
  if (phoneLayout.matches) { renderCards(); $('#m-table', root).innerHTML = ''; }
  else { renderTable(); $('#m-cards', root).innerHTML = ''; }
  updateBulk();
}

function renderTable() {
  const allChecked = visible.length > 0 && visible.every(m => view.selected.has(m.id));
  const arrow = k => view.sort === k ? html`<span class="arrow">${view.dir > 0 ? '▲' : '▼'}</span>` : '';
  const head = html`<thead><tr>
    <th style="width:32px"><input type="checkbox" data-all aria-label="Zaznacz wszystkie" ${allChecked ? raw('checked') : ''}></th>
    ${COLUMNS.map(c => c.noSort ? html`<th class="${c.cls || ''}">${c.label}</th>` :
      html`<th class="sortable ${c.cls || ''}" data-sort="${c.key}">${c.label}${arrow(c.key)}</th>`)}
  </tr></thead>`;
  const body = visible.length ? visible.map((m, i) => html`
    <tr data-id="${m.id}" class="clickable ${view.selected.has(m.id) ? 'selected' : ''} ${i === view.cursor ? 'cursor' : ''}" tabindex="-1">
      <td><input type="checkbox" data-sel="${m.id}" aria-label="Zaznacz" ${view.selected.has(m.id) ? raw('checked') : ''}></td>
      <td class="nowrap">${fmtDate(m.date)}</td>
      <td class="nowrap muted">${dayName(m.date)}</td>
      <td class="nowrap">${m.time}</td>
      <td class="teams" title="${m.teams}">${m.teams}</td>
      <td>${m.competition}</td>
      <td>${m.rank}</td>
      <td class="nowrap">${m.role}</td>
      <td class="num">${m.distanceKm != null ? fmtNum(m.distanceKm) : ''}</td>
      <td class="num">${m.earnings != null ? fmtMoney(m.earnings) : ''}</td>
      <td>${paymentChip(m.payment)}</td>
      <td>${statusChip(m.transferStatus)}</td>
    </tr>`) : html`<tr><td colspan="${COLUMNS.length + 1}"><div class="empty">${state.matches.length ? 'Brak meczów dla wybranych filtrów.' : raw('Brak meczów. Dodaj pierwszy mecz (<kbd>N</kbd>) albo zaimportuj arkusz w zakładce <a href="#/dane">Dane</a>.')}</div></td></tr>`;
  $('#m-table', root).innerHTML = String(html`${head}<tbody>${body}</tbody>`);
}

function renderCards() {
  const box = $('#m-cards', root);
  if (!visible.length) {
    box.innerHTML = String(html`<div class="empty">${state.matches.length ? 'Brak meczów dla wybranych filtrów.' : raw('Brak meczów.<br>Dotknij <b>+</b>, aby dodać mecz, lub zaimportuj arkusz w zakładce <a href="#/dane">Dane</a>.')}</div>`);
    return;
  }
  const out = [];
  let lastMonth = null;
  const perMonth = new Map();
  for (const x of visible) {
    const k = monthKey(x.date), a = perMonth.get(k) || { n: 0, sum: 0 };
    a.n++; a.sum += x.earnings || 0; perMonth.set(k, a);
  }
  // Karty zawsze grupujemy po miesiącach (w kolejności bieżącego sortowania po dacie).
  for (const m of visible) {
    const mk = monthKey(m.date);
    if (view.sort === 'date' && mk !== lastMonth) {
      const pm = perMonth.get(mk);
      out.push(html`<div class="month-header"><span>${monthLabel(mk)}</span><span>${pm.n} · ${fmtMoney(pm.sum)}</span></div>`);
      lastMonth = mk;
    }
    out.push(html`
      <button class="match-card" data-id="${m.id}">
        <span class="mc-teams">${m.teams || '—'}</span>
        <span class="mc-money">${m.earnings != null ? fmtMoney(m.earnings) : ''}</span>
        <span class="mc-meta">${fmtDate(m.date)} · ${dayName(m.date)}${m.time ? ` · ${m.time}` : ''}</span>
        <span class="mc-right">${paymentChip(m.payment)}</span>
        <span class="mc-meta">${[m.role, m.competition, m.distanceKm != null ? fmtKm(m.distanceKm) : ''].filter(Boolean).join(' · ')}</span>
        <span class="mc-right">${statusChip(m.transferStatus)}</span>
      </button>`);
  }
  box.innerHTML = String(html`${out}`);
}

function moveCursor(delta) {
  if (!visible.length) return;
  view.cursor = Math.max(0, Math.min(visible.length - 1, view.cursor + delta));
  const rows = $$('#m-table tbody tr[data-id]', root);
  rows.forEach((r, i) => r.classList.toggle('cursor', i === view.cursor));
  const row = rows[view.cursor];
  row?.scrollIntoView({ block: 'nearest' });
  row?.focus({ preventScroll: true });
}

/** Skróty klawiszowe widoku (wywoływane z app.js, gdy fokus nie jest w polu). */
export function onKey(e) {
  if (e.key === '/') { e.preventDefault(); $('#m-q', root)?.focus(); return true; }
  if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); moveCursor(1); return true; }
  if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); moveCursor(-1); return true; }
  if (e.key === 'Enter' && view.cursor >= 0 && visible[view.cursor]) { e.preventDefault(); edit(visible[view.cursor].id); return true; }
  if (e.key === ' ' && view.cursor >= 0 && visible[view.cursor]) {
    e.preventDefault();
    const id = visible[view.cursor].id;
    if (view.selected.has(id)) view.selected.delete(id); else view.selected.add(id);
    const c = view.cursor; update(); view.cursor = c; moveCursor(0);
    return true;
  }
  if ((e.key === 'Delete') && view.selected.size) { e.preventDefault(); deleteSelected(); return true; }
  if ((e.key === 'Delete') && view.cursor >= 0 && visible[view.cursor]) {
    e.preventDefault(); view.selected.add(visible[view.cursor].id); deleteSelected(); return true;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
    e.preventDefault(); visible.forEach(m => view.selected.add(m.id)); update(); return true;
  }
  if (e.key === 'Escape' && view.selected.size) { view.selected.clear(); update(); return true; }
  return false;
}

/** Ustawia filtr z zewnątrz (np. z podsumowań). */
export function setFilter(f) { Object.assign(view, { q: '', season: '', month: '', role: '', payment: '', status: '' }, f); }
