// Sprawdza spójność PWA przed wdrożeniem: node tools/verify-pwa.mjs
// - każdy plik z listy ASSETS w service-worker.js istnieje,
// - ikony/zrzuty z manifest.json istnieją, a wymiary PNG zgadzają się z "sizes",
// - manifest ma wymagane pola (instalowalność Chrome/Edge + maskable dla Androida),
// - wszystkie moduły JS są w cache SW (inaczej aplikacja nie ruszy offline).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];
const exists = p => fs.existsSync(path.join(ROOT, p));

const sw = fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8');
const assets = [...sw.matchAll(/^\s*'(\.\/[^']*)',?$/gm)].map(m => m[1]);
for (const a of assets) if (a !== './' && !exists(a)) problems.push(`SW: brak pliku ${a}`);

const jsFiles = [];
(function walk(dir) {
  for (const f of fs.readdirSync(path.join(ROOT, dir))) {
    const rel = `${dir}/${f}`;
    if (fs.statSync(path.join(ROOT, rel)).isDirectory()) walk(rel);
    else if (f.endsWith('.js')) jsFiles.push(`./${rel}`);
  }
})('js');
for (const f of jsFiles) if (!assets.includes(f)) problems.push(`SW: ${f} nie jest w ASSETS (nie zadziała offline)`);

function pngSize(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  if (b.readUInt32BE(0) !== 0x89504e47) return null;
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
}

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
for (const k of ['name', 'short_name', 'start_url', 'scope', 'display', 'icons', 'id']) if (!manifest[k]) problems.push(`manifest: brak pola ${k}`);
if (manifest.start_url.startsWith('/') || manifest.scope.startsWith('/')) problems.push('manifest: start_url/scope muszą być względne (GitHub Pages /<repo>/)');
const imgs = [
  ...manifest.icons,
  ...(manifest.screenshots || []),
  ...(manifest.shortcuts || []).flatMap(s => s.icons || []),
];
for (const i of imgs) {
  if (!exists(i.src)) { problems.push(`manifest: brak pliku ${i.src}`); continue; }
  if (i.type === 'image/png') {
    const real = pngSize(i.src);
    if (real !== i.sizes) problems.push(`manifest: ${i.src} ma ${real}, a zadeklarowano ${i.sizes}`);
  }
}
const pngIcons = manifest.icons.filter(i => i.type === 'image/png');
if (!pngIcons.some(i => i.sizes === '192x192')) problems.push('manifest: potrzebna ikona PNG 192x192');
if (!pngIcons.some(i => i.sizes === '512x512')) problems.push('manifest: potrzebna ikona PNG 512x512');
if (!manifest.icons.some(i => (i.purpose || '').includes('maskable'))) problems.push('manifest: brak ikony maskable (Android)');
if (!(manifest.screenshots || []).some(s => s.form_factor === 'wide')) problems.push('manifest: brak zrzutu form_factor "wide" (Windows)');
if (!(manifest.screenshots || []).some(s => s.form_factor !== 'wide')) problems.push('manifest: brak zrzutu mobilnego (Android)');

if (problems.length) {
  console.error('✗ Problemy PWA:\n' + problems.map(p => ' • ' + p).join('\n'));
  process.exit(1);
}
console.log(`✓ PWA OK – ${assets.length} plików w cache SW, ${imgs.length} obrazów w manifeście`);
