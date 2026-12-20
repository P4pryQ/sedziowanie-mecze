// Test end-to-end w Chrome/Edge headless: node tests/e2e.test.mjs
// CRUD meczu, trwałość w IndexedDB, rozliczenie, import xlsx przez UI, raport, podsumowania, offline (SW).
import assert from 'node:assert/strict';
import { sleep, startServer, launchChrome } from '../tools/cdp.mjs';

const server = await startServer();
const chrome = await launchChrome();
const page = await chrome.openPage();
const { send, evaluate, waitFor } = page;
const step = msg => console.log('✓', msg);

async function go(hash, reload = false) {
  if (reload) {
    await send('Page.navigate', { url: 'about:blank' });
    await send('Page.navigate', { url: `${server.base}/?noseed${hash}` });
    await waitFor(`document.documentElement.dataset.ready === '1' && document.querySelector('#view .view')`, `wczytanie ${hash}`);
    await sleep(200);
  } else {
    await evaluate(`location.hash = ${JSON.stringify(hash)};`);
    await sleep(150);
  }
}
const key = k => evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true }));`);

try {
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await go('#/mecze', true);
  assert.match(await evaluate(`return document.querySelector('#m-table').textContent`), /Brak meczów/);
  step('pusty stan listy');

  // --- Dodanie meczu przez skrót N ---
  await key('n');
  await sleep(100);
  assert.equal(await evaluate(`return document.getElementById('dialog').open`), true);
  await evaluate(`
    const f = document.querySelector('#dialog form');
    f.elements.date.value = '2025-10-04'; f.elements.date.dispatchEvent(new Event('input'));
    f.elements.time.value = '15:00';
    f.elements.home.value = 'Orzeł'; f.elements.away.value = 'Sokół';
    f.elements.competition.value = 'IV liga';
    f.elements.distanceKm.value = '10.4';
    f.elements.earnings.value = '320';
    [...f.elements.role].find(r => r.value === 'Główny').checked = true;
    [...f.elements.payment].find(r => r.value === 'Przelew').checked = true;`);
  assert.equal(await evaluate(`return document.getElementById('f-day').value`), 'sobota');
  step('formularz: automatyczny dzień tygodnia');
  await evaluate(`document.querySelector('#dialog [data-save]').click()`);
  await sleep(300);
  assert.equal(await evaluate(`return document.querySelectorAll('#m-table tbody tr[data-id]').length`), 1);
  step('dodanie meczu');

  // --- Drugi mecz: gotówka ---
  await key('n'); await sleep(100);
  await evaluate(`
    const f = document.querySelector('#dialog form');
    f.elements.date.value = '2025-10-12';
    f.elements.home.value = 'Iskra'; f.elements.away.value = 'Unia';
    f.elements.earnings.value = '90';
    [...f.elements.role].find(r => r.value === 'Asystent').checked = true;
    [...f.elements.payment].find(r => r.value === 'Gotówka').checked = true;
    f.requestSubmit();`);
  await sleep(300);

  // --- Trwałość po przeładowaniu ---
  await go('#/mecze', true);
  assert.equal(await evaluate(`return document.querySelectorAll('#m-table tbody tr[data-id]').length`), 2);
  step('dane przetrwały przeładowanie (IndexedDB)');

  // --- Edycja ---
  await evaluate(`document.querySelector('#m-table tbody tr[data-id] td.teams').click()`);
  await sleep(100);
  await evaluate(`const f = document.querySelector('#dialog form'); f.elements.earnings.value = '95'; f.requestSubmit();`);
  await sleep(300);
  assert.match(await evaluate(`return document.querySelector('#m-table').textContent`), /95,00/);
  step('edycja meczu');

  // --- Rozliczenia ---
  await go('#/rozliczenia?m=2025-10', true);
  const tiles = await evaluate(`return document.querySelector('.tiles').innerText.replace(/\\s+/g, ' ')`);
  assert.match(tiles, /Przelew \(wyliczony\) 320,00 zł 1 mecz/);
  assert.match(tiles, /Gotówka 95,00 zł 1 mecz/);
  assert.match(tiles, /Łącznie 415,00 zł 2 mecze/);
  await evaluate(`const i = document.getElementById('s-received'); i.value = '300'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change'));`);
  await sleep(700);
  assert.match(await evaluate(`return document.getElementById('s-diff').textContent`), /−20,00/);
  await evaluate(`document.querySelector('[data-check]').click()`);
  await sleep(300);
  assert.match(await evaluate(`return document.querySelector('.check-list').textContent`), /Odhaczono|Zgodny/);
  assert.equal(await evaluate(`return document.querySelector('[data-status]').value`), 'Zgodny');
  step('rozliczenie: różnica −20 zł, odhaczenie ustawia status Zgodny');

  // --- Import xlsx przez UI ---
  await go('#/dane');
  await evaluate(`
    const serial = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
    const aoa = [
      ['Data meczu','Dzień tygodnia','Godzina meczu','Drużyny','Rozgrywki / Liga','Ranga meczu','Rola','Dystans przebiegnięty (km)','Zarobek netto (zł)','Forma płatności'],
      [serial(2024,9,7),'sobota',0.625,'A – B','Klasa okręgowa','Seniorzy','Główny',10,250,'Przelew'],
      [serial(2024,9,8),'niedziela',0.5,'C – D','A klasa','Seniorzy','Asystent',7,130,'Gotówka'],
      ['24/25','','','','','','',17,380,''],
      [serial(2025,10,4),'sobota',0.625,'Orzeł – Sokół','IV liga','Seniorzy','Główny',10.4,320,'Przelew'],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Mecze');
    const data = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([data], 'Sedziowane_mecze1.xlsx');
    const dt = new DataTransfer(); dt.items.add(file);
    const input = document.getElementById('d-file'); input.files = dt.files;
    input.dispatchEvent(new Event('change'));`);
  await sleep(500);
  const imp = await evaluate(`return document.getElementById('d-import').innerText.replace(/\\s+/g, ' ')`);
  assert.match(imp, /Mecze do importu 3/);
  assert.match(imp, /podsumowanie sezonu \(24\/25\)/);
  step('podgląd importu: 3 mecze, wiersz „24/25” pominięty');
  await evaluate(`document.getElementById('i-go').click()`);
  await sleep(500);
  assert.equal(await evaluate(`return location.hash`), '#/mecze');
  assert.equal(await evaluate(`return document.querySelectorAll('#m-table tbody tr[data-id]').length`), 4, '2 istniejące + 2 nowe (1 duplikat pominięty)');
  step('import: dodano 2, duplikat pominięty');

  // --- Podsumowania ---
  await go('#/podsumowania');
  await evaluate(`document.querySelector('#p-season').value = ''; document.querySelector('#p-season').dispatchEvent(new Event('change'))`);
  await sleep(100);
  await evaluate(`document.querySelector('[data-mode="season"]').click()`);
  await sleep(100);
  const seasons = await evaluate(`return [...document.querySelectorAll('#p-table tbody tr')].map(t => t.cells[0].textContent.trim().slice(0, 15))`);
  assert.deepEqual(seasons, ['Sezon 2025/2026', 'Sezon 2024/2025']);
  await evaluate(`document.querySelector('[data-mode="round"]').click()`);
  await sleep(100);
  assert.equal(await evaluate(`return document.querySelectorAll('#p-table tbody tr').length`), 2);
  step('podsumowania sezonów i rund');

  // --- Raport (druk zablokowany) ---
  await evaluate(`window.print = () => { window.__printed = true; };`);
  await evaluate(`document.querySelector('[data-mode="month"]').click()`);
  await sleep(100);
  await evaluate(`document.querySelector('[data-print]').click()`);
  await sleep(200);
  assert.equal(await evaluate(`return window.__printed`), true);
  assert.match(await evaluate(`return document.getElementById('print-root').textContent`), /Raport miesięczny/);
  step('raport PDF – treść wygenerowana, okno druku wywołane');

  // --- Eksport (bez zapisu na dysk) ---
  await evaluate(`
    const ex = await import('./js/exporter.js');
    URL.createObjectURL = () => 'blob:x';
    HTMLAnchorElement.prototype.click = function () { window.__downloads = (window.__downloads || []).concat(this.download); };
    ex.exportJson(); ex.exportCsv(); await ex.exportXlsx();`);
  const dl = await evaluate(`return window.__downloads`);
  assert.equal(dl.length, 3, 'pobrania: ' + JSON.stringify(dl));
  assert.ok(dl[2].endsWith('.xlsx'));
  step('eksport JSON, CSV i XLSX');

  // --- Obieg: eksport XLSX → import → te same mecze ---
  const rt = await evaluate(`
    const ex = await import('./js/exporter.js');
    const im = await import('./js/importer.js');
    const { state } = await import('./js/store.js');
    const data = XLSX.write(ex.buildWorkbook(), { type: 'array', bookType: 'xlsx' });
    const r = await im.readFile(new File([data], 'export.xlsx'));
    const a = im.analyzeSheet(r.wb, im.defaultSheet(r.sheetNames));
    const p = im.buildPreview(a, a.mapping);
    const pick = m => [m.date, m.time, m.teams, m.role, m.distanceKm, m.earnings, m.payment, m.transferStatus].join('|');
    return { same: JSON.stringify(p.matches.map(pick)) === JSON.stringify(state.matches.map(pick)), n: p.matches.length, sheets: r.sheetNames };`);
  assert.equal(rt.same, true, 'eksport → import zachowuje dane');
  assert.deepEqual(rt.sheets, ['Mecze', 'Podsumowanie', 'Rozliczenia']);
  step(`obieg XLSX: ${rt.n} meczów bez zmian (w tym płatność i status)`);

  // --- Offline (service worker) ---
  const swReady = await evaluate(`await navigator.serviceWorker.ready; return !!navigator.serviceWorker.controller || 'pending'`);
  await go('#/mecze', true); // strona pod kontrolą SW
  assert.equal(await evaluate(`return !!navigator.serviceWorker.controller`), true, 'SW kontroluje stronę');
  await send('Network.enable');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await go('#/podsumowania', true);
  assert.equal(await evaluate(`return document.querySelectorAll('#p-table tbody tr').length > 0 && !document.getElementById('offline-badge').hidden`), true);
  step(`offline: aplikacja wczytana z cache SW (ready: ${swReady})`);
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // --- Dane startowe z arkusza (data/mecze.json) ---
  const before = await evaluate(`const { state } = await import('./js/store.js'); return state.matches.length`);
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: `${server.base}/#/mecze` });
  await waitFor(`document.documentElement.dataset.ready === '1'`, 'start z arkuszem');
  const seeded = await evaluate(`const { state } = await import('./js/store.js'); return state.matches.length`);
  const seedTotal = JSON.parse(await (await fetch(`${server.base}/data/mecze.json`)).text()).matches.length;
  assert.equal(seeded, before + seedTotal, 'wczytano wszystkie mecze z arkusza');
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: `${server.base}/#/mecze` });
  await waitFor(`document.documentElement.dataset.ready === '1'`, 'ponowny start');
  assert.equal(await evaluate(`const { state } = await import('./js/store.js'); return state.matches.length`), seeded, 'ponowne uruchomienie nie dubluje');
  step(`dane z arkusza: +${seedTotal} meczów, bez duplikatów przy kolejnym starcie`);

  // --- Formularz: listy rangi/rozgrywek i podpowiedź płatności wg gospodarza ---
  await key('n'); await sleep(150);
  const ranks = await evaluate(`return [...document.querySelectorAll('#f-rank option')].map(o => o.value).filter(Boolean)`);
  assert.deepEqual(ranks, ['Seniorzy', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'E1', 'E2']);
  const compsFor = async r => evaluate(`const s = document.getElementById('f-rank'); s.value = ${JSON.stringify(r)}; s.dispatchEvent(new Event('change', { bubbles: true }));
    return [...document.querySelectorAll('#f-comp option')].map(o => o.value).filter(Boolean)`);
  assert.deepEqual(await compsFor('Seniorzy'), ['V liga', 'Klasa Okręgowa', 'A Klasa', 'B Klasa', 'Sparing']);
  assert.deepEqual(await compsFor('C1'), ['I liga', 'II liga', 'III liga', 'IV liga', 'V liga', 'VI liga', 'Sparing']);
  step('listy: ranga (11) i rozgrywki zależne od rangi');
  const hostPay = async host => evaluate(`const f = document.querySelector('#dialog form');
    [...f.elements.payment].find(r => r.value === 'Gotówka').checked = false;
    f.elements.home.value = ${JSON.stringify(host)}; f.elements.home.dispatchEvent(new Event('input'));
    return { pay: f.elements.payment.value, hint: document.getElementById('pay-hint').textContent }`);
  let hp = await hostPay('Unia Ząbkowice');
  assert.equal(hp.pay, 'Przelew'); assert.match(hp.hint, /jak w meczu u tego gospodarza/);
  hp = await hostPay('Iskra');           // gospodarz meczu „Iskra – Unia” z gotówką (dodany wyżej w teście)
  assert.equal(hp.pay, 'Gotówka');
  hp = await hostPay('Nowy Klub Testowy');
  assert.equal(hp.hint, '');
  step('podpowiedź płatności wg gospodarza (Przelew / Gotówka / brak historii)');
  await evaluate(`document.getElementById('dialog').close()`);

  // --- Drużyny i boiska ---
  await go('#/druzyny');
  await waitFor(`document.querySelectorAll('#t-map .leaflet-interactive').length > 100`, 'pinezki na mapie', 20000);
  const kpi = async () => evaluate(`const { computeTeamStats } = await import('./js/teams.js');
    const s = computeTeamStats(); const text = document.getElementById('t-kpi').innerText;
    const bad = [...s.per.values()].filter(p => p.visited !== p.home.length > 0 || p.home.some(m => m.rank !== 'Seniorzy')).length;
    return { refereed: s.refereed, visited: s.visited, n: s.universe.length, text, bad, unres: s.unresolved.map(u => u.name) }`);
  let k = await kpi();
  assert.ok(k.n > 100 && k.visited > 10 && k.refereed > k.visited);
  assert.ok(k.text.includes(`${k.refereed} / ${k.n}`) && k.text.includes(`${k.visited} / ${k.n}`), 'KPI w widoku');
  assert.equal(k.bad, 0, 'odwiedzone = tylko gospodarz, tylko mecze seniorskie');
  assert.equal(await evaluate(`return document.querySelectorAll('#t-map .mk-visited').length`), k.visited, 'warstwa „byłem na boisku”');
  step(`drużyny: sędziowane ${k.refereed}/${k.n}, odwiedzone boiska ${k.visited}/${k.n}, pinezki na mapie`);

  // Mecz z nieznaną nazwą gospodarza → przypisanie przez dialog → KPI rośnie.
  await evaluate(`const s = await import('./js/store.js'); await s.saveMatch({ date: '2026-12-13', teams: 'Węgiel Testowy vs Carbo Gliwice', rank: 'Seniorzy', competition: 'Sparing', role: 'Główny', earnings: 100 });`);
  await sleep(200);
  k = await kpi();
  assert.ok(k.unres.includes('Węgiel Testowy'));
  await evaluate(`document.getElementById('t-unres-more')?.click()`); await sleep(100);
  await evaluate(`[...document.querySelectorAll('.unres-row')].find(r => r.dataset.name === 'Węgiel Testowy').querySelector('[data-assign]').click()`);
  await sleep(150);
  await evaluate(`const q = document.getElementById('as-q'); q.value = 'Szombierki'; q.dispatchEvent(new Event('input'));
    document.querySelector('#as-list .pick-item').click();`);
  await sleep(200);
  const k2 = await kpi();
  assert.ok(!k2.unres.includes('Węgiel Testowy'), 'alias usuwa nazwę z listy bez dopasowania');
  assert.equal(k2.visited, k.visited + 1, 'gospodarz przypisany aliasem = nowe odwiedzone boisko');
  assert.ok(k2.refereed >= k.refereed + 1);
  const szomb = await evaluate(`const { computeTeamStats } = await import('./js/teams.js'); const s = computeTeamStats();
    const t = s.teams.find(t => t.name === 'Szombierki Bytom'); const c = s.teams.find(t => t.name === 'Carbo Gliwice');
    return { home: s.per.get(t.id).home.length, carboAway: s.per.get(c.id).away.length, carboVisited: s.per.get(c.id).visited }`);
  assert.equal(szomb.home, 1); assert.equal(szomb.carboAway >= 1, true);
  step('alias przez UI: „Węgiel Testowy” → Szombierki Bytom (gospodarz liczy się jako odwiedzone boisko)');

  // „Pomiń” i cofnięcie
  const firstUnres = await evaluate(`return document.querySelector('.unres-row')?.dataset.name || ''`);
  if (firstUnres) {
    await evaluate(`document.querySelector('.unres-row [data-ignore]').click()`); await sleep(150);
    assert.ok(!(await kpi()).unres.includes(firstUnres));
    await evaluate(`document.querySelector('[data-unignore]').click()`); await sleep(150);
    assert.ok((await kpi()).unres.includes(firstUnres));
  }

  // Filtr „Odwiedzone”
  await evaluate(`document.querySelector('[data-filter="visited"]').click()`); await sleep(150);
  assert.equal(await evaluate(`return document.querySelectorAll('#t-table tbody tr').length`), k2.visited);
  await evaluate(`document.querySelector('[data-filter="all"]').click()`); await sleep(150);

  // Nowa drużyna bez współrzędnych → panel „bez współrzędnych” → kliknięcie na mapie ustawia położenie.
  await evaluate(`document.getElementById('t-add').click()`); await sleep(150);
  await evaluate(`document.getElementById('tm-name').value = 'Boisko Testowe'; document.getElementById('tm-town').value = 'Testowo'; document.getElementById('tm-save').click();`);
  await sleep(200);
  assert.match(await evaluate(`return document.getElementById('t-nocoords').innerText`), /Boisko Testowe/);
  await evaluate(`[...document.querySelectorAll('#t-nocoords [data-pick]')][0].click()`); await sleep(300);
  assert.equal(await evaluate(`return !document.getElementById('t-pick').hidden`), true, 'tryb wskazywania na mapie');
  await evaluate(`const m = document.getElementById('t-map'); const r = m.getBoundingClientRect();
    const o = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    m.dispatchEvent(new MouseEvent('mousedown', o)); m.dispatchEvent(new MouseEvent('mouseup', o)); m.dispatchEvent(new MouseEvent('click', o));`);
  await sleep(300);
  const placed = await evaluate(`const { effectiveTeams } = await import('./js/teams.js'); const t = effectiveTeams().find(t => t.name === 'Boisko Testowe'); return [t.lat, t.lng]`);
  assert.ok(placed.every(Number.isFinite) && placed[0] > 49 && placed[0] < 52, `współrzędne z mapy: ${placed}`);
  step('nowa drużyna: panel „bez współrzędnych” → wskazanie na mapie');

  // Edycja drużyny z listy i przywrócenie
  const edited = await evaluate(`const { effectiveTeams } = await import('./js/teams.js'); const t = effectiveTeams().find(t => t.name === 'Carbo Gliwice');
    document.querySelector('#t-table tr[data-team="' + t.id + '"]').click(); await new Promise(r => setTimeout(r, 150));
    const h = document.querySelector('#dialog').innerText.includes('Historia meczów');
    document.getElementById('tm-lat').value = '50,3'; document.getElementById('tm-lng').value = '18,67'; document.getElementById('tm-save').click();
    await new Promise(r => setTimeout(r, 150));
    const after = effectiveTeams().find(x => x.id === t.id);
    return { h, lat: after.lat, lng: after.lng, edited: after.edited }`);
  assert.deepEqual(edited, { h: true, lat: 50.3, lng: 18.67, edited: true });
  const bk = await evaluate(`const { backupObject } = await import('./js/store.js'); const b = backupObject(); return Object.keys(b.teamsOverlay.teams).length + Object.keys(b.teamsOverlay.aliases).length`);
  assert.ok(bk >= 3, 'drużyny i aliasy w kopii zapasowej');
  step('edycja drużyny (współrzędne z przecinkiem), historia meczów, kopia zapasowa');

  // Mapa offline: komunikat, pinezki zostają
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await go('#/druzyny', true);
  await waitFor(`document.querySelectorAll('#t-map .leaflet-interactive').length > 100`, 'pinezki offline', 20000);
  assert.equal(await evaluate(`return !document.getElementById('t-map-offline').hidden`), true, 'komunikat o kafelkach offline');
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  step('mapa offline: Leaflet z cache SW, pinezki widoczne, komunikat o kafelkach');

  // --- Widok mobilny ---
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 1, mobile: true });
  await go('#/mecze', true);
  assert.equal(await evaluate(`return document.querySelectorAll('#m-table tr').length`), 0, 'na telefonie tabela nie jest budowana');
  assert.ok(await evaluate(`return document.querySelectorAll('.match-card').length`) > 100);
  assert.equal(await evaluate(`return getComputedStyle(document.getElementById('fab')).display`), 'flex');
  step('Android: karty, dolna nawigacja, FAB');
  await go('#/druzyny', true);
  await waitFor(`document.querySelectorAll('#t-map .leaflet-interactive').length > 100`, 'mapa na telefonie', 20000);
  const mob = await evaluate(`return { cards: document.querySelectorAll('.team-card').length, table: document.querySelector('#t-table') ? 'zbudowana' : 'none',
    mapH: document.getElementById('t-map').getBoundingClientRect().height, navItems: document.querySelectorAll('#nav a').length }`);
  assert.ok(mob.cards > 100 && mob.table === 'none' && mob.mapH > 250 && mob.navItems === 6, JSON.stringify(mob));
  step('Android: drużyny jako karty, mapa na pełną szerokość, 6 pozycji w dolnej nawigacji');
  const tabs = await evaluate(`const vis = s => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; };
    const r = { map: [vis('#t-map'), vis('#t-list .team-card')] };
    document.querySelector('#t-tabs [data-tab="list"]').click(); r.list = [vis('#t-map'), vis('#t-list .team-card')];
    document.querySelector('#t-tabs [data-tab="fix"]').click(); r.fix = [vis('#t-map'), vis('#t-unres')];
    document.querySelector('#t-tabs [data-tab="map"]').click(); return r;`);
  assert.deepEqual(tabs, { map: [true, false], list: [false, true], fix: [false, true] });
  await go('#/podsumowania', true);
  const chartW = await evaluate(`return document.querySelector('#p-chart svg')?.getBoundingClientRect().width || 0`);
  assert.ok(chartW > 300, `wykres na całą szerokość (${chartW}px)`);
  step('Android: zakładki Mapa / Lista / Nazwy, wykres podsumowań na pełną szerokość');

  const errs = page.errors.filter(e => !/favicon|ERR_INTERNET_DISCONNECTED|net::ERR/.test(e));
  assert.deepEqual(errs, [], 'brak błędów konsoli');
  console.log('\nOK – test E2E zakończony powodzeniem');
} catch (e) {
  console.error('\n✗', e.message);
  if (page.errors.length) console.error('Konsola:', page.errors);
  process.exitCode = 1;
} finally {
  page.close();
  await chrome.close();
  server.close();
}
