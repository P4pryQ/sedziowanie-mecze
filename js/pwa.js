// PWA: rejestracja service workera, aktualizacje, instalacja (beforeinstallprompt).
import { html, $, toast } from './ui.js';

export const APP_VERSION = '1.0.0';

let deferredPrompt = null;
let userAskedUpdate = false;
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());

export function isStandalone() {
  return matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: window-controls-overlay)').matches ||
    matchMedia('(display-mode: minimal-ui)').matches ||
    document.referrer.startsWith('android-app://'); // uruchomione z TWA/APK
}

export function platform() {
  const p = (navigator.userAgentData?.platform || navigator.userAgent || '').toLowerCase();
  if (p.includes('android')) return 'android';
  if (p.includes('win')) return 'windows';
  return 'other';
}

function browser() {
  const ua = navigator.userAgent;
  if (/SamsungBrowser/i.test(ua)) return 'samsung';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/Firefox/i.test(ua)) return 'firefox';
  if (/Chrome/i.test(ua)) return 'chrome';
  return 'other';
}

export function initPwa() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); // pokażemy własny przycisk
    deferredPrompt = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    toast('Aplikacja została zainstalowana');
    notify();
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Ścieżka względna → działa pod https://<user>.github.io/<repo>/
    navigator.serviceWorker.register('./service-worker.js', { scope: './' }).then(reg => {
      const onWaiting = w => toast('Dostępna jest nowa wersja aplikacji', {
        action: 'Odśwież',
        onAction: () => { userAskedUpdate = true; w.postMessage({ type: 'SKIP_WAITING' }); },
        timeout: 15000,
      });
      if (reg.waiting && navigator.serviceWorker.controller) onWaiting(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) onWaiting(w);
        });
      });
      // Okresowe sprawdzanie aktualizacji (np. aplikacja otwarta cały dzień).
      // Tylko gdy aplikacja jest widoczna i jest internet – w tle nie budzimy radia ani procesora.
      setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {}); }, 60 * 60 * 1000);
    }).catch(err => console.warn('Rejestracja SW nie powiodła się', err));

    // Przeładowanie tylko po kliknięciu „Odśwież” – nie przy pierwszej instalacji SW (clients.claim),
    // żeby nie przerwać np. wypełniania formularza.
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !userAskedUpdate) return;
      reloading = true;
      location.reload();
    });
  }

  // Wskaźnik offline.
  const badge = document.getElementById('offline-badge');
  const upd = () => { badge.hidden = navigator.onLine; };
  window.addEventListener('online', upd);
  window.addEventListener('offline', upd);
  upd();

  // Przycisk w nagłówku.
  const btn = document.getElementById('install-btn');
  const refreshBtn = () => { btn.hidden = !deferredPrompt || isStandalone(); };
  btn.addEventListener('click', () => install.prompt());
  listeners.add(refreshBtn);
  refreshBtn();
}

function manualSteps() {
  const pl = platform(), br = browser();
  if (pl === 'android') {
    if (br === 'samsung') return 'Samsung Internet: menu ≡ → „Dodaj stronę do” → „Ekran startowy”.';
    if (br === 'firefox') return 'Firefox: menu ⋮ → „Zainstaluj” (lub „Dodaj do ekranu głównego”).';
    if (br === 'edge') return 'Edge: menu ⋯ → „Dodaj do telefonu” / „Zainstaluj aplikację”.';
    return 'Chrome: menu ⋮ → „Zainstaluj aplikację” (lub „Dodaj do ekranu głównego”).';
  }
  if (pl === 'windows') {
    if (br === 'edge') return 'Edge: menu ⋯ → „Aplikacje” → „Zainstaluj tę witrynę jako aplikację” (albo ikona ⊕ w pasku adresu).';
    if (br === 'chrome') return 'Chrome: ikona instalacji (monitor ze strzałką) po prawej stronie paska adresu albo menu ⋮ → „Przesyłaj, zapisuj i udostępniaj” → „Zainstaluj stronę jako aplikację”.';
    return 'Otwórz stronę w Microsoft Edge lub Google Chrome, aby zainstalować aplikację.';
  }
  return 'Aplikacja jest przeznaczona dla Windows (Edge/Chrome) i Androida (Chrome/Edge/Samsung Internet).';
}

export const install = {
  get available() { return !!deferredPrompt; },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  async prompt() {
    if (!deferredPrompt) { toast(manualSteps(), { timeout: 8000 }); return false; }
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    notify();
    return outcome === 'accepted';
  },
  renderCard() {
    if (isStandalone()) {
      return html`<div class="card install-banner"><img src="icons/icon-192.png" alt="">
        <div class="txt"><strong>Aplikacja jest zainstalowana</strong><div class="muted">Działa w osobnym oknie i offline.</div></div></div>`;
    }
    return html`<div class="card install-banner">
      <img src="icons/icon-192.png" alt="">
      <div class="txt">
        <strong>Zainstaluj aplikację</strong>
        <div class="muted">${platform() === 'android' ? 'Ikona na ekranie głównym, pełny ekran, działanie offline.' : 'Własne okno w Windows, skrót w menu Start i na pasku zadań, działanie offline.'}</div>
        ${deferredPrompt ? '' : html`<div class="muted" style="font-size:12px;margin-top:4px">${manualSteps()}</div>`}
      </div>
      ${deferredPrompt ? html`<button class="btn btn-accent" id="st-install">Zainstaluj</button>` : ''}
    </div>`;
  },
  bindCard(root) {
    const b = $('#st-install', root);
    if (b) b.onclick = () => install.prompt();
  },
};
