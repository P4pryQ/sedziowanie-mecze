// Drobne narzędzia UI: tworzenie elementów, toasty, dialogi, escapowanie.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Tagged template: html`<p>${x}</p>` – escapuje wartości, chyba że to raw(). */
export function html(strings, ...values) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < values.length) out += renderValue(values[i]);
  });
  return new Raw(out);
}
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export function raw(s) { return new Raw(String(s)); }
function renderValue(v) {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(renderValue).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
}

export const $ = (sel, root = document) => root.querySelector(sel);
/** Układ telefonu (dolna nawigacja, karty). Widoki budują tylko wariant, który jest widoczny. */
export const phoneLayout = matchMedia('(max-width: 860px)');
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function toast(message, { action, onAction, timeout = 3500 } = {}) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(message)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action;
    b.onclick = () => { onAction?.(); el.remove(); };
    el.appendChild(b);
  }
  box.appendChild(el);
  setTimeout(() => el.remove(), action ? Math.max(timeout, 6000) : timeout);
}

const dialog = () => document.getElementById('dialog');

/**
 * Otwiera dialog z formularzem. `body` to HTML treści. Zwraca Promise
 * rozwiązywany wartością przekazaną do close() albo null po anulowaniu.
 */
export function openDialog({ title, body, footer, onMount, wide = false }) {
  const d = dialog();
  d.innerHTML = String(html`
    <form method="dialog" novalidate>
      <div class="dialog-head">
        <h2>${title}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Zamknij">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <div class="dialog-body">${raw(body)}</div>
      <div class="dialog-foot">${raw(footer || '')}</div>
    </form>`);
  d.style.width = wide ? 'min(1100px, calc(100vw - 32px))' : '';
  return new Promise(resolve => {
    let result = null;
    const close = value => { result = value; d.close(); };
    d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => close(null)));
    d.addEventListener('close', () => { d.innerHTML = ''; resolve(result); }, { once: true });
    d.showModal();
    onMount?.(d, close);
  });
}

export function confirmDialog(message, { title = 'Potwierdź', okText = 'OK', danger = false } = {}) {
  return openDialog({
    title,
    body: `<p style="margin:0">${esc(message)}</p>`,
    footer: `<span class="spacer"></span>
      <button type="button" class="btn" data-close>Anuluj</button>
      <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-accent'}" data-ok>${esc(okText)}</button>`,
    onMount: (d, close) => {
      const ok = d.querySelector('[data-ok]');
      ok.addEventListener('click', () => close(true));
      ok.focus();
    },
  }).then(v => v === true);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function isTypingTarget(el) {
  if (!el) return false;
  const t = el.tagName;
  return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || el.isContentEditable;
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

let tooltipEl = null;
export function showTooltip(text, x, y) {
  if (!tooltipEl) {
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'chart-tooltip';
    document.body.appendChild(tooltipEl);
  }
  tooltipEl.innerHTML = text;
  tooltipEl.hidden = false;
  const r = tooltipEl.getBoundingClientRect();
  tooltipEl.style.left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2)) + 'px';
  tooltipEl.style.top = Math.max(8, y - r.height - 12) + 'px';
}
export function hideTooltip() { if (tooltipEl) tooltipEl.hidden = true; }
