// SheetJS (≈500 KB) jest potrzebny tylko do importu i eksportu Excela – ładujemy go na żądanie,
// a nie przy każdym starcie aplikacji (szybszy start, mniej pracy procesora i pamięci na telefonie).
let loading = null;

export function loadXlsx() {
  if (self.XLSX) return Promise.resolve(self.XLSX);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/xlsx.core.min.js', import.meta.url).href;
    s.onload = () => resolve(self.XLSX);
    s.onerror = () => { loading = null; reject(new Error('Nie udało się wczytać biblioteki XLSX (sprawdź połączenie).')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** Wczytanie w tle, gdy przeglądarka jest bezczynna (np. po wejściu w zakładkę Dane). */
export function prefetchXlsx() {
  if (self.XLSX || loading) return;
  const go = () => loadXlsx().catch(() => {});
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 500);
}
