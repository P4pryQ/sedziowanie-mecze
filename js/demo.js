// Dane demonstracyjne (index.html?demo) – fikcyjne drużyny, nic nie jest zapisywane.
// Używane m.in. do generowania zrzutów ekranu w manifest.json.

export function demoData() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const clubs = ['Orzeł Wólka', 'Sokół Brzezie', 'Iskra Dębina', 'Unia Zalesie', 'Polonia Grabów', 'Błękitni Lipno', 'Start Kamionka',
    'Victoria Borki', 'Wisła Nadbrzeże', 'Górnik Skała', 'LKS Jawor', 'Huragan Kępa', 'Zryw Olszyna', 'Pogoń Brzozów'];
  const comps = [
    { name: 'V liga', rank: 'Seniorzy', pay: { 'Główny': 260, 'Asystent': 212, 'Główny (2)': 212 }, payment: 'Przelew' },
    { name: 'Klasa Okręgowa', rank: 'Seniorzy', pay: { 'Główny': 240, 'Asystent': 203, 'Główny (2)': 203 }, payment: 'Przelew' },
    { name: 'A Klasa', rank: 'Seniorzy', pay: { 'Główny': 208, 'Asystent': 145, 'Główny (2)': 145 }, payment: 'Przelew' },
    { name: 'II liga', rank: 'B1', pay: { 'Główny': 154, 'Asystent': 88, 'Główny (2)': 88 }, payment: 'Gotówka' },
    { name: 'IV liga', rank: 'D2', pay: { 'Główny': 110, 'Asystent': 79, 'Główny (2)': 79 }, payment: 'Gotówka' },
  ];
  const matches = [];
  const settlements = [];
  const pad = n => String(n).padStart(2, '0');
  const start = new Date(Date.UTC(2024, 7, 3));
  const end = new Date(Date.UTC(2026, 11, 13));
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const m = d.getUTCMonth() + 1;
    if (m === 1 || (m === 2 && d.getUTCDate() < 20) || m === 7 || (m === 12 && d.getUTCDate() > 14)) continue; // przerwy
    const dow = d.getUTCDay();
    const chance = dow === 6 ? 0.85 : dow === 0 ? 0.75 : dow === 3 ? 0.2 : 0.04;
    if (rnd() > chance) continue;
    const comp = pick(comps);
    const r = rnd();
    const role = r < 0.55 ? 'Główny' : r < 0.9 ? 'Asystent' : 'Główny (2)';
    const iso = `${d.getUTCFullYear()}-${pad(m)}-${pad(d.getUTCDate())}`;
    let home = pick(clubs), away = pick(clubs);
    while (away === home) away = pick(clubs);
    const recent = iso >= '2026-11-01';
    matches.push({
      date: iso,
      time: dow === 3 ? '17:30' : pick(['11:00', '13:00', '15:00', '16:00', '17:00']),
      teams: `${home} – ${away}`,
      competition: comp.name,
      rank: comp.rank,
      role,
      distanceKm: Math.round((role === 'Asystent' ? 6.5 + rnd() * 2.5 : 9 + rnd() * 3.5) * 10) / 10,
      earnings: comp.pay[role],
      payment: rnd() < 0.04 ? 'Nieokreślone' : comp.payment,
      transferStatus: comp.payment === 'Przelew' ? (recent ? 'Oczekuje' : 'Zgodny') : null,
      checked: comp.payment === 'Przelew' && !recent,
    });
  }
  // Rozliczenia: przelew zgodny, z jedną niedopłatą.
  const byMonth = {};
  for (const x of matches) if (x.payment === 'Przelew') byMonth[x.date.slice(0, 7)] = (byMonth[x.date.slice(0, 7)] || 0) + x.earnings;
  for (const [month, sum] of Object.entries(byMonth)) {
    if (month >= '2026-11') continue;
    settlements.push({ month, received: month === '2026-10' ? sum - 170 : sum, note: month === '2026-10' ? 'brak 1 meczu asystenta' : '' });
  }
  return { matches, settlements };
}
