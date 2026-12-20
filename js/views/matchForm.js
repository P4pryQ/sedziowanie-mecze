// Formularz dodawania / edycji meczu (dialog).
import { state, saveMatch, deleteMatches, restoreMatches, updateSettings } from '../store.js';
import {
  ROLES, PAYMENTS, TRANSFER_STATUSES, RANKS, competitionsFor, splitTeams, clubSuggestions, joinTeams, suggestPaymentForHost,
  dayName, todayIso, parseNum, fmtDate, fmtMoney,
} from '../model.js';
import { openDialog, html, raw, toast } from '../ui.js';

/** <option> dla listy zamkniętej; wartość spoza listy (np. ze starego arkusza) zostaje jako dodatkowa opcja. */
function selectOptions(list, value, emptyLabel) {
  const extra = value && !list.includes(value) ? [value] : [];
  return html`<option value="">${emptyLabel}</option>
    ${list.map(o => html`<option ${o === value ? raw('selected') : ''}>${o}</option>`)}
    ${extra.map(o => html`<option value="${o}" selected>${o} (spoza listy)</option>`)}`;
}

function radios(name, options, value) {
  return options.map(o => html`<label><input type="radio" name="${name}" value="${o}" ${o === value ? raw('checked') : ''}><span>${o}</span></label>`);
}

/** Otwiera formularz. `match` – istniejący mecz do edycji albo null (nowy). `preset` – wartości startowe. */
export async function openMatchForm(match = null, preset = {}) {
  const s = state.settings;
  const isEdit = !!match;
  const last = state.matches[state.matches.length - 1];
  const m = match ? { ...match } : {
    date: todayIso(),
    time: '',
    teams: '',
    rank: RANKS.includes(s.lastRank || last?.rank) ? (s.lastRank || last?.rank) : '',
    competition: '',
    role: s.defaultRole || 'Główny',
    distanceKm: null,
    earnings: null,
    payment: s.defaultPayment || 'Przelew',
    transferStatus: 'Oczekuje',
    notes: '',
    ...preset,
  };
  // Ostatnie rozgrywki podpowiadamy tylko, jeśli pasują do listy dla tej rangi.
  if (!match && !preset.competition) {
    const lastComp = s.lastCompetition || last?.competition || '';
    if (competitionsFor(m.rank).includes(lastComp)) m.competition = lastComp;
  }
  const roleOptions = ROLES.includes(m.role) || !m.role ? ROLES : [...ROLES, m.role];
  const { home, away } = splitTeams(m.teams);

  const body = String(html`
    <div class="form-grid">
      <div class="field">
        <label for="f-date">Data meczu</label>
        <input id="f-date" name="date" type="date" required value="${m.date}">
        <span class="hint hide-desktop" id="f-day-hint">${dayName(m.date)}</span>
      </div>
      <div class="field hide-mobile">
        <label for="f-day">Dzień tygodnia</label>
        <input id="f-day" type="text" readonly tabindex="-1" value="${dayName(m.date)}">
      </div>
      <div class="field">
        <label for="f-time">Godzina meczu</label>
        <input id="f-time" name="time" type="time" value="${m.time}">
      </div>
      <div class="field">
        <label for="f-rank">Ranga meczu</label>
        <select id="f-rank" name="rank">${selectOptions(RANKS, m.rank, '— wybierz —')}</select>
      </div>
      <div class="field span-2">
        <label for="f-home">Gospodarz</label>
        <input id="f-home" name="home" list="dl-clubs" value="${home}" autocomplete="off" required>
      </div>
      <div class="field span-2">
        <label for="f-away">Gość</label>
        <input id="f-away" name="away" list="dl-clubs" value="${away}" autocomplete="off">
      </div>
      <div class="field span-2">
        <label for="f-comp">Rozgrywki / Liga</label>
        <select id="f-comp" name="competition">${selectOptions(competitionsFor(m.rank), m.competition, '— wybierz —')}</select>
      </div>
      <div class="field span-2">
        <span class="label">Rola</span>
        <div class="segmented" role="radiogroup" aria-label="Rola">${radios('role', roleOptions, m.role)}</div>
      </div>
      <div class="field">
        <label for="f-km">Dystans (km)</label>
        <input id="f-km" name="distanceKm" type="number" inputmode="decimal" step="0.1" min="0" value="${m.distanceKm ?? ''}">
      </div>
      <div class="field">
        <label for="f-earn">Zarobek netto (zł)</label>
        <input id="f-earn" name="earnings" type="number" inputmode="decimal" step="0.01" min="0" value="${m.earnings ?? ''}">
        <span class="hint" id="earn-hint"></span>
      </div>
      <div class="field span-2">
        <span class="label">Forma płatności</span>
        <div class="segmented" role="radiogroup" aria-label="Forma płatności">${radios('payment', PAYMENTS, m.payment)}</div>
        <span class="hint" id="pay-hint"></span>
      </div>
      <div class="field span-2" id="status-field">
        <span class="label">Status rozliczenia przelewu</span>
        <div class="segmented" role="radiogroup" aria-label="Status przelewu">${radios('transferStatus', TRANSFER_STATUSES, m.transferStatus || 'Oczekuje')}</div>
      </div>
      <div class="field span-2">
        <label for="f-notes">Notatki</label>
        <input id="f-notes" name="notes" value="${m.notes}" autocomplete="off">
      </div>
    </div>
    <datalist id="dl-clubs">${clubSuggestions(state.matches).map(v => html`<option value="${v}">`)}</datalist>
  `);

  const footer = String(html`
    ${isEdit ? html`<button type="button" class="btn btn-danger" data-delete>Usuń</button>
      <button type="button" class="btn hide-mobile" data-duplicate title="Nowy mecz na podstawie tego">Duplikuj</button>` : ''}
    <span class="hint">Ctrl+Enter – zapisz${isEdit ? '' : ' · Shift+Ctrl+Enter – zapisz i dodaj kolejny'} · Esc – zamknij</span>
    <span class="spacer"></span>
    ${isEdit ? '' : html`<button type="button" class="btn" data-save-next>Zapisz i kolejny</button>`}
    <button type="submit" class="btn btn-accent" data-save>Zapisz</button>
  `);

  const result = await openDialog({
    title: isEdit ? `Edycja meczu – ${fmtDate(m.date)}` : 'Nowy mecz',
    body, footer,
    onMount: (d, close) => {
      const form = d.querySelector('form');
      const dateEl = form.elements.date;
      const dayEl = d.querySelector('#f-day');
      const statusField = d.querySelector('#status-field');
      const earnEl = form.elements.earnings;
      const hint = d.querySelector('#earn-hint');

      const dayHint = d.querySelector('#f-day-hint');
      const syncDay = () => { dayEl.value = dayName(dateEl.value); dayHint.textContent = dayEl.value; };
      const syncStatus = () => { statusField.hidden = form.elements.payment.value !== 'Przelew'; };
      const payHint = d.querySelector('#pay-hint');
      const rankEl = form.elements.rank;
      const compEl = form.elements.competition;
      let earnAuto = false;
      earnEl.addEventListener('input', () => { earnAuto = false; hint.textContent = ''; });
      let paymentTouched = isEdit; // w nowym meczu podpowiedź gospodarza ma pierwszeństwo przed domyślną

      // Lista rozgrywek zależy od rangi (seniorzy: V liga…B Klasa; młodzież: I–VI liga).
      const syncCompetitions = () => {
        const cur = compEl.value;
        const list = competitionsFor(rankEl.value);
        compEl.innerHTML = String(selectOptions(list, list.includes(cur) || cur === m.competition ? cur : '', '— wybierz —'));
      };

      // Podpowiedź płatności: jak w ostatnim meczu, w którym ten gospodarz już gościł sędziego.
      const suggestPayment = () => {
        const host = form.elements.home.value.trim();
        const sug = suggestPaymentForHost(state.matches, host, { excludeId: m.id });
        payHint.textContent = '';
        if (!sug) return;
        const ref = `${fmtDate(sug.match.date)}, ${sug.match.teams}`;
        if (!paymentTouched) {
          [...form.elements.payment].forEach(r => { r.checked = r.value === sug.payment; });
          syncStatus();
          payHint.textContent = `Podpowiedź: ${sug.payment} – jak w meczu u tego gospodarza (${ref})`;
        } else if (form.elements.payment.value !== sug.payment) {
          payHint.textContent = `U tego gospodarza ostatnio: ${sug.payment} (${ref})`;
        }
      };

      // Podpowiedź stawki: ostatni mecz o tej samej randze i roli (najlepiej też w tych rozgrywkach).
      const suggestEarnings = () => {
        const comp = compEl.value;
        const rank = rankEl.value;
        const role = form.elements.role.value;
        const rev = [...state.matches].reverse().filter(x => x.earnings != null && x.id !== m.id && x.role === role);
        const prev = (rank && (rev.find(x => x.rank === rank && x.competition === comp) || rev.find(x => x.rank === rank)))
          || (comp && rev.find(x => x.competition === comp));
        hint.textContent = '';
        if (!prev) { if (earnAuto) { earnEl.value = ''; } return; }
        if (!isEdit && (!earnEl.value || earnAuto)) {
          earnEl.value = prev.earnings;
          earnAuto = true; // aktualizuj przy zmianie rangi/roli, dopóki użytkownik nie wpisze kwoty
          hint.textContent = `Stawka jak w ostatnim meczu (${prev.rank || '—'}, ${prev.role}, ${fmtDate(prev.date)})`;
        } else {
          hint.textContent = `Ostatnio: ${fmtMoney(prev.earnings)}`;
        }
      };

      dateEl.addEventListener('input', syncDay);
      form.addEventListener('change', e => {
        if (e.target.name === 'payment') { paymentTouched = true; syncStatus(); suggestPayment(); }
        if (e.target.name === 'rank') syncCompetitions();
        if (['role', 'competition', 'rank'].includes(e.target.name)) suggestEarnings();
        if (e.target.name === 'home') suggestPayment();
      });
      form.elements.home.addEventListener('input', suggestPayment);
      syncStatus();
      if (!isEdit) suggestEarnings();
      suggestPayment();

      const collect = () => {
        const f = form.elements;
        if (!f.date.value) { f.date.focus(); toast('Podaj datę meczu'); return null; }
        if (!f.home.value.trim()) { f.home.focus(); toast('Podaj gospodarza'); return null; }
        return {
          id: m.id,
          date: f.date.value,
          time: f.time.value,
          teams: joinTeams(f.home.value, f.away.value),
          competition: f.competition.value,
          rank: f.rank.value,
          role: f.role.value,
          distanceKm: parseNum(f.distanceKm.value),
          earnings: parseNum(f.earnings.value),
          payment: f.payment.value,
          transferStatus: f.payment.value === 'Przelew' ? f.transferStatus.value : null,
          checked: f.payment.value === 'Przelew' ? (m.checked && f.transferStatus.value !== 'Oczekuje') : false,
          notes: f.notes.value,
        };
      };

      form.addEventListener('submit', e => {
        e.preventDefault();
        const v = collect();
        if (v) close({ action: 'save', data: v });
      });
      d.querySelector('[data-save-next]')?.addEventListener('click', () => {
        const v = collect();
        if (v) close({ action: 'save-next', data: v });
      });
      d.querySelector('[data-delete]')?.addEventListener('click', () => close({ action: 'delete' }));
      d.querySelector('[data-duplicate]')?.addEventListener('click', () => {
        const v = collect();
        if (v) close({ action: 'duplicate', data: v });
      });
      form.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key === 's')) {
          e.preventDefault();
          const v = collect();
          if (v) close({ action: e.shiftKey && !isEdit ? 'save-next' : 'save', data: v });
        }
      });
      // Na desktopie fokus na drużynach (data zwykle dzisiejsza); na Androidzie bez auto-klawiatury.
      if (matchMedia('(min-width: 861px)').matches) (isEdit ? dateEl : form.elements.home).focus();
      else d.querySelector('.dialog-head button').focus();
    },
  });

  if (!result) return null;
  if (result.action === 'delete') {
    const removed = await deleteMatches([m.id]);
    toast(`Usunięto mecz ${m.teams}`, { action: 'Cofnij', onAction: () => restoreMatches(removed) });
    return null;
  }
  const saved = await saveMatch(result.data);
  updateSettings({ lastCompetition: saved.competition, lastRank: saved.rank });
  if (result.action === 'save-next') {
    toast('Zapisano mecz');
    const { date, competition, rank, role } = saved;
    return openMatchForm(null, { date, competition, rank, role });
  }
  if (result.action === 'duplicate') {
    const { id, teams, time, checked, ...rest } = saved;
    return openMatchForm(null, { ...rest, teams: '', time: '', transferStatus: 'Oczekuje' });
  }
  toast(isEdit ? 'Zapisano zmiany' : 'Dodano mecz');
  return saved;
}
