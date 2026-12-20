// Widok: rozliczenia miesięczne i weryfikacja przelewów.
import { state, saveSettlement, updateMatchFields, updateManyFields, monthSummary } from '../store.js';
import {
  monthKey, monthLabel, shiftMonth, fmtDate, fmtMoney, fmtSignedMoney, dayName, parseNum, round2, todayIso, TRANSFER_STATUSES, nMatches,
} from '../model.js';
import { html, raw, $, $$, toast, debounce } from '../ui.js';
import { printReport } from '../report.js';

export const title = 'Rozliczenia';
let root = null;
let month = null;

function defaultMonth() {
  // Najnowszy miesiąc z meczami, w którym jest coś do sprawdzenia; inaczej najnowszy z meczami; inaczej bieżący.
  const pending = state.matches.filter(m => m.payment === 'Przelew' && m.transferStatus === 'Oczekuje');
  if (pending.length) return monthKey(pending[pending.length - 1].date);
  if (state.matches.length) return monthKey(state.matches[state.matches.length - 1].date);
  return todayIso().slice(0, 7);
}

function verdict(sum) {
  if (sum.settlement.received == null) {
    if (!sum.transfers.length) return { cls: '', text: 'Brak przelewów' };
    return { cls: 'wait', text: 'Do sprawdzenia' };
  }
  if (Math.abs(sum.diff) < 0.01) return { cls: 'ok', text: '✓ Zgodny' };
  return { cls: 'bad', text: sum.diff > 0 ? '✕ Nadpłata' : '✕ Niedopłata' };
}

export function render(el, params = {}) {
  root = el;
  if (params.m && /^\d{4}-\d{2}$/.test(params.m)) month = params.m;
  if (!month) month = defaultMonth();
  el.innerHTML = `<div class="view" id="s-view"></div>`;
  update();
}

export function update() {
  if (!root || !root.isConnected) return;
  const sum = monthSummary(month);
  const st = sum.stats;
  const v = verdict(sum);
  const months = [...new Set([...state.matches.map(m => monthKey(m.date)), month])].sort().reverse();
  const checkedSum = round2(sum.transfers.filter(m => m.checked).reduce((a, m) => a + (m.earnings || 0), 0));
  const checkedCount = sum.transfers.filter(m => m.checked).length;
  const undef = sum.matches.filter(m => m.payment === 'Nieokreślone');

  $('#s-view', root).innerHTML = String(html`
    <div class="toolbar">
      <button class="btn" id="s-prev" title="Poprzedni miesiąc (←)" aria-label="Poprzedni miesiąc">‹</button>
      <select id="s-month" aria-label="Miesiąc">${months.map(k => html`<option value="${k}" ${k === month ? raw('selected') : ''}>${monthLabel(k)}</option>`)}</select>
      <button class="btn" id="s-next" title="Następny miesiąc (→)" aria-label="Następny miesiąc">›</button>
      <span class="grow"></span>
      <button class="btn" id="s-print"><svg viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/></svg>Raport miesiąca (PDF)</button>
    </div>

    <div class="tiles">
      <div class="tile accent"><div class="label">Przelew (wyliczony)</div><div class="value">${fmtMoney(st.transferSum)}</div><div class="sub">${nMatches(st.transferCount)}</div></div>
      <div class="tile"><div class="label">Gotówka</div><div class="value">${fmtMoney(st.cashSum)}</div><div class="sub">${nMatches(st.cashCount)}</div></div>
      ${st.undefCount ? html`<div class="tile"><div class="label">Nieokreślone</div><div class="value">${fmtMoney(st.undefSum)}</div><div class="sub">${nMatches(st.undefCount)}</div></div>` : ''}
      <div class="tile"><div class="label">Łącznie</div><div class="value">${fmtMoney(st.earnSum)}</div><div class="sub">${nMatches(st.count)}</div></div>
    </div>

    <div class="settle-grid">
      <div class="card flush">
        <div class="card-head">
          <h3>Mecze przelewowe – ${monthLabel(month)}</h3>
          <div class="row">
            <span class="muted">Odhaczono ${checkedCount}/${sum.transfers.length} · ${fmtMoney(checkedSum)}</span>
            ${sum.transfers.length ? html`<button class="btn btn-sm" id="s-all-ok">Wszystkie zgodne</button>` : ''}
          </div>
        </div>
        <div class="check-list" style="margin-top:12px">
          ${sum.transfers.length ? sum.transfers.map(m => html`
            <div class="check-item ${m.checked ? 'done' : ''}">
              <input type="checkbox" id="chk-${m.id}" data-check="${m.id}" ${m.checked ? raw('checked') : ''}>
              <label class="ci-main" for="chk-${m.id}">
                <span class="ci-title">${m.teams}</span>
                <span class="ci-sub">${fmtDate(m.date)} (${dayName(m.date)}) · ${m.role}${m.competition ? ` · ${m.competition}` : ''}</span>
              </label>
              <strong class="num">${fmtMoney(m.earnings)}</strong>
              <select class="ci-status" data-status="${m.id}" aria-label="Status przelewu">
                ${TRANSFER_STATUSES.map(s => html`<option ${s === m.transferStatus ? raw('selected') : ''}>${s}</option>`)}
              </select>
            </div>`) : html`<div class="empty">Brak meczów z płatnością przelewem w tym miesiącu.</div>`}
        </div>
        ${undef.length ? html`
          <div style="padding:12px 16px;border-top:1px solid var(--border)">
            <div class="muted" style="margin-bottom:8px">Mecze z nieokreśloną płatnością (${undef.length}) – nie są liczone do przelewu:</div>
            ${undef.map(m => html`
              <div class="undef-row">
                <span class="undef-txt"><span class="muted">${fmtDate(m.date)}</span> ${m.teams} · <strong>${fmtMoney(m.earnings)}</strong></span>
                <span class="row undef-btns" style="gap:6px;flex-wrap:nowrap">
                  <button class="btn btn-sm" data-setpay="Przelew" data-id="${m.id}">Przelew</button>
                  <button class="btn btn-sm" data-setpay="Gotówka" data-id="${m.id}">Gotówka</button>
                </span>
              </div>`)}
          </div>` : ''}
      </div>

      <div class="card stack">
        <h3>Weryfikacja przelewu</h3>
        <div class="field">
          <label for="s-received">Faktycznie otrzymany przelew (zł)</label>
          <input id="s-received" type="number" inputmode="decimal" step="0.01" placeholder="np. ${st.transferSum}" value="${sum.settlement.received ?? ''}">
        </div>
        <div class="diff-box ${v.cls === 'ok' ? 'ok' : v.cls === 'bad' ? 'bad' : ''}">
          <div class="label">Różnica (otrzymany − wyliczony)</div>
          <div class="value" id="s-diff">${sum.diff != null ? fmtSignedMoney(sum.diff) : '—'}</div>
          <div class="sub">${v.text}</div>
        </div>
        <div class="field">
          <label for="s-note">Notatka (np. data i tytuł przelewu)</label>
          <input id="s-note" value="${sum.settlement.note || ''}" autocomplete="off">
        </div>
        <div class="row">
          <button class="btn btn-sm" id="s-fill" ${sum.transfers.length ? '' : raw('disabled')}>Wpisz kwotę wyliczoną</button>
          <button class="btn btn-sm" id="s-clear">Wyczyść</button>
        </div>
      </div>
    </div>

    <h3 class="hide-desktop" style="margin:4px 0 -4px">Wszystkie miesiące</h3>
    <div class="group-cards hide-desktop" id="s-cards">
      ${months.filter(k => state.matches.some(m => monthKey(m.date) === k)).map(k => {
        const s = monthSummary(k);
        const vv = verdict(s);
        return html`<button class="group-card ${k === month ? 'current' : ''}" data-month="${k}">
          <span class="gc-head"><strong>${monthLabel(k)}</strong>${vv.cls ? html`<span class="chip ${vv.cls}">${vv.text}</span>` : html`<span class="muted">${vv.text}</span>`}</span>
          <span class="gc-grid">
            <span>Przelew <b>${fmtMoney(s.stats.transferSum)}</b></span>
            <span>Gotówka ${fmtMoney(s.stats.cashSum)}</span>
            <span>${nMatches(s.stats.count)} · łącznie ${fmtMoney(s.stats.earnSum)}</span>
            <span>${s.settlement.received != null ? html`Otrzymano ${fmtMoney(s.settlement.received)} <b class="${s.diff > 0.004 ? 'pos' : s.diff < -0.004 ? 'neg' : ''}">${fmtSignedMoney(s.diff)}</b>` : s.stats.undefCount ? `nieokreślone: ${s.stats.undefCount}` : ''}</span>
          </span>
        </button>`;
      })}
    </div>

    <div class="card flush hide-mobile">
      <div class="card-head"><h3>Wszystkie miesiące</h3></div>
      <div class="table-wrap">
        <table class="grid" id="s-months">
          <thead><tr>
            <th>Miesiąc</th><th class="num">Mecze</th><th class="num">Przelew</th><th class="num">Gotówka</th>
            <th class="num hide-mobile">Nieokr.</th><th class="num">Łącznie</th><th class="num">Otrzymano</th><th class="num">Różnica</th><th>Status</th>
          </tr></thead>
          <tbody>
            ${months.filter(k => state.matches.some(m => monthKey(m.date) === k)).map(k => {
              const s = monthSummary(k);
              const vv = verdict(s);
              return html`<tr class="clickable ${k === month ? 'selected' : ''}" data-month="${k}">
                <td class="nowrap">${monthLabel(k)}</td>
                <td class="num">${s.stats.count}</td>
                <td class="num">${fmtMoney(s.stats.transferSum)}</td>
                <td class="num">${fmtMoney(s.stats.cashSum)}</td>
                <td class="num hide-mobile">${s.stats.undefCount ? fmtMoney(s.stats.undefSum) : ''}</td>
                <td class="num">${fmtMoney(s.stats.earnSum)}</td>
                <td class="num">${s.settlement.received != null ? fmtMoney(s.settlement.received) : ''}</td>
                <td class="num ${s.diff > 0.004 ? 'pos' : s.diff < -0.004 ? 'neg' : ''}">${s.diff != null ? fmtSignedMoney(s.diff) : ''}</td>
                <td>${vv.cls ? html`<span class="chip ${vv.cls}">${vv.text}</span>` : html`<span class="muted">${vv.text}</span>`}</td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
    </div>`);

  bind(sum);
}

function setMonth(k) {
  month = k;
  history.replaceState(null, '', `#/rozliczenia?m=${k}`);
  update();
}

function bind(sum) {
  const el = root;
  $('#s-prev', el).onclick = () => setMonth(shiftMonth(month, -1));
  $('#s-next', el).onclick = () => setMonth(shiftMonth(month, 1));
  $('#s-month', el).onchange = e => setMonth(e.target.value);
  $('#s-print', el).onclick = () => printReport({ type: 'month', key: month });

  const rec = $('#s-received', el);
  const saveReceived = debounce(() => saveSettlement(month, { received: parseNum(rec.value) }), 500);
  rec.addEventListener('input', () => {
    // Natychmiastowy podgląd różnicy bez przerysowania (fokus zostaje w polu).
    const val = parseNum(rec.value);
    $('#s-diff', el).textContent = val != null ? fmtSignedMoney(round2(val - sum.stats.transferSum)) : '—';
    saveReceived();
  });
  rec.addEventListener('change', () => saveSettlement(month, { received: parseNum(rec.value) }));
  $('#s-note', el).addEventListener('change', e => saveSettlement(month, { note: e.target.value.trim() }));
  $('#s-fill', el).onclick = () => saveSettlement(month, { received: sum.stats.transferSum });
  $('#s-clear', el).onclick = () => saveSettlement(month, { received: null, note: '' });

  $$('[data-check]', el).forEach(cb => cb.addEventListener('change', () => {
    const m = state.matches.find(x => x.id === cb.dataset.check);
    const fields = { checked: cb.checked };
    if (cb.checked && m.transferStatus === 'Oczekuje') fields.transferStatus = 'Zgodny';
    if (!cb.checked && m.transferStatus === 'Zgodny') fields.transferStatus = 'Oczekuje';
    updateMatchFields(m.id, fields);
  }));
  $$('[data-status]', el).forEach(sel => {
    sel.addEventListener('change', () => {
      const status = sel.value;
      updateMatchFields(sel.dataset.status, { transferStatus: status, checked: status !== 'Oczekuje' });
    });
  });
  $('#s-all-ok', el)?.addEventListener('click', async () => {
    await updateManyFields(sum.transfers.map(m => m.id), { transferStatus: 'Zgodny', checked: true });
    toast('Oznaczono wszystkie przelewy miesiąca jako zgodne');
  });
  $$('[data-setpay]', el).forEach(b => b.addEventListener('click', () => {
    const p = b.dataset.setpay;
    updateMatchFields(b.dataset.id, { payment: p, transferStatus: p === 'Przelew' ? 'Oczekuje' : null, checked: false });
  }));
  $('#s-cards', el).addEventListener('click', e => {
    const c = e.target.closest('[data-month]');
    if (c) { setMonth(c.dataset.month); root.closest('.main')?.scrollTo({ top: 0, behavior: 'smooth' }); }
  });
  $('#s-months', el).addEventListener('click', e => {
    const tr = e.target.closest('tr[data-month]');
    if (tr) { setMonth(tr.dataset.month); root.closest('.main')?.scrollTo({ top: 0, behavior: 'smooth' }); }
  });
}

export function onKey(e) {
  if (e.key === 'ArrowLeft') { setMonth(shiftMonth(month, -1)); return true; }
  if (e.key === 'ArrowRight') { setMonth(shiftMonth(month, 1)); return true; }
  if (e.key.toLowerCase() === 'p' && !e.ctrlKey) { printReport({ type: 'month', key: month }); return true; }
  return false;
}
