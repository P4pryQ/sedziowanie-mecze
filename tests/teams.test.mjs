// Testy: parser stron 90minut.pl, dopasowanie nazw z arkusza do listy drużyn, scalanie aliasów przy synchronizacji.
//   node tests/teams.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { parseTeamName, parseTitle, parseLeaguePage, decodeEntities } = await import('../tools/fetch-90minut.mjs');
const { createMatcher, matchScore, aliasKey, nameTokens } = await import('../js/teamMatch.js');
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { mergeData } = await import('../js/sync.js');

// --- Parser 90minut.pl ---
assert.deepEqual(parseTitle('Klasa B 2026/2027, grupa: Sosnowiec'), { league: 'B Klasa', season: '2026/2027', group: 'Sosnowiec', label: 'B Klasa, gr. Sosnowiec' });
assert.equal(parseTitle('Klasa okręgowa 2026/2027, grupa: śląska IV (Katowice-Sosnowiec)').label, 'Klasa Okręgowa, gr. śląska IV (Katowice-Sosnowiec)');
assert.equal(parseTitle('IV liga 2026/2027, grupa: śląska').league, 'IV liga');

let t = parseTeamName('Pionier Ujejsce (Dąbrowa Górnicza)');
assert.equal(t.name, 'Pionier Ujejsce'); assert.equal(t.town, 'Dąbrowa Górnicza'); assert.equal(t.district, 'Ujejsce');
assert.deepEqual(t.geoQueries, ['Ujejsce, Dąbrowa Górnicza', 'Dąbrowa Górnicza']);
t = parseTeamName('KS Wysoka (k. Sosnowca)');
assert.equal(t.town, 'Wysoka');
t = parseTeamName('Zagłębie II Dąbrowa Górnicza');
assert.equal(t.town, 'Dąbrowa Górnicza'); assert.equal(t.isReserve, true);
t = parseTeamName('CKS Czeladź (2)');
assert.equal(t.name, 'CKS Czeladź'); assert.equal(t.town, 'Czeladź');
t = parseTeamName('MOSiR Sparta Zabrze');
assert.equal(t.town, 'Zabrze');
assert.equal(parseTeamName('LKS Kamienica Polska').geoQueries.includes('Kamienica Polska'), true);
assert.equal(decodeEntities('Ruch&nbsp;Chorz&oacute;w &amp; Co&#261;'), 'Ruch Chorz&oacute;w & Coą');

const fixture = `<html><head><title>Klasa A 2026/2027, grupa: Sosnowiec</title></head><body><table>
<tr><td>1.</td><td>&nbsp;<a href="/skarb.php?id_klub=8575&id_sezon=109" class="main">Pionier Ujejsce (Dąbrowa Górnicza)</a></td></tr>
<tr><td>2.</td><td>&nbsp;<a href="/skarb.php?id_klub=19132&id_sezon=109" class="main">Górnik II Piaski (Czeladź)</a></td></tr>
<tr><td>3.</td><td>&nbsp;<a href="/skarb.php?id_klub=8575&id_sezon=109" class="main">Pionier Ujejsce (Dąbrowa Górnicza)</a></td></tr>
<a href="/skarb.php?id_rozgrywki=14675">Skarb</a></table></body></html>`;
const page = parseLeaguePage(fixture);
assert.equal(page.label, 'A Klasa, gr. Sosnowiec');
assert.deepEqual(page.teams.map(x => x.clubId), ['8575', '19132'], 'drużyny bez powtórzeń, bez linków do innych rozgrywek');
step('parser 90minut: tytuł ligi, nazwa/miejscowość, rezerwy, tabela');

// --- Dopasowanie nazw ---
const teams = JSON.parse(fs.readFileSync(new URL('../data/senior_teams.json', import.meta.url))).teams;
assert.ok(teams.length > 100, 'lista drużyn wygenerowana');
const byName = n => teams.find(x => x.name === n);
const resolve = createMatcher(teams);
const expect = {
  'Zew Sos.': 'Zew Kazimierz',                  // skrót miejscowości + miejscowość z nawiasu
  'Zew Sosnowiec': 'Zew Kazimierz',
  'Unia Ząbkowice': 'Unia Ząbkowice',
  'Unia Zabkowice': 'Unia Ząbkowice',           // bez polskich znaków
  'RKS Zagłębie D.G.': 'Zagłębie Dąbrowa Górnicza', // „D.G.” → Dąbrowa Górnicza
  'AKS Niwka': 'AKS 1917 Niwka Sosnowiec',      // rok założenia w nazwie
  'Java Fit': 'JavaFit Sosnowiec',              // spacja w nazwie
  'JavaFit Sos.': 'JavaFit Sosnowiec',
  'Sarmcja Będzin': 'Sarmacja Będzin',          // literówka
  'SKS Łagisz': 'SKS Łagisza',
  'LTS Łąbędy': 'ŁTS Łabędy',
  'Promień Strzemieszyce M.': 'Promień Strzemieszyce Małe',
  'Akademia 2012 J.': 'Akademia 2012 Jaworzno',
  'Unia Kosztowy A1': 'Unia Kosztowy',          // dopisana ranga
  'Górnik II Wojkowice': 'Górnik II Wojkowice', // rezerwy tylko do rezerw
  'Tarnowiczanka': 'Tarnowiczanka Stare Tarnowice',
  'KS Preczów': 'KS Preczów',
};
for (const [sheet, want] of Object.entries(expect)) {
  assert.equal(resolve(sheet).team?.name, want, `${sheet} → ${want}`);
}
for (const sheet of ['Zagłębie Sosnowiec', 'Ruch Chorzów', 'Stadion II Śląski', 'Czarni Sosnowiec', 'Górnik Niwka Sos.', 'Unia', 'Warta II Zawiercie']) {
  assert.equal(resolve(sheet).team, null, `${sheet} – bez dopasowania (rezerwy ≠ pierwsza drużyna, brak na liście)`);
}
assert.equal(matchScore('Warta Zawiercie', byName('Warta Poraj')), 0);
assert.equal(matchScore('FC Katowice', { name: 'GKS Katowice' }), 0, 'różne prefiksy klubów');
step('dopasowanie nazw: skróty (Sos., D.G., M.), literówki, rezerwy, rok założenia');

// --- Aliasy ---
assert.equal(aliasKey('  Zagłebie   SOS. '), 'zaglebie sos');
const carbo = byName('Carbo Gliwice');
const withAlias = createMatcher(teams, { [aliasKey('Węgiel Testowy')]: { teamId: carbo.id }, [aliasKey('Zew Sos.')]: { teamId: null } });
assert.equal(withAlias('Węgiel  testowy').team?.id, carbo.id);
assert.equal(withAlias('Węgiel testowy').via, 'alias');
assert.equal(withAlias('Zew Sos.').via, 'ignored', 'alias „pomiń” wyłącza dopasowanie automatyczne');
assert.equal(withAlias('Zew Sosnowiec').team?.name, 'Zew Kazimierz', 'inne nazwy nadal automatycznie');
const ghost = createMatcher(teams, { [aliasKey('X')]: { teamId: 'nie-istnieje' } });
assert.equal(ghost('X').via, null, 'alias do usuniętej drużyny jest ignorowany');
assert.deepEqual(nameTokens('Podbekidzie B-B').core, ['podbekidzie', 'bielsko', 'biala']);
step('aliasy: ręczne przypisanie, „pomiń”, alias do usuniętej drużyny');

// --- Synchronizacja nakładki drużyn ---
const L = { matches: [], settlements: [], tombstones: {}, teamsOverlay: { teams: { a: { name: 'A', updatedAt: 't2' }, b: { lat: 1, updatedAt: 't1' } }, aliases: { x: { teamId: 'a', updatedAt: 't5' } } } };
const R = { matches: [], settlements: [], tombstones: {}, teamsOverlay: { teams: { b: { lat: 2, updatedAt: 't3' }, c: { deleted: true, updatedAt: 't1' } }, aliases: { x: { removed: true, updatedAt: 't4' }, y: { teamId: null, updatedAt: 't1' } } } };
const mg = mergeData(L, R, '2026-12-20T00:00:00Z');
assert.deepEqual(Object.keys(mg.teamsOverlay.teams).sort(), ['a', 'b', 'c']);
assert.equal(mg.teamsOverlay.teams.b.lat, 2, 'nowsza edycja drużyny wygrywa');
assert.equal(mg.teamsOverlay.aliases.x.teamId, 'a', 'nowszy alias wygrywa z wcześniejszym usunięciem');
assert.equal(mg.teamsOverlay.aliases.y.teamId, null);
assert.deepEqual(mergeData({ matches: [], settlements: [] }, { matches: [], settlements: [] }).teamsOverlay, { teams: {}, aliases: {} }, 'stare dane bez nakładki');
step('synchronizacja: drużyny i aliasy scalane wpis po wpisie');

console.log('\nOK – testy drużyn i dopasowania nazw przeszły');

function step(msg) { console.log('✓', msg); }
