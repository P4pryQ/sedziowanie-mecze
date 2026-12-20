// Punkt wejścia: router (hash), skróty klawiszowe, motyw, PWA.
import { load, loadSeed, subscribe, updateSettings, state } from './store.js';
import { toast } from './ui.js';
import { nMatches } from './model.js';
import { $, $$, isTypingTarget, phoneLayout } from './ui.js';
import { initPwa, install } from './pwa.js';
import { initSync, onSyncChange, syncNow, isConnected, sync } from './sync.js';
import * as matches from './views/matches.js';
import * as settlements from './views/settlements.js';
import * as summaries from './views/summaries.js';
import * as data from './views/data.js';
import * as teams from './views/teams.js';
import * as settings from './views/settings.js';
import { openMatchForm } from './views/matchForm.js';

const ROUTES = { mecze: matches, rozliczenia: settlements, podsumowania: summaries, druzyny: teams, dane: data, ustawienia: settings };
let current = null;

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = h.split('?');
  return { path: path || 'mecze', params: Object.fromEntries(new URLSearchParams(query)) };
}

function route() {
  const { path, params } = parseHash();
  const dlg = document.getElementById('dialog');
  if (dlg.open) dlg.close(); // zmiana widoku zamyka otwarty formularz
  if (path === 'nowy') {
    // Skrót z manifestu / menu kontekstowego ikony: „Dodaj mecz”.
    history.replaceState(null, '', '#/mecze');
    route();
    openMatchForm();
    return;
  }
  const name = ROUTES[path] ? path : 'mecze';
  if (current && current !== name) ROUTES[current].destroy?.(); // zwolnienie zasobów poprzedniego widoku (mapa)
  current = name;
  const view = ROUTES[name];
  const main = $('#view');
  view.render(main, params);
  $('#view-title').textContent = view.title;
  document.title = `${view.title} · Sędziowanie`;
  $$('#nav a').forEach(a => {
    const on = a.dataset.route === name;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('#fab').classList.toggle('hidden-route', name !== 'mecze' && name !== 'rozliczenia');
  main.scrollTop = 0;
}

/** Odświeża bieżący widok po zmianie danych, zachowując fokus i kursor w polu. */
function refresh() {
  const view = ROUTES[current];
  if (!view) return;
  const a = document.activeElement;
  const id = a?.id;
  let sel = null;
  try { sel = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null; } catch { sel = null; }
  if (view.update) view.update(); else view.render($('#view'));
  if (id && document.activeElement !== a) {
    const el = document.getElementById(id);
    if (el && !el.closest('dialog')) {
      el.focus({ preventScroll: true });
      try { if (sel) el.setSelectionRange(sel[0], sel[1]); } catch { /* pola number nie obsługują zaznaczenia */ }
    }
  }
}

function showShortcuts() {
  location.hash = '#/ustawienia';
}

function onKeyDown(e) {
  if (document.getElementById('dialog').open) return;
  if (isTypingTarget(e.target)) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (e.altKey) return;
  if (!e.ctrlKey && !e.metaKey) {
    const navLink = $(`#nav a[data-key="${e.key}"]`);
    if (navLink) { e.preventDefault(); location.hash = navLink.getAttribute('href'); return; }
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openMatchForm(); return; }
    if (e.key === 't' || e.key === 'T') { e.preventDefault(); toggleTheme(); return; }
    if (e.key === '?') { e.preventDefault(); showShortcuts(); return; }
  }
  ROUTES[current]?.onKey?.(e);
}

function toggleTheme() {
  const dark = document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  updateSettings({ theme: dark ? 'light' : 'dark' });
  settings.applyTheme();
}

async function main() {
  const params = new URLSearchParams(location.search);
  let demoData = null;
  if (params.has('demo')) demoData = (await import('./demo.js')).demoData();
  await load({ demoData });
  settings.applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', settings.applyTheme);

  initPwa();
  install.onChange(() => { if (current === 'ustawienia') settings.update(); });
  subscribe(refresh);
  // Zmiana układu (obrót tabletu, zmiana rozmiaru okna) – przebudowa widocznego wariantu listy.
  phoneLayout.addEventListener('change', refresh);
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', onKeyDown);
  $('#theme-btn').addEventListener('click', toggleTheme);
  $('#fab').addEventListener('click', () => openMatchForm());
  route();

  // Mecze z arkusza dołączonego do aplikacji (pierwsze uruchomienie / nowa wersja pliku).
  // Kolejność: najpierw arkusz (lokalnie), potem synchronizacja z gistem.
  const seeded = params.has('noseed') ? Promise.resolve(null) : loadSeed();
  seeded.then(r => {
    if (r?.added) toast(`Wczytano ${nMatches(r.added)} z arkusza ${r.source}`);
    if (!params.has('demo')) initSync();
    document.documentElement.dataset.ready = '1'; // znacznik dla testów automatycznych
    // Podpowiedzi drużyn do formularza liczymy w wolnej chwili – pierwsze otwarcie formularza bez opóźnienia.
    const warm = () => import('./model.js').then(m => m.clubSuggestions(state.matches));
    if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 5000 }); else setTimeout(warm, 2000);
  });

  // Ikona synchronizacji w nagłówku.
  const syncBtn = $('#sync-btn');
  const fmtTime = iso => iso ? new Date(iso).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'nigdy';
  const paintSync = () => {
    syncBtn.dataset.state = sync.status;
    syncBtn.title = {
      off: 'Synchronizacja wyłączona – skonfiguruj w Ustawieniach',
      idle: `Zsynchronizowano: ${fmtTime(sync.lastSync)} (kliknij, aby zsynchronizować)`,
      syncing: 'Synchronizacja…',
      offline: 'Brak internetu – zmiany wyślą się po połączeniu',
      error: `Błąd synchronizacji: ${sync.error}`,
    }[sync.status] || '';
    if (current === 'ustawienia') settings.updateSync();
  };
  onSyncChange(paintSync);
  paintSync();
  syncBtn.addEventListener('click', async () => {
    if (!isConnected()) { location.hash = '#/ustawienia'; return; }
    const r = await syncNow();
    if (r) toast(r.pulled || r.pushed ? 'Zsynchronizowano' : 'Dane są aktualne');
    else if (sync.error) toast(sync.error);
  });

  // Plik otwarty przez „Otwórz za pomocą” (File Handling API, zainstalowana PWA na Windows).
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async lp => {
      if (!lp.files?.length) return;
      const file = await lp.files[0].getFile();
      location.hash = '#/dane';
      setTimeout(() => {
        const input = document.getElementById('d-file');
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
        input.dispatchEvent(new Event('change'));
      }, 50);
    });
  }
}

main().catch(err => {
  console.error(err);
  const box = document.createElement('div');
  box.className = 'empty';
  box.textContent = `Nie udało się uruchomić aplikacji: ${err.message || err}`;
  document.getElementById('view').replaceChildren(box);
});
