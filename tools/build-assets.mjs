// Generuje ikony PNG (z SVG) i zrzuty ekranu do manifest.json przy użyciu
// Chrome/Edge w trybie headless (DevTools Protocol, Node 22+).
// Uruchom z katalogu repozytorium:
//   node tools/build-assets.mjs            (ikony + zrzuty ekranu)
//   node tools/build-assets.mjs --icons    (tylko ikony)
// Ścieżkę przeglądarki można wskazać zmienną CHROME_PATH.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, sleep, startServer, launchChrome } from './cdp.mjs';

const onlyIcons = process.argv.includes('--icons');
const server = await startServer();
const chrome = await launchChrome();

async function capture(page, { url, out, width, height, scheme = 'light', mobile = false, transparent = false, wait = 600 }) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await page.send('Emulation.setDefaultBackgroundColorOverride', transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {});
  await page.send('Page.navigate', { url: 'about:blank' });
  await page.send('Page.navigate', { url });
  await sleep(wait);
  if (!out) return;
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
  fs.writeFileSync(path.join(ROOT, out), Buffer.from(data, 'base64'));
  console.log('✓', out);
}

let page;
try {
  page = await chrome.openPage();
  const icons = [
    ['icons/icon.svg', 'icons/icon-192.png', 192],
    ['icons/icon.svg', 'icons/icon-512.png', 512],
    ['tools/icons-src/maskable.svg', 'icons/maskable-192.png', 192],
    ['tools/icons-src/maskable.svg', 'icons/maskable-512.png', 512],
    ['tools/icons-src/shortcut-add.svg', 'icons/shortcut-add.png', 96],
    ['tools/icons-src/shortcut-settle.svg', 'icons/shortcut-settle.png', 96],
    ['tools/icons-src/shortcut-summary.svg', 'icons/shortcut-summary.png', 96],
    ['tools/icons-src/shortcut-map.svg', 'icons/shortcut-map.png', 96],
  ];
  for (const [src, out, size] of icons) {
    await capture(page, { url: `${server.base}/tools/render-icon.html?src=/${src}`, out, width: size, height: size, transparent: true, wait: 300 });
  }
  if (!onlyIcons) {
    // Rozgrzewka – pierwsze wczytanie modułów bywa wolniejsze.
    await capture(page, { url: `${server.base}/?demo#/mecze`, width: 1280, height: 800, wait: 2000 });
    const shots = [
      { url: '/?demo#/mecze', out: 'screenshots/desktop-matches.png', width: 1280, height: 800 },
      { url: '/?demo#/podsumowania', out: 'screenshots/desktop-summaries.png', width: 1280, height: 800, scheme: 'dark' },
      { url: '/?demo#/mecze', out: 'screenshots/mobile-matches.png', width: 412, height: 915, mobile: true },
      { url: '/?demo#/rozliczenia?m=2026-10', out: 'screenshots/mobile-settlements.png', width: 412, height: 915, mobile: true, scheme: 'dark' },
    ];
    for (const s of shots) await capture(page, { ...s, url: server.base + s.url, wait: 1500 });
  }
} finally {
  page?.close();
  await chrome.close();
  server.close();
}
if (page?.errors.length) {
  console.error('\nBłędy konsoli:');
  [...new Set(page.errors)].forEach(e => console.error(' •', e));
  process.exitCode = 1;
}
