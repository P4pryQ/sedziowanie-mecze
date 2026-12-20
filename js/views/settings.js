// Widok: ustawienia, instalacja, skróty klawiszowe, informacje o pamięci.
import { state, updateSettings } from '../store.js';
import { ROLES, PAYMENTS, isoFromParts } from '../model.js';
import { html, raw, $, $$, toast } from '../ui.js';
import { install, APP_VERSION } from '../pwa.js';
import { storageInfo, requestPersistence } from '../db.js';
import { sync, connect, disconnect, syncNow, isConnected, gistUrl, TOKEN_URL } from '../sync.js';
import { confirmDialog } from '../ui.js';

export const title = 'Ustawienia';
let root = null;

const toDisplay = mmdd => mmdd.split('-').reverse().join('.');
function fromDisplay(s) {
  const m = String(s).trim().match(/^(\d{1,2})[./-](\d{1,2})$/);
  if (!m || !isoFromParts(2024, +m[2], +m[1])) return null; // 2024 – rok przestępny, akceptuje 29.02
  return `${String(+m[2]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
}

export function render(el) {
  root = el;
  update();
}

export async function update() {
  if (!root?.isConnected) return;
  const s = state.settings;
  const active = document.activeElement?.id;
  root.innerHTML = String(html`
    <div class="view">
      ${install.renderCard()}
      <div id="st-sync"></div>

      <div class="grid-2">
        <div class="card stack">
          <h3>Wygląd</h3>
          <div class="field">
            <span class="label">Motyw</span>
            <div class="segmented" role="radiogroup" aria-label="Motyw">
              ${[['system', 'Systemowy'], ['light', 'Jasny'], ['dark', 'Ciemny']].map(([v, l]) =>
                html`<label><input type="radio" name="theme" value="${v}" ${s.theme === v ? raw('checked') : ''}><span>${l}</span></label>`)}
            </div>
          </div>
          <h3 style="margin-top:8px">Domyślne wartości nowego meczu</h3>
          <div class="row">
            <div class="field"><label for="st-role">Rola</label>
              <select id="st-role">${ROLES.map(r => html`<option ${r === s.defaultRole ? raw('selected') : ''}>${r}</option>`)}</select></div>
            <div class="field"><label for="st-pay">Płatność</label>
              <select id="st-pay">${PAYMENTS.map(p => html`<option ${p === s.defaultPayment ? raw('selected') : ''}>${p}</option>`)}</select></div>
          </div>
        </div>

        <div class="card stack">
          <h3>Sezony i rundy</h3>
          <div class="row">
            <div class="field"><label for="st-season">Początek sezonu (dd.mm)</label>
              <input id="st-season" value="${toDisplay(s.seasonStart)}" inputmode="numeric" size="6"></div>
            <div class="field"><label for="st-spring">Początek rundy wiosennej (dd.mm)</label>
              <input id="st-spring" value="${toDisplay(s.springStart)}" inputmode="numeric" size="6"></div>
          </div>
          <p class="muted" style="margin:0;font-size:12px">
            Sezon trwa od podanego dnia do dnia poprzedzającego go w następnym roku (np. 01.07 → sezon 2025/2026 = 01.07.2025–30.06.2026).
            Runda jesienna: od początku sezonu do dnia przed początkiem rundy wiosennej; wiosenna: od tego dnia do końca sezonu.
          </p>
        </div>
      </div>

      <div class="grid-2">
        <div class="card stack hide-mobile">
          <h3>Skróty klawiszowe</h3>
          <table class="shortcuts-table">
            <tbody>
              <tr><td><kbd>N</kbd></td><td>Nowy mecz</td></tr>
              <tr><td><kbd>1</kbd>–<kbd>6</kbd></td><td>Przełączanie widoków</td></tr>
              <tr><td><kbd>/</kbd></td><td>Szukaj na liście meczów</td></tr>
              <tr><td><kbd>↑</kbd> <kbd>↓</kbd> / <kbd>J</kbd> <kbd>K</kbd></td><td>Poruszanie po tabeli meczów</td></tr>
              <tr><td><kbd>Enter</kbd></td><td>Edytuj wybrany mecz</td></tr>
              <tr><td><kbd>Spacja</kbd> · <kbd>Ctrl</kbd>+<kbd>A</kbd></td><td>Zaznacz mecz · zaznacz wszystkie widoczne</td></tr>
              <tr><td><kbd>Del</kbd></td><td>Usuń zaznaczone / wybrany mecz</td></tr>
              <tr><td><kbd>Ctrl</kbd>+<kbd>Enter</kbd> / <kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>Zapisz formularz</td></tr>
              <tr><td><kbd>Shift</kbd>+<kbd>Ctrl</kbd>+<kbd>Enter</kbd></td><td>Zapisz i dodaj kolejny mecz</td></tr>
              <tr><td><kbd>←</kbd> <kbd>→</kbd> · <kbd>P</kbd></td><td>Rozliczenia: poprzedni/następny miesiąc · raport PDF</td></tr>
              <tr><td><kbd>M</kbd> <kbd>R</kbd> <kbd>S</kbd></td><td>Podsumowania: miesiące / rundy / sezony</td></tr>
              <tr><td><kbd>T</kbd></td><td>Przełącz motyw</td></tr>
              <tr><td><kbd>?</kbd></td><td>Ta lista</td></tr>
            </tbody>
          </table>
        </div>

        <div class="card stack">
          <h3>Pamięć i aplikacja</h3>
          <div id="st-storage" class="muted">Sprawdzanie…</div>
          <div class="row">
            <button class="btn btn-sm" id="st-persist">Chroń dane przed automatycznym usunięciem</button>
            <button class="btn btn-sm" id="st-update">Sprawdź aktualizację</button>
          </div>
          <p class="muted" style="margin:0;font-size:12px">Wersja ${APP_VERSION} · działa offline · dane nie opuszczają urządzenia.</p>
        </div>
      </div>
    </div>`);

  $$('input[name="theme"]', root).forEach(r => r.onchange = () => { updateSettings({ theme: r.value }); applyTheme(); });
  $('#st-role', root).onchange = e => updateSettings({ defaultRole: e.target.value });
  $('#st-pay', root).onchange = e => updateSettings({ defaultPayment: e.target.value });
  for (const [id, key] of [['st-season', 'seasonStart'], ['st-spring', 'springStart']]) {
    $('#' + id, root).addEventListener('change', e => {
      const v = fromDisplay(e.target.value);
      if (!v) { toast('Podaj datę w formacie dd.mm, np. 01.07'); e.target.value = toDisplay(state.settings[key]); return; }
      updateSettings({ [key]: v });
      toast('Zapisano granice sezonu/rund');
    });
  }
  $('#st-persist', root).onclick = async () => {
    const ok = await requestPersistence();
    toast(ok ? 'Dane są chronione przed automatycznym czyszczeniem' : 'Przeglądarka nie przyznała trwałej pamięci (zainstaluj aplikację, aby zwiększyć szansę)');
    showStorage();
  };
  $('#st-update', root).onclick = async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) { toast('Service worker nie jest aktywny'); return; }
    await reg.update();
    toast(reg.installing || reg.waiting ? 'Pobrano aktualizację – zostanie zastosowana' : 'Masz najnowszą wersję');
  };
  install.bindCard(root);
  updateSync();
  showStorage();
  if (active) document.getElementById(active)?.focus();
}

// ---------- Synchronizacja (GitHub Gist) ----------
const fmtTime = iso => iso ? new Date(iso).toLocaleString('pl-PL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'jeszcze nie';
let busy = false;
let typedToken = ''; // przetrwa przerysowanie widoku

export function updateSync() {
  const box = root && $('#st-sync', root);
  if (!box) return;
  const connected = isConnected();
  const chip = {
    idle: html`<span class="chip ok">✓ zsynchronizowano</span>`,
    syncing: html`<span class="chip wait">↻ synchronizacja…</span>`,
    offline: html`<span class="chip wait">brak internetu</span>`,
    error: html`<span class="chip bad">✕ błąd</span>`,
    off: html`<span class="chip">wyłączona</span>`,
  }[sync.status];
  box.innerHTML = String(html`
    <div class="card stack">
      <div class="card-head" style="margin:0"><h3>Synchronizacja między urządzeniami</h3>${chip}</div>
      ${connected ? html`
        <div>Konto GitHub: <strong>${sync.login || '—'}</strong> · dane w sekretnym giście
          <a href="${gistUrl()}" target="_blank" rel="noopener">${sync.gistId.slice(0, 8)}…</a></div>
        <div class="muted">Ostatnia synchronizacja: ${fmtTime(sync.lastSync)}. Zmiany wysyłają się automatycznie kilka sekund po zapisie, a pobierają przy otwarciu aplikacji i co 5 minut.</div>
        ${sync.error ? html`<div class="neg">${sync.error}</div>` : ''}
        <div class="row">
          <button class="btn btn-accent" id="sync-now" ${sync.status === 'syncing' ? raw('disabled') : ''}>Synchronizuj teraz</button>
          <button class="btn btn-danger" id="sync-off">Rozłącz to urządzenie</button>
        </div>
        <p class="muted" style="margin:0;font-size:12px">Na drugim urządzeniu (telefon / komputer) wklej token w tym samym miejscu – aplikacja sama znajdzie ten gist i połączy dane z obu urządzeń.</p>
      ` : html`
        <ol class="steps">
          <li><a class="btn btn-sm" href="${TOKEN_URL}" target="_blank" rel="noopener">Utwórz token na GitHubie ↗</a>
            <span class="muted">– zaloguj się, zostaw zaznaczone tylko <b>gist</b>, ustaw ważność (np. „No expiration” lub rok) i kliknij <b>Generate token</b>.</span></li>
          <li>Skopiuj token (<code>ghp_…</code> – GitHub pokaże go tylko raz) i wklej poniżej.</li>
          <li>Na drugim urządzeniu zrób to samo – tym samym tokenem albo nowym z tego samego konta.</li>
        </ol>
        <div class="field">
          <label for="sync-token">Token GitHub</label>
          <div class="token-row">
            <input id="sync-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ghp_…" value="${typedToken}" enterkeyhint="go">
            <button class="btn" id="sync-paste" type="button" title="Wklej ze schowka">Wklej</button>
          </div>
        </div>
        <details>
          <summary class="muted">Zaawansowane: wskaż konkretny gist</summary>
          <div class="field" style="margin-top:8px"><label for="sync-gist">ID lub adres gista (puste = znajdź / utwórz automatycznie)</label>
            <input id="sync-gist" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        </details>
        ${sync.error ? html`<div class="neg">${sync.error}</div>` : ''}
        <div class="row"><button class="btn btn-accent" id="sync-connect" ${busy ? raw('disabled') : ''}>${busy ? 'Łączenie…' : 'Połącz i synchronizuj'}</button></div>
        <p class="muted" style="margin:0;font-size:12px">Dane trafią do <b>sekretnego</b> gista na Twoim koncie: nie jest wyszukiwalny ani widoczny na profilu, ale każdy, kto zna jego adres, może go odczytać. Token jest zapisany tylko w tej przeglądarce i nie trafia do kopii zapasowej.</p>
      `}
    </div>`);

  $('#sync-now', box)?.addEventListener('click', async () => {
    const r = await syncNow();
    toast(r ? (r.pulled || r.pushed ? 'Zsynchronizowano' : 'Dane są aktualne') : (sync.error || 'Nie udało się zsynchronizować'));
  });
  $('#sync-off', box)?.addEventListener('click', async () => {
    if (!await confirmDialog('Rozłączyć to urządzenie? Dane zostaną na urządzeniu i w giście, ale przestaną się synchronizować.', { title: 'Synchronizacja', okText: 'Rozłącz', danger: true })) return;
    disconnect();
    toast('Synchronizacja wyłączona na tym urządzeniu');
  });
  $('#sync-token', box)?.addEventListener('input', e => { typedToken = e.target.value; });
  $('#sync-paste', box)?.addEventListener('click', async () => {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      $('#sync-token', box).value = typedToken = t;
      if (t) toast('Wklejono token');
    } catch { toast('Brak dostępu do schowka – przytrzymaj pole i wybierz „Wklej”'); $('#sync-token', box).focus(); }
  });
  const doConnect = async () => {
    const token = $('#sync-token', box).value;
    const gist = $('#sync-gist', box)?.value || '';
    busy = true; updateSync();
    try {
      const r = await connect(token, gist);
      typedToken = '';
      toast(r.created ? `Połączono z kontem ${r.login} – utworzono nowy gist` : `Połączono z kontem ${r.login} – dane zsynchronizowane`);
    } catch (e) {
      toast(e.message);
    } finally {
      busy = false; updateSync();
    }
  };
  $('#sync-connect', box)?.addEventListener('click', doConnect);
  $('#sync-token', box)?.addEventListener('keydown', e => { if (e.key === 'Enter') doConnect(); });
}

async function showStorage() {
  const i = await storageInfo();
  const mb = b => b == null ? '?' : (b / 1048576).toFixed(1) + ' MB';
  const box = $('#st-storage', root);
  if (box) box.innerHTML = String(html`Magazyn: <strong>${i.backend}</strong> · użyte ${mb(i.usage)} z ${mb(i.quota)} ·
    ${i.persisted ? html`<span class="chip ok">✓ trwała pamięć</span>` : html`<span class="chip wait">pamięć zwykła</span>`}`);
}

export function applyTheme() {
  const t = state.settings.theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  $$('meta[name="theme-color"]').forEach(m => m.setAttribute('content', dark ? '#121417' : '#1b64be'));
}
