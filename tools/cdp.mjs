// Wspólne narzędzia: serwer statyczny + Chrome/Edge sterowany przez DevTools Protocol.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function findChrome() {
  return [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean).find(p => fs.existsSync(p));
}

export async function startServer() {
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(ROOT, p);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

export async function launchChrome() {
  const bin = findChrome();
  if (!bin) throw new Error('Nie znaleziono Chrome/Edge – ustaw CHROME_PATH');
  if (typeof WebSocket === 'undefined') throw new Error('Wymagany Node 22+ (globalny WebSocket)');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-chrome-'));
  const proc = spawn(bin, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    // Runnery GitHub Actions (Ubuntu 24.04) blokują sandbox Chrome przez AppArmor.
    ...(process.env.CI ? ['--no-sandbox'] : []),
    'about:blank',
  ], { stdio: 'ignore' });
  const f = path.join(profile, 'DevToolsActivePort');
  let port = 0;
  for (let i = 0; i < 100 && !port; i++) {
    if (fs.existsSync(f)) port = +fs.readFileSync(f, 'utf8').split('\n')[0] || 0;
    if (!port) await sleep(100);
  }
  if (!port) throw new Error('Chrome nie wystartował');

  async function openPage() {
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    const { webSocketDebuggerUrl } = await res.json();
    const ws = new WebSocket(webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const pending = new Map();
    const handlers = new Map();
    ws.onmessage = ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) {
        (handlers.get(msg.method) || []).forEach(fn => fn(msg.params));
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const i = ++id;
      pending.set(i, { resolve, reject });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    const on = (method, fn) => handlers.set(method, [...(handlers.get(method) || []), fn]);
    const errors = [];
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));
    on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')); });
    on('Log.entryAdded', p => { if (p.entry.level === 'error') errors.push(`${p.entry.text} ${p.entry.url || ''}`); });
    /** Wykonuje kod w stronie (może być async) i zwraca wynik. */
    const evaluate = async expr => {
      const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    /** Czeka, aż wyrażenie w stronie będzie prawdziwe (np. element się pojawi). */
    const waitFor = async (expr, what = expr, ms = 15000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await evaluate(`try { return !!(${expr}); } catch { return false; }`).catch(() => false)) return;
        await sleep(100);
      }
      throw new Error(`Przekroczono czas oczekiwania: ${what}`);
    };
    return { send, on, evaluate, waitFor, errors, close: () => ws.close() };
  }

  return {
    openPage,
    async close() {
      proc.kill();
      await sleep(300);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* pliki mogą być jeszcze zablokowane */ }
    },
  };
}
