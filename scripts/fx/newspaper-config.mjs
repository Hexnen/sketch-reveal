/* „Wirująca gazeta”: konfiguracja (limity, teksty domyślne, czasy, walidacja) i drobne narzędzia. Wydzielone z newspaper.mjs (C7), bez zmian kodu. */

/** Limity znaków pól tekstu (klucz = nazwa pola; `story` — jeden nagłówek z listy, `stories` — ile nagłówków). */
export const NEWSPAPER_LIMITS = Object.freeze({ masthead: 40, kicker: 24, headline: 90, deck: 160, caption: 140, story: 80, stories: 6, place: 32, date: 48 });
/** Pojedyncze pola tekstu strony (lista nagłówków `stories` osobno). Puste = tekst domyślny wyglądu; `kicker` pusty = bez etykiety. */
export const NEWSPAPER_TEXT_KEYS = Object.freeze(["masthead", "kicker", "headline", "deck", "caption", "place", "date"]);
/** Wygląd strony: amerykański dziennik z lat 30.–40. (raster, szeryfy, pożółkły papier) albo współczesny kolorowy tabloid. */
export const NEWSPAPER_STYLES = Object.freeze(["classic", "modern"]);
/** Gdzie trafia każdy z nagłówków listy `stories` (klucze etykiet edytora: SKETCHREVEAL.NewsSlot.*). */
export const NEWSPAPER_SLOTS = Object.freeze({
  classic: Object.freeze(["side", "lower", "brief", "brief", "brief", "brief"]),
  modern: Object.freeze(["teaser", "teaser", "box", "card", "card", "card"]),
});

const frz = (o) => Object.freeze({ ...o, stories: Object.freeze(o.stories) });
/** Tekst domyślny (US English, wyłącznie zmyślone nazwy — żadnych prawdziwych tytułów prasowych). */
export const NEWSPAPER_DEFAULT_TEXT = Object.freeze({
  classic: frz({
    masthead: "The Harbor City Clarion", kicker: "Extra",
    headline: "Mystery Deepens as City Awaits Answers",
    deck: "Witnesses Describe Strange Events Near the Waterfront; Officials Promise a Full Inquiry",
    caption: "The scene as our staff photographer found it only moments ago.",
    place: "Harbor City", date: "",
    stories: ["Council Called to Emergency Session", "Harbor Traffic Halted Until Further Notice", "Night Patrols Doubled Downtown",
      "Museum Reports a Missing Artifact", "Storm Warning Posted Along the Coast", "Railroad Promises Faster Service"],
  }),
  modern: frz({
    masthead: "Metro Flash", kicker: "Exclusive",
    headline: "City on Edge",
    deck: "Witnesses describe a night nobody saw coming, and officials still won't say why.",
    caption: "The scene moments ago, as captured by a reader.",
    place: "Harbor City", date: "",
    stories: ["What we know so far", "Traffic snarled across downtown", "Mayor calls an emergency meeting",
      "Local heroes or vigilantes?", "Weekend storm on the way", "Tickets sell out in minutes"],
  }),
});
export const DEFAULT_NEWSPAPER = Object.freeze({
  style: "classic", masthead: "", headline: "", deck: "", caption: "", stories: Object.freeze([]), place: "", date: "",
  paper: "#ebe3cf", accent: "#d0121b", spinSec: 2.4, turns: 3, direction: "cw", playerSkip: false, shots: "single",
});
/** Fotograf: jedno zdjęcie (widok gracza) albo sesja „multi” — zdjęcie sceny + zdjęcia grup tokenów w pozostałych miejscach strony. */
export const NEWSPAPER_SHOTS = Object.freeze(["single", "multi"]);
/** Czasy (ms): uformowanie strony, chwila na „przeczytanie” przed odlotem, spokojne wejście/wyjście (reduced motion). */
export const PRESS_MS = 1450, HOLD_MS = 450, CALM_IN_MS = 650, CALM_OUT_MS = 900;
/** Najazd kamery na samą mapę, zanim kadr stanie się zdjęciem (gdy na ekranie było widać tło poza sceną). */
export const PUSH_MS = 650;
/**
 * Sesja fotografa (tryb multi), ms: `lead` — podniesienie aparatu (celownik łapie pierwszą grupę); `step(n)` — na każdą
 * grupę (przerzut kamery `aim`·step, zaciśnięcie ostrości `lock`·step, wyzwolenie; klatka stoi jako odbitka `freeze` ms,
 * potem odlatuje, gdy kamera już szuka następnej); `final` — odjazd na całe zdjęcie sceny (`finalAim`), wyzwolenie po `finalFire`, chwila na kadr.
 * `toss` — lot odbitki na stos. Krok ≥ 340 ms i jeden błysk na zdjęcie (flashPlan) = najwyżej 3 błyski na sekundę.
 * Ograniczony ruch: spokojne przenikania (bez kamery, błysku i lotów).
 */
export const SHOOT = Object.freeze({ lead: 220, step: (n) => (n <= 2 ? 440 : 380), aim: 0.5, lock: 0.14, freeze: 90, final: 480, finalAim: 290, finalFire: 310, toss: 540,
  calmLead: 120, calmStep: 400, calmFade: 180, calmFinal: 260 });
export const shootMs = (n, reduced = false) => (reduced ? SHOOT.calmLead + n * SHOOT.calmStep + SHOOT.calmFinal : SHOOT.lead + n * SHOOT.step(n) + SHOOT.final);
/**
 * Bezpieczeństwo fotosensytywne (WCAG 2.3.1: najwyżej 3 błyski w dowolnej sekundzie): dla rosnących czasów błysków (ms)
 * zwraca, które wolno odpalić — błysk, który byłby czwartym w oknie `win`, zostaje pominięty (zdjęcie bez flesza).
 */
export function flashPlan(times, win = 1000, max = 3) {
  const kept = [];
  return times.map((t) => { if (kept.filter((k) => t - k < win).length >= max) return false; kept.push(t); return true; });
}
/** Kadr zdjęcia grupy w układzie zdjęcia sceny (0…1); stare wywołania bez `rect` — kadr wokół `pos`. */
const shotRect = (s) => s.rect ?? { x: (s.pos?.x ?? 0.5) - 0.2, y: (s.pos?.y ?? 0.5) - 0.2, w: 0.4, h: 0.4 };
/** Odsłona nowej mapy: kamera startuje o tyle bliżej i osiada na kadrze bez tła poza sceną (czas = odlot + zapas). */
export const REVEAL_ZOOM = 1.12, REVEAL_TAIL_MS = 600;
export const revealCameraMs = (spinSec) => Math.round(spinSec * 1000 + REVEAL_TAIL_MS);
/** Krzywa osiadania kamery (ta sama w Foundry i w harnessie): szybki ruch pod tłem, łagodne dojście, gdy już widać mapę. */
export const cameraEase = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d, a, b) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? clamp(n, a, b) : d;
};
/** Jedna linia tekstu: znaki sterujące i białe znaki → spacja, przycięcie, limit znaków (po punktach kodowych, bez rozcinania par). */
const line = (v, max) => (typeof v === "string" ? [...v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("").trim() : "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
/**
 * Oddaj wątek: kolejne zadanie (bez minimalnego opóźnienia setTimeout), czyli już PO wyrenderowaniu klatki. scheduler.postTask,
 * a bez niego JEDEN stały MessageChannel z kolejką (kanał tworzony na każde wywołanie bywa sprzątany przez GC, zanim dostarczy
 * wiadomość — obietnica nigdy by się nie spełniła).
 */
const taskQ = [];
let taskCh = null;
const task = () => {
  if (globalThis.scheduler?.postTask) return globalThis.scheduler.postTask(() => {}, { priority: "user-visible" });
  return new Promise((r) => {
    if (!taskCh) { taskCh = new MessageChannel(); taskCh.port1.onmessage = () => taskQ.shift()?.(); }
    taskQ.push(r);
    taskCh.port2.postMessage(0);
  });
};

/** Lista nagłówków z tablicy, obiektu {0: …, 1: …} (pola formularza) albo tekstu wieloliniowego. Puste pozycje zostają (= domyślny). */
function storyList(v) {
  let arr = [];
  if (Array.isArray(v)) arr = v;
  else if (typeof v === "string") arr = v.split(/\r?\n/);
  else if (v && typeof v === "object") for (let i = 0; i < NEWSPAPER_LIMITS.stories; i++) arr.push(Object.hasOwn(v, i) ? v[i] : "");
  const out = arr.slice(0, NEWSPAPER_LIMITS.stories).map((s) => line(s, NEWSPAPER_LIMITS.story));
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/** Konfiguracja gazety z dowolnego wejścia (formularz, import, gniazdo, stary preset) — zawsze poprawny obiekt. */
export function sanitizeNewspaper(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const style = NEWSPAPER_STYLES.includes(r.style) ? r.style : DEFAULT_NEWSPAPER.style;
  const L = NEWSPAPER_LIMITS;
  return {
    style,
    // puste = tekst domyślny wyglądu (stare presety: pusta winieta / nagłówek dawały udawane litery — teraz prawdziwy tekst)
    masthead: line(r.masthead, L.masthead),
    // etykieta: brak klucza = domyślna wyglądu („Extra” / „Exclusive”), pusty tekst = bez etykiety
    kicker: typeof r.kicker === "string" ? line(r.kicker, L.kicker) : NEWSPAPER_DEFAULT_TEXT[style].kicker,
    headline: line(r.headline, L.headline),
    deck: line(r.deck, L.deck),
    caption: line(r.caption, L.caption),
    stories: storyList(r.stories),
    place: line(r.place, L.place),
    date: line(r.date, L.date),
    paper: typeof r.paper === "string" && HEX.test(r.paper) ? r.paper.toLowerCase() : DEFAULT_NEWSPAPER.paper,
    accent: typeof r.accent === "string" && HEX.test(r.accent) ? r.accent.toLowerCase() : DEFAULT_NEWSPAPER.accent,
    spinSec: Math.round(num(r.spinSec, DEFAULT_NEWSPAPER.spinSec, 1, 5) * 10) / 10,
    turns: Math.round(num(r.turns, DEFAULT_NEWSPAPER.turns, 1, 6)),
    direction: r.direction === "ccw" ? "ccw" : "cw",
    playerSkip: r.playerSkip === true,
    // stare presety nie mają pola → jedno zdjęcie (dotychczasowe zachowanie)
    shots: r.shots === "multi" ? "multi" : "single",
  };
}

/**
 * Nadpisania tekstu per scena: każde NIEPUSTE pole `ov` zastępuje pole presetu (puste = tekst presetu); nagłówki listy —
 * pozycja po pozycji (pusta linia = nagłówek presetu). Wygląd, kolory i obrót zawsze z presetu.
 */
export function applyNewspaperOverride(base, ov) {
  const b = sanitizeNewspaper(base);
  if (!ov || typeof ov !== "object") return b;
  const o = { ...b };
  for (const k of NEWSPAPER_TEXT_KEYS) { const v = line(ov[k], NEWSPAPER_LIMITS[k]); if (v) o[k] = v; }
  const s = storyList(ov.stories);
  o.stories = Array.from({ length: Math.max(b.stories.length, s.length) }, (_, i) => s[i] || b.stories[i] || "");
  // fotograf per scena: "single" / "multi"; puste (albo cokolwiek innego) = jak w presecie
  if (NEWSPAPER_SHOTS.includes(ov.shots)) o.shots = ov.shots;
  return sanitizeNewspaper(o);
}

const MONTHS_AP = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
/** Data po amerykańsku: „Saturday, November 8, 2026”. */
export const usDate = (d = new Date()) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

/**
 * Tekst do druku: pola konfiguracji, a w miejsce pustych — tekst domyślny wyglądu. `date` puste = dzisiejsza data (US);
 * `short` — skrót daty do datelinii („Nov. 8”), gdy wpisaną datę da się odczytać (inaczej pusty — dateline bez daty).
 */
export function newspaperText(d, now = new Date()) {
  const def = NEWSPAPER_DEFAULT_TEXT[d.style] ?? NEWSPAPER_DEFAULT_TEXT.classic;
  const pick = (k) => d[k] || def[k];
  let when = now;
  if (d.date) { const t = Date.parse(d.date); when = Number.isFinite(t) ? new Date(t) : null; }
  return {
    masthead: pick("masthead"), kicker: d.kicker ?? "", headline: pick("headline"), deck: pick("deck"), caption: pick("caption"),
    place: pick("place"), date: d.date || usDate(now), year: (when ?? now).getFullYear(),
    short: when ? `${MONTHS_AP[when.getMonth()]} ${when.getDate()}` : "",
    stories: def.stories.map((s, i) => d.stories?.[i] || s),
  };
}

export { clamp, shotRect, frame, task };
