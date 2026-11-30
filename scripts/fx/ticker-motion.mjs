/* Pasek wiadomości: czasy i narzędzia animacji wspólne dla rdzenia i wyglądów. Wydzielone z ticker.mjs (C7), bez zmian kodu. */

/* ---------------------------------------------------------------- czasy */
/** Ile trzymać wiadomość, która mieści się w pasku (czas czytania), w ms. */
export const readHoldMs = (chars, speed = 1) => (Math.min(11, Math.max(3.6, 2.4 + chars * 0.055)) / speed) * 1000;
const crawlPxps = (u, speed) => u * 4.4 * speed;
/** Dalekopis: znaki na sekundę (pisanie maszynowe) i ile trzymać wiadomość po dopisaniu (czytało się w trakcie pisania). */
const typeCps = (speed) => 30 * speed;
const typedHoldMs = (chars, speed) => Math.max(1800 / speed, readHoldMs(chars, speed) * 0.45);
/* ---------------------------------------------------------------- animacje */
const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";   // pewne lądowanie (expo-out)
const EASE_IN = "cubic-bezier(0.7, 0, 0.84, 0)";    // szybkie zejście
const EASE_STAMP = "cubic-bezier(0.3, 0, 0.2, 1)";  // pieczątka: szybki opad, twarde zatrzymanie
const SHUT = "inset(0 100% 0 0)", OPEN = "inset(0 0% 0 0)";
const settle = (a) => (a ? a.finished.then(() => {}, () => {}) : Promise.resolve());
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
/** Wejście: pierwsza klatka trzyma się w czasie opóźnienia (backwards), po końcu element wraca do stanu z CSS (widoczny). */
const enter = (el, kf, o) => el.animate(kf, { fill: "backwards", ...o });
/** Zejście: końcowa klatka zostaje (forwards) aż do usunięcia elementu. */
const leave = (el, kf, o) => el.animate(kf, { fill: "forwards", ...o });
/** Usuń element po animacji zejścia — albo najpóźniej po `ms` (karta w tle wstrzymuje animacje i `finished` nie przychodzi). */
const dropAfter = (el, a, ms = 1200) => { const t = setTimeout(() => el.remove(), ms); settle(a).then(() => { clearTimeout(t); el.remove(); }); };

const STOP_SVG = `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="9" height="9" rx="1"/></svg>`;

export function prefersReducedMotion() {
  try { return !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

export { typeCps, typedHoldMs, EASE_OUT, EASE_IN, EASE_STAMP, SHUT, OPEN, settle, mk, enter, leave, dropAfter, crawlPxps, STOP_SVG };
