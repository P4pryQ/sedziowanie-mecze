// Test synchronizacji przez GitHub Gist na trzech „urządzeniach” (osobne instancje Chrome,
// każda z własną bazą IndexedDB). API GitHuba jest atrapą w Node – nic nie trafia do prawdziwego GitHuba.
//   node tests/sync.test.mjs
import assert from 'node:assert/strict';
import { sleep, startServer, launchChrome } from '../tools/cdp.mjs';

const TOKEN = 'ghp_' + 'T'.repeat(36);
const gists = new Map(); // id → { files: { name: { content } } }
const calls = [];

function github(method, url, body, auth) {
  const u = new URL(url);
  calls.push(`${method} ${u.pathname}`);
  const json = (status, obj, headers = {}) => ({ status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(obj) });
  if (auth !== `Bearer ${TOKEN}`) return json(401, { message: 'Bad credentials' });
  if (u.pathname === '/user') return json(200, { login: 'sedzia' }, { 'x-oauth-scopes': 'gist' });
  if (u.pathname === '/gists' && method === 'GET') {
    return json(200, [...gists.entries()].map(([id, g]) => ({ id, files: Object.fromEntries(Object.keys(g.files).map(f => [f, { filename: f }])) })));
  }
  if (u.pathname === '/gists' && method === 'POST') {
    const id = 'gist' + (gists.size + 1);
    const b = JSON.parse(body);
    assert.equal(b.public, false, 'gist musi być sekretny');
    gists.set(id, { files: Object.fromEntries(Object.entries(b.files).map(([k, v]) => [k, { content: v.content }])) });
    return json(201, { id });
  }
  const m = u.pathname.match(/^\/gists\/(\w+)$/);
  if (m) {
    const g = gists.get(m[1]);
    if (!g) return json(404, { message: 'Not Found' });
    if (method === 'PATCH') {
      const b = JSON.parse(body);
      for (const [k, v] of Object.entries(b.files)) g.files[k] = { content: v.content };
    }
    return json(200, { id: m[1], files: Object.fromEntries(Object.entries(g.files).map(([k, v]) => [k, { filename: k, content: v.content, truncated: false }])) });
  }
  return json(404, { message: 'Not Found' });
}

// Podmienia fetch do api.github.com na wywołanie atrapy w Node (Runtime binding).
const SHIM = `(() => {
  const orig = window.fetch.bind(window); let n = 0; const pend = {};
  window.__ghResolve = (id, r) => { pend[id](r); delete pend[id]; };
  window.fetch = (url, opt = {}) => {
    if (!String(url).startsWith('https://api.github.com')) return orig(url, opt);
    return new Promise(res => {
      const id = ++n;
      pend[id] = r => res(new Response(r.body, { status: r.status, headers: r.headers }));
      window.__ghCall(JSON.stringify({ id, url: String(url), method: opt.method || 'GET', body: opt.body || null, auth: (opt.headers || {}).Authorization || '' }));
    });
  };
})();`;

const server = await startServer();
const browsers = [];
async function device(name) {
  const chrome = await launchChrome();
  browsers.push(chrome);
  const page = await chrome.openPage();
  await page.send('Runtime.addBinding', { name: '__ghCall' });
  page.on('Runtime.bindingCalled', async p => {
    if (p.name !== '__ghCall') return;
    const req = JSON.parse(p.payload);
    const res = github(req.method, req.url, req.body, req.auth);
    await page.send('Runtime.evaluate', { expression: `__ghResolve(${req.id}, ${JSON.stringify(res)})` });
  });
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: SHIM });
  await page.send('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 1, mobile: true });
  await page.send('Page.navigate', { url: `${server.base}/#/ustawienia` });
  // Aplikacja gotowa: widok wyrenderowany i mecze z arkusza wczytane.
  await waitFor(page, `document.documentElement.dataset.ready === '1' && document.getElementById('st-sync')?.innerText`, `start ${name}`);
  const st = `const { state } = await import('./js/store.js');`;
  return {
    name, page,
    count: () => page.evaluate(`${st} return state.matches.length`),
    has: id => page.evaluate(`${st} return state.matches.some(m => m.id === ${JSON.stringify(id)})`),
    match: id => page.evaluate(`${st} return state.matches.find(m => m.id === ${JSON.stringify(id)}) || null`),
    status: () => page.evaluate(`const { sync } = await import('./js/sync.js'); return sync.status + (sync.error ? ': ' + sync.error : '')`),
    sync: () => page.evaluate(`const { syncNow } = await import('./js/sync.js'); return await syncNow()`),
    async connect(token = TOKEN) {
      await page.evaluate(`location.hash = '#/ustawienia'`);
      await waitFor(page, `document.getElementById('sync-token')`, 'pole tokenu');
      await page.evaluate(`const i = document.getElementById('sync-token'); i.value = ${JSON.stringify(token)}; i.dispatchEvent(new Event('input')); document.getElementById('sync-connect').click();`);
      await waitFor(page, `document.getElementById('sync-connect')?.textContent !== 'Łączenie…' && (await import('./js/sync.js')).sync.status !== 'syncing'`, 'połączenie');
      await sleep(300);
    },
  };
}
const step = msg => console.log('✓', msg);
async function waitFor(page, expr, what, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(`try { return !!(${expr}); } catch { return false; }`).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Przekroczono czas oczekiwania: ${what}`);
}

try {
  const A = await device('A');
  const total = await A.count();
  assert.ok(total > 100, 'urządzenie A ma mecze z arkusza');

  // Zły token
  await A.connect('ghp_' + 'x'.repeat(36));
  assert.match(await A.page.evaluate(`return document.getElementById('st-sync').innerText`), /nieprawidłowy/);
  assert.equal(await A.page.evaluate(`return localStorage.getItem('sm.gistToken')`), null, 'zły token nie jest zapisywany');
  step('zły token: komunikat, nic nie zapisano');

  // A łączy się – tworzy sekretny gist
  await A.connect();
  assert.equal(await A.status(), 'idle');
  assert.equal(gists.size, 1);
  const stored = () => JSON.parse(gists.get('gist1').files['sedziowanie-mecze.json'].content);
  assert.equal(stored().matches.length, total);
  assert.match(await A.page.evaluate(`return document.getElementById('st-sync').innerText`), /sedzia/);
  step(`A: połączono, utworzono sekretny gist z ${total} meczami`);

  // Token nie trafia do kopii zapasowej
  const backup = await A.page.evaluate(`const { backupObject } = await import('./js/store.js'); return JSON.stringify(backupObject())`);
  assert.ok(!backup.includes(TOKEN));
  step('token nie trafia do kopii zapasowej');

  // B łączy się – znajduje ten sam gist
  const B = await device('B');
  await B.connect();
  assert.equal(gists.size, 1, 'B nie tworzy drugiego gista');
  assert.equal(await B.count(), total);
  step('B: znalazł istniejący gist, brak duplikatów');

  // A: nowy mecz + usunięcie meczu z arkusza → automatyczne wysłanie
  const victim = await A.page.evaluate(`const { state } = await import('./js/store.js'); return state.matches[0].id`);
  const newId = await A.page.evaluate(`const s = await import('./js/store.js');
    const m = await s.saveMatch({ date: '2026-12-19', time: '12:00', teams: 'Unia Ząbkowice – Test', rank: 'Seniorzy', competition: 'Klasa Okręgowa', role: 'Główny', earnings: 240, payment: 'Przelew' });
    await s.deleteMatches([${JSON.stringify(victim)}]);
    return m.id;`);
  await sleep(4500); // auto-sync po 3 s
  assert.ok(stored().matches.some(m => m.id === newId), 'nowy mecz w giście');
  assert.ok(!stored().matches.some(m => m.id === victim), 'usunięty mecz zniknął z gista');
  step('A: zmiany wysłane automatycznie po zapisie');

  // B pobiera
  await B.sync();
  assert.equal(await B.has(newId), true);
  assert.equal(await B.has(victim), false);
  step('B: dostał nowy mecz i usunięcie');

  // B zmienia płatność i rozliczenie → A
  await B.page.evaluate(`const s = await import('./js/store.js');
    await s.updateMatchFields(${JSON.stringify(newId)}, { payment: 'Gotówka', transferStatus: null });
    await s.saveSettlement('2026-11', { received: 507 });`);
  await sleep(4500);
  await A.sync();
  assert.equal((await A.match(newId)).payment, 'Gotówka');
  assert.equal(await A.page.evaluate(`const { getSettlement } = await import('./js/store.js'); return getSettlement('2026-11').received`), 507);
  step('B → A: zmiana płatności i kwota otrzymanego przelewu');

  // Równoczesne zmiany offline na obu urządzeniach
  const [idA, idB] = await A.page.evaluate(`const { state } = await import('./js/store.js'); return [state.matches[1].id, state.matches[2].id]`);
  await A.page.evaluate(`const s = await import('./js/store.js'); await s.updateMatchFields(${JSON.stringify(idA)}, { notes: 'z A' });`);
  await B.page.evaluate(`const s = await import('./js/store.js'); await s.updateMatchFields(${JSON.stringify(idB)}, { notes: 'z B' });`);
  await A.sync(); await B.sync(); await A.sync();
  for (const d of [A, B]) {
    assert.equal((await d.match(idA)).notes, 'z A');
    assert.equal((await d.match(idB)).notes, 'z B');
  }
  assert.equal(await A.count(), await B.count());
  step('równoległe zmiany na dwóch urządzeniach scalone bez utraty');

  // Drużyny i aliasy (zakładka „Drużyny i boiska”)
  await A.page.evaluate(`const s = await import('./js/store.js'); s.setAlias('wegiel testowy', 'Węgiel Testowy', '90m-36'); s.saveTeamOverlay('usr-test', { name: 'Boisko z A', lat: 50.1, lng: 19.1 });`);
  await B.page.evaluate(`const s = await import('./js/store.js'); s.saveTeamOverlay('90m-36', { lat: 50.29, lng: 18.67 });`);
  await A.sync(); await B.sync(); await A.sync();
  for (const d of [A, B]) {
    const o = await d.page.evaluate(`const { state } = await import('./js/store.js'); return state.teamsOverlay`);
    assert.equal(o.aliases['wegiel testowy']?.teamId, '90m-36', `alias na ${d.name}`);
    assert.equal(o.teams['usr-test']?.name, 'Boisko z A');
    assert.equal(o.teams['90m-36']?.lat, 50.29);
  }
  step('drużyny i aliasy synchronizowane między urządzeniami');

  // Nowe urządzenie C: arkusz wczyta usunięty mecz, ale synchronizacja go usunie
  const C = await device('C');
  await C.connect();
  assert.equal(await C.has(victim), false, 'usunięty na A nie wraca z arkusza');
  assert.equal(await C.count(), await A.count());
  step('C (nowe urządzenie): ten sam stan, usunięty mecz nie wraca z arkusza');

  // Rozłączenie
  await C.page.evaluate(`const { disconnect } = await import('./js/sync.js'); disconnect();`);
  assert.equal(await C.page.evaluate(`return localStorage.getItem('sm.gistToken')`), null);
  assert.equal(await C.status(), 'off');
  step('rozłączenie usuwa token z urządzenia');

  for (const d of [A, B, C]) {
    const errs = d.page.errors.filter(e => !/favicon|401|Bad credentials/.test(e));
    assert.deepEqual(errs, [], `brak błędów konsoli na ${d.name}`);
  }
  console.log('\nOK – test synchronizacji zakończony powodzeniem');
} catch (e) {
  console.error('\n✗', e.message);
  process.exitCode = 1;
} finally {
  for (const b of browsers) await b.close();
  server.close();
}
