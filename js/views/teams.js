// Widok: Drużyny i boiska – lista seniorskich drużyn (90minut.pl + własne), KPI, mapa, aliasy nazw.
import { state, saveTeamOverlay, deleteTeamOverlay, resetTeamOverlay, setAlias, removeAlias, importTeamsOverlay } from '../store.js';
import { splitTeams, fmtDate, fmtMoney, fmtKm, nMatches, plural, round2 } from '../model.js';
import { html, raw, $, $$, toast, openDialog, confirmDialog, downloadBlob, debounce, phoneLayout } from '../ui.js';
import { loadBaseTeams, baseInfo, computeTeamStats, effectiveTeams, effectiveAliases, hasCoords, teamLabel, newTeamId } from '../teams.js';
import { aliasKey, fold } from '../teamMatch.js';

export const title = 'Drużyny i boiska';

const view = { filter: 'all', q: '', league: '', sort: 'name', allTeams: false, allMatches: false, layers: { all: true, visited: true }, pickId: null, showAllUnres: false, tab: 'map', moreOpen: false };
const isPhone = () => phoneLayout.matches;
let root = null;
let stats = null;
const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

export function render(el) {
  root = el;
  el.innerHTML = String(html`<div class="view" id="t-view" data-tab="${view.tab}">
    <div class="segmented mobile-tabs hide-desktop" id="t-tabs" role="tablist" aria-label="Widok"></div>
    <div class="tiles tiles-strip" id="t-kpi"></div>
    <div class="teams-layout">
      <div class="card flush map-card">
        <div class="map-wrap" id="t-map-wrap">
          <div id="t-map" class="map" role="application" aria-label="Mapa boisk"></div>
          <div class="map-banner" id="t-map-offline" hidden>
            Mapa bez podkładu – kafelki OpenStreetMap wymagają internetu (wcześniej oglądane fragmenty mogą być w pamięci przeglądarki). Pinezki i lista działają zawsze.
          </div>
          <div class="map-banner pick" id="t-pick" hidden></div>
        </div>
        <div class="map-legend" id="t-legend"></div>
      </div>
      <aside class="card nocoords-panel" id="t-nocoords" aria-label="Drużyny bez współrzędnych"></aside>
    </div>
    <div class="card" id="t-unres"></div>
    <div class="toolbar" id="t-toolbar"></div>
    <div id="t-list"></div>
  </div>`);
  bindStatic();
  update();
  loadBaseTeams().then(() => { if (root === el && el.isConnected) update(); });
}

export function update() {
  if (!root || !root.isConnected) return;
  stats = computeTeamStats({ allMatches: view.allMatches, allTeams: view.allTeams });
  renderTabs();
  renderKpi();
  renderToolbar();
  renderList();
  renderUnresolved();
  renderNoCoords();
  renderMap();
}

// ---------- Telefon: przełącznik Mapa / Lista / Nazwy ----------
function renderTabs() {
  const tabs = [['map', 'Mapa'], ['list', 'Lista'], ['fix', 'Nazwy', stats.unresolved.length]];
  $('#t-tabs', root).innerHTML = String(html`${tabs.map(([k, l, n]) => html`<button role="tab" data-tab="${k}" class="${view.tab === k ? 'on' : ''}" aria-selected="${view.tab === k}">${l}${n ? html` <span class="badge">${n}</span>` : ''}</button>`)}`);
  $('#t-view', root).dataset.tab = view.tab;
}
function setTab(tab) {
  if (view.tab === tab) return;
  view.tab = tab;
  renderTabs();
  root.closest('.main')?.scrollTo({ top: 0 });
  if (tab === 'map') setTimeout(() => map?.invalidateSize(), 0);
}

// ---------- KPI ----------
function renderKpi() {
  const n = stats.universe.length;
  const pct = x => (n ? Math.round((x / n) * 100) : 0);
  const meter = (x, label) => html`<div class="meter" role="img" aria-label="${label}: ${pct(x)}%"><span style="width:${pct(x)}%"></span></div>`;
  const who = view.allTeams ? 'drużyn (z rezerwami)' : 'drużyn seniorskich';
  $('#t-kpi', root).innerHTML = String(html`
    <div class="tile"><div class="label">Drużyny, którym sędziowałem</div>
      <div class="value">${pct(stats.refereed)}% <small class="muted">${stats.refereed} / ${n}</small></div>
      ${meter(stats.refereed, 'Sędziowane drużyny')}
      <div class="sub">unikalne ${who} z moich meczów</div></div>
    <div class="tile"><div class="label">Boiska, na których byłem</div>
      <div class="value">${pct(stats.visited)}% <small class="muted">${stats.visited} / ${n}</small></div>
      ${meter(stats.visited, 'Odwiedzone boiska')}
      <div class="sub">drużyna była gospodarzem mojego meczu</div></div>
    <div class="tile"><div class="label">Mecze w statystyce</div>
      <div class="value">${stats.considered}</div>
      <div class="sub">${view.allMatches ? 'wszystkie rangi' : 'tylko ranga Seniorzy'} · z ${state.matches.length}</div></div>
    <button class="tile tile-btn" id="t-kpi-unres" ${stats.unresolved.length ? '' : raw('disabled')}>
      <div class="label">Nazwy bez dopasowania</div>
      <div class="value">${stats.unresolved.length}</div>
      <div class="sub">${stats.unresolved.length ? 'przypisz je do drużyn z listy' : 'wszystkie nazwy rozpoznane'}</div></button>`);
}

// ---------- Pasek filtrów ----------
const FILTERS = [['all', 'Wszystkie'], ['refereed', 'Sędziowane'], ['unrefereed', 'Niesędziowane'], ['visited', 'Odwiedzone (gosp.)'], ['nocoords', 'Bez współrzędnych']];
function renderToolbar() {
  const leagues = [...new Set(stats.teams.map(t => t.league).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
  const counts = Object.fromEntries(FILTERS.map(([k]) => [k, filtered(k, true).length]));
  const tb = $('#t-toolbar', root);
  const focusId = document.activeElement?.id;
  tb.innerHTML = String(html`
    <div class="segmented filter-chips" role="tablist" aria-label="Filtr drużyn">
      ${FILTERS.map(([k, l]) => html`<button role="tab" data-filter="${k}" class="${view.filter === k ? 'on' : ''}" aria-selected="${view.filter === k}">${l} <span class="muted">${counts[k]}</span></button>`)}
    </div>
    <div class="search-row">
      <input type="search" id="t-q" placeholder="Szukaj drużyny, miejscowości…" value="${view.q}" aria-label="Szukaj drużyny" enterkeyhint="search">
      <button class="btn hide-desktop" id="t-more-toggle" aria-expanded="${view.moreOpen}" aria-controls="t-more">
        <svg viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4"/></svg>Opcje${moreCount() ? html` <span class="badge">${moreCount()}</span>` : ''}</button>
      <button class="icon-btn hide-desktop" id="t-add-m" aria-label="Dodaj drużynę" title="Dodaj drużynę"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
    </div>
    <div class="t-more ${view.moreOpen ? 'open' : ''}" id="t-more">
    <select id="t-league" aria-label="Liga">
      <option value="">Wszystkie ligi</option>
      ${leagues.map(l => html`<option value="${l}" ${l === view.league ? raw('selected') : ''}>${l}</option>`)}
    </select>
    <select id="t-sort" aria-label="Sortowanie">
      ${[['name', 'Nazwa A–Z'], ['count', 'Najwięcej meczów'], ['last', 'Ostatni mecz'], ['town', 'Miejscowość']].map(([k, l]) => html`<option value="${k}" ${k === view.sort ? raw('selected') : ''}>${l}</option>`)}
    </select>
    <label class="check"><input type="checkbox" id="t-allteams" ${view.allTeams ? raw('checked') : ''}> Rezerwy i nieseniorskie</label>
    <label class="check"><input type="checkbox" id="t-allmatches" ${view.allMatches ? raw('checked') : ''}> Licz mecze młodzieżowe</label>
    <span class="grow"></span>
    <button class="btn hide-mobile" id="t-add"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Dodaj drużynę</button>
    <button class="btn" id="t-export" title="Zapisz drużyny i aliasy do pliku JSON">Eksport JSON</button>
    <label class="btn" title="Wczytaj drużyny i aliasy z pliku JSON">Import JSON<input type="file" id="t-import" accept=".json,application/json" hidden></label>
    </div>`);
  if (focusId === 't-q') { const q = $('#t-q', tb); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}

/** Liczba ustawień schowanych w panelu „Opcje” (telefon). */
function moreCount() { return [view.league, view.sort !== 'name', view.allTeams, view.allMatches].filter(Boolean).length; }

function filtered(filter = view.filter, ignoreFilter = false) {
  const q = fold(view.q.trim());
  let list = stats.universe.filter(t => {
    if (view.league && t.league !== view.league) return false;
    if (q && !fold(`${t.name} ${t.town} ${t.league}`).includes(q)) return false;
    return true;
  });
  const p = id => stats.per.get(id);
  const f = ignoreFilter ? filter : view.filter;
  if (f === 'refereed') list = list.filter(t => p(t.id).refereed);
  if (f === 'unrefereed') list = list.filter(t => !p(t.id).refereed);
  if (f === 'visited') list = list.filter(t => p(t.id).visited);
  if (f === 'nocoords') list = list.filter(t => !hasCoords(t));
  const by = {
    name: (a, b) => a.name.localeCompare(b.name, 'pl'),
    town: (a, b) => (a.town || '').localeCompare(b.town || '', 'pl') || a.name.localeCompare(b.name, 'pl'),
    count: (a, b) => p(b.id).count - p(a.id).count || a.name.localeCompare(b.name, 'pl'),
    last: (a, b) => p(b.id).last.localeCompare(p(a.id).last) || a.name.localeCompare(b.name, 'pl'),
  }[view.sort];
  return list.sort(by);
}

function statusChips(t, p) {
  return html`${p.visited ? html`<span class="chip chip-visited" title="Byłem na boisku (gospodarz)">Boisko ✓</span>` : ''}
    ${p.refereed && !p.visited ? html`<span class="chip">Sędziowana</span>` : ''}
    ${!hasCoords(t) ? html`<span class="chip warn">Brak GPS</span>` : ''}
    ${t.isSenior === false ? html`<span class="chip">${t.isReserve ? 'Rezerwy' : 'Nieseniorska'}</span>` : ''}
    ${t.custom ? html`<span class="chip">Własna</span>` : t.edited ? html`<span class="chip">Zmieniona</span>` : ''}`;
}

// ---------- Lista ----------
function renderList() {
  const list = filtered();
  const box = $('#t-list', root);
  if (!baseInfo().teams.length && !stats.teams.length) {
    box.innerHTML = String(html`<div class="card empty">Wczytywanie listy drużyn…</div>`);
    return;
  }
  if (!list.length) { box.innerHTML = String(html`<div class="card empty">Brak drużyn dla wybranych filtrów.</div>`); return; }
  const phone = isPhone(); // tylko widoczny wariant: karty albo tabela
  box.innerHTML = String(html`
    ${phone ? '' : html`<div class="card flush hide-mobile">
      <div class="table-wrap">
        <table class="grid" id="t-table">
          <thead><tr><th>Drużyna</th><th>Liga</th><th class="num">Gosp.</th><th class="num">Gość</th><th>Ostatni mecz</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${list.map(t => { const p = stats.per.get(t.id); return html`
              <tr data-team="${t.id}" tabindex="0" class="${p.visited ? 'row-visited' : ''}">
                <td><strong>${t.name}</strong><div class="muted small">${t.town}</div></td>
                <td class="small">${t.league}</td>
                <td class="num">${p.home.length || ''}</td>
                <td class="num">${p.away.length || ''}</td>
                <td>${p.last ? fmtDate(p.last) : ''}</td>
                <td><span class="chips">${statusChips(t, p)}</span></td>
                <td class="num">${hasCoords(t) ? html`<button class="icon-btn" data-locate="${t.id}" title="Pokaż na mapie" aria-label="Pokaż ${t.name} na mapie">${raw(PIN)}</button>` : html`<button class="btn btn-sm" data-pick="${t.id}">Ustaw na mapie</button>`}</td>
              </tr>`; })}
          </tbody>
        </table>
      </div>
    </div>`}
    ${phone ? html`<div class="group-cards hide-desktop" id="t-cards">
      ${list.map(t => { const p = stats.per.get(t.id); return html`
        <button class="group-card team-card ${p.visited ? 'current' : ''}" data-team="${t.id}">
          <span class="gc-head"><strong>${t.name}</strong><span class="num muted">${p.count ? nMatches(p.count) : ''}</span></span>
          <span class="gc-sub">${[t.town, t.league].filter(Boolean).join(' · ')}</span>
          <span class="chips">${statusChips(t, p)}${p.count ? html`<span class="muted small">gosp. ${p.home.length} · gość ${p.away.length}${p.last ? ` · ${fmtDate(p.last)}` : ''}</span>` : ''}</span>
        </button>`; })}
    </div>` : ''}`);
}

// ---------- Nazwy bez dopasowania (aliasy) ----------
function renderUnresolved() {
  const box = $('#t-unres', root);
  const ignored = Object.entries(effectiveAliases()).filter(([, a]) => a.teamId === null);
  const list = stats.unresolved;
  if (!list.length && !ignored.length) { box.hidden = true; return; }
  box.hidden = false;
  const limit = isPhone() ? Infinity : 6; // na telefonie osobna zakładka „Nazwy” – pokazujemy wszystko
  const shown = view.showAllUnres ? list : list.slice(0, limit);
  box.innerHTML = String(html`
    <div class="card-head"><h3>Nazwy z meczów bez dopasowania <span class="muted">(${list.length})</span></h3>
      <span class="muted small">Przypisz nazwę z arkusza do drużyny – zapamiętam to jako alias. „Pomiń” dla drużyn spoza listy (np. młodzież, inne województwo).</span></div>
    <div class="unres-list">
      ${shown.map(u => { const c = u.candidates[0]?.team; return html`
        <div class="unres-row" data-name="${u.name}">
          <div><strong>${u.name}</strong><div class="muted small">${u.home ? `gospodarz ${u.home}×` : ''}${u.home && u.away ? ' · ' : ''}${u.away ? `gość ${u.away}×` : ''}</div></div>
          <div class="row unres-actions">
            ${c ? html`<button class="btn btn-sm btn-accent" data-alias-to="${c.id}" title="Przypisz do: ${teamLabel(c)}">→ ${c.name}?</button>` : ''}
            <button class="btn btn-sm" data-assign>Przypisz…</button>
            <button class="btn btn-sm" data-new-from title="Dodaj jako nową drużynę">Nowa</button>
            <button class="btn btn-sm" data-ignore>Pomiń</button>
          </div>
        </div>`; })}
    </div>
    ${list.length > limit ? html`<button class="btn btn-sm" id="t-unres-more">${view.showAllUnres ? 'Zwiń' : `Pokaż wszystkie (${list.length})`}</button>` : ''}
    ${ignored.length ? html`<details class="small"><summary>Pominięte nazwy (${ignored.length})</summary>
      <div class="chips" style="margin-top:6px">${ignored.map(([k, a]) => html`<span class="chip">${a.name || k}<button class="chip-x" data-unignore="${k}" aria-label="Cofnij pominięcie ${a.name || k}">×</button></span>`)}</div></details>` : ''}`);
}

// ---------- Panel: bez współrzędnych ----------
function renderNoCoords() {
  const box = $('#t-nocoords', root);
  const list = stats.noCoords;
  const visitedFirst = [...list].sort((a, b) => Number(stats.per.get(b.id).visited) - Number(stats.per.get(a.id).visited) || a.name.localeCompare(b.name, 'pl'));
  box.classList.toggle('empty-panel', !list.length);
  box.innerHTML = String(html`
    <button class="sheet-handle hide-desktop" id="t-sheet-toggle" aria-expanded="${box.classList.contains('open')}">
      <span>Bez współrzędnych: <strong>${list.length}</strong></span><span class="muted small">${box.classList.contains('open') ? 'zwiń' : 'rozwiń'}</span>
    </button>
    <div class="nocoords-body">
      <h3 class="hide-mobile">Bez współrzędnych <span class="muted">(${list.length})</span></h3>
      ${list.length ? html`<p class="muted small">Wybierz „Ustaw”, a potem kliknij na mapie położenie boiska.</p>
        <div class="nocoords-list">${visitedFirst.map(t => html`
          <div class="nc-row ${view.pickId === t.id ? 'picking' : ''}">
            <div><strong>${t.name}</strong><div class="muted small">${[t.town, t.league].filter(Boolean).join(' · ')}${stats.per.get(t.id).visited ? ' · byłem tu' : ''}</div></div>
            <button class="btn btn-sm ${view.pickId === t.id ? 'btn-accent' : ''}" data-pick="${t.id}">${view.pickId === t.id ? 'Kliknij mapę…' : 'Ustaw'}</button>
          </div>`)}</div>`
        : html`<p class="muted small">Wszystkie drużyny mają współrzędne. Położenia to środek miejscowości lub dzielnicy – możesz je poprawić w szczegółach drużyny („Wybierz na mapie”).</p>`}
    </div>`);
}

// ---------- Mapa (Leaflet, ładowany na żądanie) ----------
let leafletReady = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletReady ??= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = 'vendor/leaflet/leaflet.js';
    s.onload = () => resolve(window.L);
    s.onerror = () => { leafletReady = null; reject(new Error('Nie udało się wczytać biblioteki mapy')); };
    document.head.appendChild(s);
  });
  return leafletReady;
}

let map = null, mapEl = null, layerAll = null, layerVisited = null, fitted = false, markers = new Map();
let resizeObs = null, onNetChange = null;

/** Sprząta mapę: Leaflet, obserwator rozmiaru, nasłuchy online/offline (bez tego stary widok zostaje w pamięci). */
function destroyMap() {
  // Usunięcie z opóźnieniem: Leaflet kończy animację przybliżenia timerem (250 ms) i odwołuje się do usuniętych warstw.
  if (map) { const old = map; old.off(); setTimeout(() => old.remove(), 300); }
  map = null; mapEl = null; layerAll = null; layerVisited = null;
  markers.clear();
  resizeObs?.disconnect(); resizeObs = null;
  if (onNetChange) { window.removeEventListener('online', onNetChange); window.removeEventListener('offline', onNetChange); onNetChange = null; }
}
/** Wywoływane przez router przy wyjściu z zakładki. */
export function destroy() { destroyMap(); stats = null; }
function renderMap() {
  renderLegend();
  const el = $('#t-map', root);
  if (!el) return;
  loadLeaflet().then(L => {
    if (!el.isConnected) return;
    if (mapEl !== el) initMap(L, el);
    drawMarkers(L);
    paintPick();
  }).catch(e => { el.innerHTML = `<div class="empty">${e.message}</div>`; });
}

function initMap(L, el) {
  destroyMap();
  mapEl = el; fitted = false;
  map = L.map(el, { zoomControl: true, attributionControl: true, preferCanvas: false }).setView([50.3, 19.1], 9);
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(map);
  const offline = $('#t-map-offline', root);
  let tileErrors = 0;
  const paintOffline = () => { offline.hidden = navigator.onLine && tileErrors < 3; };
  tiles.on('tileerror', () => { tileErrors++; paintOffline(); });
  tiles.on('tileload', () => { tileErrors = 0; paintOffline(); });
  onNetChange = paintOffline;
  window.addEventListener('online', onNetChange);
  window.addEventListener('offline', onNetChange);
  paintOffline();
  layerAll = L.layerGroup().addTo(map);
  layerVisited = L.layerGroup().addTo(map);
  map.on('click', e => {
    if (!view.pickId) return;
    const t = effectiveTeams().find(x => x.id === view.pickId);
    view.pickId = null;
    if (!t) return;
    saveTeamOverlay(t.id, { lat: round5(e.latlng.lat), lng: round5(e.latlng.lng) });
    toast(`Zapisano położenie: ${t.name}`);
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-popup-team]');
    if (b) { map.closePopup(); openTeamDialog(b.dataset.popupTeam); }
  });
  // Mapa w ukrytym / zmienionym kontenerze (obrót telefonu, panel boczny) – przelicz rozmiar.
  resizeObs = new ResizeObserver(() => map?.invalidateSize());
  resizeObs.observe(el);
}
const round5 = x => Math.round(x * 1e5) / 1e5;

/** Drużyny z tymi samymi współrzędnymi (środek miasta) rozsuwamy po okręgu, żeby każdą dało się kliknąć. */
function spread(teams) {
  const groups = new Map();
  for (const t of teams) {
    const k = `${t.lat.toFixed(4)},${t.lng.toFixed(4)}`;
    (groups.get(k) || groups.set(k, []).get(k)).push(t);
  }
  const pos = new Map();
  for (const g of groups.values()) {
    g.forEach((t, i) => {
      if (g.length === 1) { pos.set(t.id, [t.lat, t.lng]); return; }
      const a = (2 * Math.PI * i) / g.length, r = 0.004 + 0.0006 * g.length;
      pos.set(t.id, [t.lat + r * Math.sin(a) * 0.65, t.lng + r * Math.cos(a)]);
    });
  }
  return pos;
}

function drawMarkers(L) {
  layerAll.clearLayers(); layerVisited.clearLayers(); markers.clear();
  const list = filtered().filter(hasCoords);
  const pos = spread(list);
  for (const t of list) {
    const p = stats.per.get(t.id);
    const visited = p.visited;
    const m = L.circleMarker(pos.get(t.id), {
      radius: visited ? 9 : 6,
      weight: 2,
      className: visited ? 'mk mk-visited' : p.refereed ? 'mk mk-refereed' : 'mk mk-all',
      fillOpacity: 1,
    });
    m.bindTooltip(t.name, { direction: 'top', offset: [0, -8] });
    m.bindPopup(() => popupHtml(t), { maxWidth: 300, minWidth: 220 });
    (visited ? layerVisited : layerAll).addLayer(m);
    markers.set(t.id, m);
  }
  if (view.layers.all) layerAll.addTo(map); else layerAll.remove();
  if (view.layers.visited) layerVisited.addTo(map); else layerVisited.remove();
  if (!fitted && list.length) {
    map.fitBounds(L.latLngBounds(list.map(t => pos.get(t.id))), { padding: [24, 24], maxZoom: 12 });
    fitted = true;
  }
}

function popupHtml(t) {
  const p = stats.per.get(t.id);
  const opp = m => splitTeams(m.teams).away;
  return String(html`<div class="map-popup">
    <strong>${t.name}</strong>
    <div class="muted small">${[t.town, t.league].filter(Boolean).join(' · ')}</div>
    ${p.visited ? html`
      <div class="mp-sum"><b>${nMatches(p.home.length)}</b> jako gospodarz${p.homeKm ? ` · ${fmtKm(p.homeKm)}` : ''} · ${fmtMoney(p.homeEarn)}</div>
      <ul class="mp-list">${p.home.slice(-8).reverse().map(m => html`<li>${fmtDate(m.date)} – vs ${opp(m)} <span class="muted">(${m.role || 'brak roli'})</span></li>`)}</ul>
      ${p.home.length > 8 ? html`<div class="muted small">…i ${p.home.length - 8} wcześniejszych</div>` : ''}`
      : html`<div class="mp-sum muted">${p.away.length ? `Sędziowałem tylko na wyjeździe (${p.away.length}×) – boisko nieodwiedzone.` : 'Jeszcze tu nie sędziowałem.'}</div>`}
    ${p.visited && p.away.length ? html`<div class="muted small">Jako gość: ${p.away.length}×</div>` : ''}
    ${t.geo === 'town' || t.geo === 'district' ? html`<div class="muted small">Położenie przybliżone (${t.geo === 'district' ? 'dzielnica' : 'miejscowość'})</div>` : ''}
    <button class="btn btn-sm" data-popup-team="${t.id}" style="margin-top:6px">Szczegóły i edycja</button>
  </div>`);
}

function renderLegend() {
  const inMap = filtered().filter(hasCoords);
  const nVisited = inMap.filter(t => stats.per.get(t.id).visited).length;
  $('#t-legend', root).innerHTML = String(html`
    <label class="check"><input type="checkbox" data-layer="all" ${view.layers.all ? raw('checked') : ''}>
      <span class="lg-dot mk-all"></span> Wszystkie drużyny <span class="muted">${inMap.length - nVisited}</span></label>
    <span class="lg-note"><span class="lg-dot mk-refereed"></span> sędziowana na wyjeździe</span>
    <label class="check"><input type="checkbox" data-layer="visited" ${view.layers.visited ? raw('checked') : ''}>
      <span class="lg-dot big mk-visited"></span> Byłem na boisku (gospodarz) <span class="muted">${nVisited}</span></label>
    <span class="lg-note small">Pinezka = środek miejscowości/dzielnicy (OSM); dokładne boisko ustawisz w szczegółach drużyny.</span>`);
}

function paintPick() {
  const banner = $('#t-pick', root);
  const wrap = $('#t-map-wrap', root);
  const t = view.pickId && effectiveTeams().find(x => x.id === view.pickId);
  wrap.classList.toggle('picking', !!t);
  banner.hidden = !t;
  if (t) banner.innerHTML = String(html`Kliknij na mapie położenie boiska: <strong>${t.name}</strong> <button class="btn btn-sm" id="t-pick-cancel">Anuluj</button>`);
}

function startPick(id) {
  view.pickId = id;
  setTab('map');
  renderNoCoords();
  paintPick();
  $('#t-map-wrap', root).scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#t-nocoords', root).classList.remove('open');
}

function locate(id) {
  const m = markers.get(id);
  if (!m || !map) return;
  setTab('map');
  $('#t-map-wrap', root).scrollIntoView({ behavior: 'smooth', block: 'center' });
  map.setView(m.getLatLng(), Math.max(map.getZoom(), 12));
  m.openPopup();
}

// ---------- Zdarzenia ----------
function bindStatic() {
  const v = $('#t-view', root);
  const onSearch = debounce(() => { renderList(); renderMap(); renderToolbarCounts(); }, 150);
  v.addEventListener('input', e => {
    if (e.target.id === 't-q') { view.q = e.target.value; onSearch(); }
  });
  v.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 't-league') { view.league = t.value; update(); }
    if (t.id === 't-sort') { view.sort = t.value; renderList(); }
    if (t.id === 't-allteams') { view.allTeams = t.checked; update(); }
    if (t.id === 't-allmatches') { view.allMatches = t.checked; update(); }
    if (t.dataset.layer) { view.layers[t.dataset.layer] = t.checked; renderMap(); }
    if (t.id === 't-import' && t.files[0]) {
      try {
        const n = importTeamsOverlay(JSON.parse(await t.files[0].text()), 'merge');
        toast(`Wczytano ${n} ${plural(n, 'wpis', 'wpisy', 'wpisów')} (drużyny i aliasy)`);
      } catch (err) { toast(err.message); }
      t.value = '';
    }
  });
  v.addEventListener('click', e => {
    const b = e.target.closest('button, [data-team]');
    if (!b) return;
    if (b.dataset.filter) { view.filter = b.dataset.filter; update(); return; }
    if (b.dataset.tab) { setTab(b.dataset.tab); return; }
    if (b.id === 't-more-toggle') { view.moreOpen = !view.moreOpen; $('#t-more', root).classList.toggle('open', view.moreOpen); b.setAttribute('aria-expanded', view.moreOpen); return; }
    if (b.id === 't-add-m') { openTeamDialog(null); return; }
    if (b.dataset.pick) { e.stopPropagation(); startPick(b.dataset.pick); return; }
    if (b.dataset.locate) { e.stopPropagation(); locate(b.dataset.locate); return; }
    if (b.id === 't-pick-cancel') { view.pickId = null; renderNoCoords(); paintPick(); return; }
    if (b.id === 't-add') { openTeamDialog(null); return; }
    if (b.id === 't-export') { exportTeams(); return; }
    if (b.id === 't-kpi-unres') { if (isPhone()) setTab('fix'); else $('#t-unres', root).scrollIntoView({ behavior: 'smooth' }); return; }
    if (b.id === 't-unres-more') { view.showAllUnres = !view.showAllUnres; renderUnresolved(); return; }
    if (b.id === 't-sheet-toggle') { $('#t-nocoords', root).classList.toggle('open'); renderNoCoords(); return; }
    if (b.dataset.unignore) { removeAlias(b.dataset.unignore); return; }
    const row = b.closest('.unres-row');
    if (row) {
      const name = row.dataset.name;
      if (b.dataset.aliasTo) { setAlias(aliasKey(name), name, b.dataset.aliasTo); toast(`„${name}” → ${effectiveTeams().find(t => t.id === b.dataset.aliasTo)?.name}`); }
      else if ('assign' in b.dataset) assignDialog(name);
      else if ('newFrom' in b.dataset) openTeamDialog(null, { fromName: name });
      else if ('ignore' in b.dataset) { setAlias(aliasKey(name), name, null); toast(`Pominięto „${name}”`); }
      return;
    }
    if (b.dataset.team) openTeamDialog(b.dataset.team);
  });
  v.addEventListener('keydown', e => {
    const tr = e.target.closest?.('tr[data-team]');
    if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTeamDialog(tr.dataset.team); }
  });
}
function renderToolbarCounts() {
  for (const [k] of FILTERS) {
    const s = $(`#t-toolbar [data-filter="${k}"] .muted`, root);
    if (s) s.textContent = filtered(k, true).length;
  }
}

function exportTeams() {
  const data = {
    app: 'sedziowanie-mecze', kind: 'teams', exportedAt: new Date().toISOString(),
    teamsOverlay: state.teamsOverlay,
    teams: effectiveTeams().map(({ id, name, town, league, lat, lng, isSenior }) => ({ id, name, town, league, lat, lng, isSenior })),
  };
  downloadBlob(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `druzyny-${new Date().toISOString().slice(0, 10)}.json`);
}

// ---------- Dialog: przypisanie nazwy do drużyny ----------
function assignDialog(name) {
  const teams = effectiveTeams();
  const cands = stats.unresolved.find(u => u.name === name)?.candidates || [];
  openDialog({
    title: `Przypisz „${name}”`,
    body: String(html`
      <div class="stack">
        <input type="search" id="as-q" placeholder="Szukaj drużyny…" aria-label="Szukaj drużyny" autocomplete="off">
        <div class="pick-list" id="as-list"></div>
      </div>`),
    footer: String(html`<span class="hint">Alias zadziała dla wszystkich meczów z tą nazwą.</span><span class="spacer"></span><button type="button" class="btn" data-close>Anuluj</button>`),
    onMount(d, close) {
      const q = $('#as-q', d), list = $('#as-list', d);
      const paint = () => {
        const f = fold(q.value.trim());
        const items = f ? teams.filter(t => fold(`${t.name} ${t.town}`).includes(f)) : [...cands.map(c => c.team), ...teams.filter(t => !cands.some(c => c.team.id === t.id))];
        list.innerHTML = String(html`${items.slice(0, 60).map(t => html`<button type="button" class="pick-item" data-id="${t.id}"><strong>${t.name}</strong><span class="muted small">${[t.town, t.league].filter(Boolean).join(' · ')}</span></button>`)}`);
      };
      q.addEventListener('input', paint);
      list.addEventListener('click', e => {
        const b = e.target.closest('[data-id]');
        if (!b) return;
        setAlias(aliasKey(name), name, b.dataset.id);
        toast(`„${name}” → ${teams.find(t => t.id === b.dataset.id)?.name}`);
        close(true);
      });
      paint();
      q.focus();
    },
  });
}

// ---------- Dialog: drużyna (szczegóły, historia, edycja, aliasy) ----------
export function openTeamDialog(id, { fromName = '' } = {}) {
  stats ??= computeTeamStats({ allMatches: view.allMatches, allTeams: view.allTeams });
  const t = id ? effectiveTeams().find(x => x.id === id) : null;
  if (id && !t) return;
  const isNew = !t;
  const p = t ? stats.per.get(t.id) : { home: [], away: [], count: 0, homeKm: 0, homeEarn: 0 };
  const aliases = Object.entries(effectiveAliases()).filter(([, a]) => t && a.teamId === t.id);
  // Nazwy z arkusza rozpoznane automatycznie jako ta drużyna.
  const autoNames = t ? [...new Set([...p.home.map(m => splitTeams(m.teams).home), ...p.away.map(m => splitTeams(m.teams).away)])]
    .filter(n => stats.resolve(n).via === 'auto') : [];
  const history = [...p.home.map(m => ({ m, side: 'Gospodarz' })), ...p.away.map(m => ({ m, side: 'Gość' }))]
    .sort((a, b) => b.m.date.localeCompare(a.m.date));
  const v = t || { name: fromName, town: '', league: '', lat: null, lng: null, isSenior: true };

  openDialog({
    title: isNew ? 'Nowa drużyna' : t.name,
    wide: !isNew,
    body: String(html`
      ${!isNew ? html`<div class="tiles compact">
        <div class="tile"><div class="label">Jako gospodarz</div><div class="value">${p.home.length}</div><div class="sub">${p.home.length ? [p.homeKm ? fmtKm(p.homeKm) : '', fmtMoney(p.homeEarn)].filter(Boolean).join(' · ') : 'boisko nieodwiedzone'}</div></div>
        <div class="tile"><div class="label">Jako gość</div><div class="value">${p.away.length}</div></div>
        <div class="tile"><div class="label">Źródło</div><div class="value small">${t.custom ? 'dodana ręcznie' : '90minut.pl'}</div><div class="sub">${t.edited ? 'zmieniona przez Ciebie' : t.league || ''}</div></div>
      </div>` : ''}
      ${!isNew ? html`
        <h3 class="dlg-h">Historia meczów (${history.length})</h3>
        ${history.length ? html`<div class="hist-cards hide-desktop">${history.map(({ m, side }) => html`
          <div class="hist-row"><span><b>${fmtDate(m.date)}</b> · ${side === 'Gospodarz' ? 'u siebie' : 'na wyjeździe'}<br><span class="small">${m.teams}</span><br><span class="muted small">${[m.role, m.rank, m.km ? `${m.km} km` : ''].filter(Boolean).join(' · ')}</span></span><b class="num">${fmtMoney(m.earnings)}</b></div>`)}</div>
          <div class="table-wrap hide-mobile"><table class="grid compact">
          <thead><tr><th>Data</th><th>Mecz</th><th>Strona</th><th>Rola</th><th>Ranga</th><th class="num">Km</th><th class="num">Netto</th></tr></thead>
          <tbody>${history.map(({ m, side }) => html`<tr><td class="nowrap">${fmtDate(m.date)}</td><td>${m.teams}</td><td>${side}</td><td>${m.role}</td><td>${m.rank}</td><td class="num">${m.km ?? ''}</td><td class="num">${fmtMoney(m.earnings)}</td></tr>`)}</tbody>
        </table></div>` : html`<p class="muted">Brak meczów${view.allMatches ? '' : ' seniorskich'} z tą drużyną.</p>`}
        <h3 class="dlg-h">Aliasy (nazwy z arkusza)</h3>
        <div class="chips" id="tm-aliases">
          ${aliases.map(([k, a]) => html`<span class="chip">${a.name || k}<button type="button" class="chip-x" data-rm-alias="${k}" aria-label="Usuń alias ${a.name || k}">×</button></span>`)}
          ${autoNames.map(n => html`<span class="chip chip-auto" title="Rozpoznane automatycznie">${n}</span>`)}
          ${!aliases.length && !autoNames.length ? html`<span class="muted small">Brak – drużyna nie pojawiła się w meczach.</span>` : ''}
        </div>
        <div class="token-row" style="margin-top:8px">
          <input id="tm-alias" placeholder="np. Zagłębie Sos." aria-label="Nowy alias">
          <button type="button" class="btn" id="tm-alias-add">Dodaj alias</button>
        </div>` : ''}
      ${isNew ? '' : raw(`<details class="edit-details" ${isPhone() ? '' : 'open'}><summary>Dane drużyny i położenie na mapie</summary>`)}
      <div class="form-grid" id="tm-form">
        <div class="field span-2"><label for="tm-name">Nazwa</label><input id="tm-name" name="name" required value="${v.name}"></div>
        <div class="field span-2"><label for="tm-town">Miejscowość / dzielnica</label><input id="tm-town" name="town" value="${v.town || ''}"></div>
        <div class="field span-2"><label for="tm-league">Liga / źródło</label><input id="tm-league" name="league" value="${v.league || ''}"></div>
        <div class="field"><label for="tm-lat">Szerokość (lat)</label><input id="tm-lat" name="lat" inputmode="decimal" placeholder="50.27" value="${v.lat ?? ''}"></div>
        <div class="field"><label for="tm-lng">Długość (lng)</label><input id="tm-lng" name="lng" inputmode="decimal" placeholder="19.13" value="${v.lng ?? ''}"></div>
        <div class="field span-4 row">
          <label class="check"><input type="checkbox" name="isSenior" ${v.isSenior !== false ? raw('checked') : ''}> Drużyna seniorska (wliczana do statystyk)</label>
          <span class="grow"></span>
          <button type="button" class="btn btn-sm" id="tm-pick">${raw(PIN)} Wybierz na mapie</button>
        </div>
        ${!isNew && (t.geo === 'town' || t.geo === 'district') && !t.edited ? html`<p class="span-4 muted small">Współrzędne to środek ${t.geo === 'district' ? 'dzielnicy' : 'miejscowości'} z OpenStreetMap – możesz wskazać dokładne boisko.</p>` : ''}
      </div>
      ${isNew ? '' : raw('</details>')}
    `),
    footer: String(html`
      ${!isNew ? html`<button type="button" class="btn btn-danger" id="tm-del">Usuń</button>` : ''}
      ${!isNew && hasCoords(t) ? html`<button type="button" class="btn" id="tm-locate" title="Pokaż na mapie">${raw(PIN)}<span class="hide-mobile">Na mapie</span></button>` : ''}
      ${!isNew && t.edited ? html`<button type="button" class="btn" id="tm-reset" title="Cofnij moje zmiany tej drużyny">Przywróć z 90minut</button>` : ''}
      <span class="spacer"></span>
      <button type="button" class="btn hide-mobile" data-close>Anuluj</button>
      <button type="button" class="btn btn-accent" id="tm-save">Zapisz</button>`),
    onMount(d, close) {
      const f = { name: $('#tm-name', d), town: $('#tm-town', d), league: $('#tm-league', d), lat: $('#tm-lat', d), lng: $('#tm-lng', d), isSenior: $('[name="isSenior"]', d) };
      const read = () => {
        const num = s => { const x = parseFloat(String(s).replace(',', '.')); return Number.isFinite(x) ? round5(x) : null; };
        return { name: f.name.value.trim(), town: f.town.value.trim(), league: f.league.value.trim(), lat: num(f.lat.value), lng: num(f.lng.value), isSenior: f.isSenior.checked };
      };
      const save = () => {
        const data = read();
        if (!data.name) { f.name.focus(); toast('Podaj nazwę drużyny'); return null; }
        if ((data.lat === null) !== (data.lng === null) || (data.lat !== null && (Math.abs(data.lat) > 90 || Math.abs(data.lng) > 180))) { toast('Podaj obie współrzędne (np. 50.27 i 19.13) albo żadnej'); return null; }
        const tid = t?.id || newTeamId();
        saveTeamOverlay(tid, data);
        if (fromName) setAlias(aliasKey(fromName), fromName, tid);
        return tid;
      };
      $('#tm-save', d).addEventListener('click', () => { if (save()) { toast(isNew ? 'Dodano drużynę' : 'Zapisano'); close(true); } });
      $('#tm-pick', d).addEventListener('click', () => {
        const tid = save();
        if (!tid) return;
        close(true);
        if (location.hash !== '#/druzyny') location.hash = '#/druzyny';
        setTimeout(() => startPick(tid), 50);
      });
      $('#tm-del', d)?.addEventListener('click', async () => {
        close(false);
        if (await confirmDialog(`Usunąć „${t.name}” z listy? ${t.custom ? '' : 'Drużynę z 90minut można później przywrócić importem kopii.'}`, { title: 'Usuń drużynę', okText: 'Usuń', danger: true })) {
          deleteTeamOverlay(t.id);
          toast('Usunięto drużynę');
        }
      });
      $('#tm-locate', d)?.addEventListener('click', () => {
        close(false);
        if (location.hash !== '#/druzyny') location.hash = '#/druzyny';
        setTimeout(() => locate(t.id), 80);
      });
      $('#tm-reset', d)?.addEventListener('click', () => { resetTeamOverlay(t.id); toast('Przywrócono dane z 90minut'); close(true); });
      $('#tm-alias-add', d)?.addEventListener('click', () => {
        const name = $('#tm-alias', d).value.trim();
        if (!name) return;
        setAlias(aliasKey(name), name, t.id);
        toast(`Dodano alias „${name}”`);
        close(true);
        setTimeout(() => openTeamDialog(t.id), 0);
      });
      d.addEventListener('click', e => {
        const k = e.target.closest('[data-rm-alias]')?.dataset.rmAlias;
        if (!k) return;
        removeAlias(k);
        close(true);
        setTimeout(() => openTeamDialog(t.id), 0);
      });
      if (isNew) f.name.focus();
    },
  });
}
