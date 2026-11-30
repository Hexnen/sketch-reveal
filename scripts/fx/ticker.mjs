/* Pasek wiadomości (news bar): czysty DOM + Web Animations API, bez Foundry — harness (tools/harness-ticker.html)
   importuje ten plik wprost. Klej Foundry (stan „na antenie”, aktualizacje na żywo, układ względem UI) jest w ticker-play.mjs.

   Trzy wyglądy (`look`), każdy z własnym układem, krojem, logiką koloru i choreografią — wspólny jest tylko rdzeń
   (kolejka wiadomości, pętla / jeden przebieg, aktualizacje na żywo, klapka / przesuw, zejście, ograniczony ruch):

   • broadcast — telewizja: ciemny blok kanału z lewej, belka z tytułem w kolorze akcentu, jasny pasek. Wejście: blok wycina
     się z lewej, pasek wyciąga się z bloku, belka wyrasta zza paska; zmiana wiadomości: pionowa klapka.
   • wire — dalekopis: papierowa taśma wklejona lekko krzywo, kanał i „na żywo” jako odciski pieczątek, tytuł jako
     przyklejony pasek gazety (szeryf), treść pisana maszynowo literą po literze (etykieta czerwoną częścią taśmy barwiącej);
     długi tekst przesuwa się razem z karetką. Wejście: taśma wysuwa się z lewej, pieczątki uderzają, tytuł spada na taśmę;
     zejście: tytuł się odkleja, taśma cofa się w lewo.
   • signal — sygnał (sci-fi): ciemne pasmo ze ściętym końcem, cienka szyna świetlna w kolorze akcentu, szeroki krój
     techniczny. Wejście: szyna rysuje się od lewej, pasmo otwiera się w dół z szyny, zakładka kanału i płytka tytułu wysuwają
     się z niej; zmiana wiadomości: stara gaśnie jak obraz kineskopu (do kreski), nową odsłania przejeżdżająca wiązka;
     zejście: wszystko zwija się do szyny, a szyna gaśnie w prawo.

   prefers-reduced-motion: tylko przenikanie, przesuw zamienia się w klapkę, pisanie maszynowe — w gotowy tekst. */
import { readHoldMs, crawlPxps, typeCps, typedHoldMs, settle, mk, enter, leave, STOP_SVG, prefersReducedMotion } from "./ticker-motion.mjs";
import { BROADCAST, LOOKS } from "./ticker-looks.mjs";
export { readHoldMs, prefersReducedMotion } from "./ticker-motion.mjs";

export const TICKER_MODES = ["loop", "once"];
export const TICKER_STYLES = ["flip", "crawl"];
export const TICKER_LOOKS = ["broadcast", "wire", "signal"];
export const TICKER_SIZES = { s: 0.85, m: 1, l: 1.2 };
export const TICKER_LIMITS = { items: 60, label: 24, text: 280, channel: 40, headline: 90, limitMin: 240 };
export const DEFAULT_TICKER = Object.freeze({
  look: "broadcast", channel: "", headline: "", accent: "#c8102e", live: true, mode: "loop", style: "flip", speed: 1, limitMin: 0, size: "m", items: [],
});

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9]{1,16}$/i;
const line = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v, lo, hi, d) => { const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export const tickerItemId = () => Math.random().toString(36).slice(2, 10) || "i0";

/** Dowolny obiekt → poprawna konfiguracja paska (nigdy nie rzuca). Pozycje: tablica albo obiekt {0:…,1:…} (expandObject).
    Stare presety (bez `look`) dostają wygląd „broadcast”. */
export function sanitizeTicker(raw) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const src = Array.isArray(r.items) ? r.items : r.items && typeof r.items === "object" ? Object.values(r.items) : [];
  const items = [], seen = new Set();
  for (const it of src) {
    if (!it || typeof it !== "object") continue;
    const text = line(it.text, TICKER_LIMITS.text);
    if (!text) continue;
    let id = typeof it.id === "string" && ID.test(it.id) && !seen.has(it.id) ? it.id : "";
    while (!id || seen.has(id)) id = tickerItemId();
    seen.add(id);
    items.push({ id, label: line(it.label, TICKER_LIMITS.label), text });
    if (items.length >= TICKER_LIMITS.items) break;
  }
  const D = DEFAULT_TICKER;
  return {
    look: TICKER_LOOKS.includes(r.look) ? r.look : D.look,
    channel: line(r.channel, TICKER_LIMITS.channel),
    headline: line(r.headline, TICKER_LIMITS.headline),
    accent: typeof r.accent === "string" && HEX.test(r.accent) ? r.accent.toLowerCase() : D.accent,
    live: typeof r.live === "boolean" ? r.live : D.live,
    mode: TICKER_MODES.includes(r.mode) ? r.mode : D.mode,
    style: TICKER_STYLES.includes(r.style) ? r.style : D.style,
    speed: Math.round(num(r.speed, 0.5, 2, D.speed) * 100) / 100,
    limitMin: Math.round(num(r.limitMin, 0, TICKER_LIMITS.limitMin, D.limitMin)),
    size: typeof r.size === "string" && Object.hasOwn(TICKER_SIZES, r.size) ? r.size : D.size,
    items,
  };
}

/* ---------------------------------------------------------------- kolor */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
function lum(c) {
  const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const TICKER_INK = "#0d1016";
const WHITE = [255, 255, 255], INK = rgb(TICKER_INK);
/** Kolor tekstu na tle `hex`: biały albo atrament — co daje większy kontrast. */
export function inkOn(hex) { const c = rgb(hex); return contrast(c, WHITE) >= contrast(c, INK) ? "#ffffff" : TICKER_INK; }
/** Ciemniejszy wariant akcentu (etykiety pod belką w kolorze akcentu nie mogą się z nią zlewać). */
export const deepen = (hex, k = 0.68) => toHex(rgb(hex).map((v) => v * k));
/**
 * Akcent jako kolor TEKSTU na podłożu `ground` z kontrastem ≥ `min`: na jasnym papierze przyciemniany, na ciemnym paśmie
 * rozjaśniany (barwa zostaje). Żółty akcent na papierze dalekopisu nie może zniknąć, ciemnoczerwony na paśmie sygnału też nie.
 */
export function accentOn(hex, ground, min = 4.5) {
  const g = rgb(ground), dark = lum(g) < 0.2;
  let c = rgb(hex);
  for (let i = 0; i < 24 && contrast(c, g) < min; i++) c = c.map((v) => (dark ? v + (255 - v) * 0.12 : v * 0.88));
  return toHex(c);
}

/** Podłoża wyglądów (tekst i etykiety są do nich dopasowywane). */
const GROUND = { broadcast: "#f1f2f4", wire: "#ebe6d9", signal: "#0b1017" };


/**
 * Szacowany czas jednego pełnego przebiegu (wejście + wszystkie pozycje + zejście), w ms. Tylko zapas dla GM-a w trybie
 * „jeden przebieg” (gdy jego karta jest w tle) — dokładny koniec wyznacza sam pasek.
 */
export function estimatePassMs(data, viewportPx = 1500, u = 23) {
  const d = sanitizeTicker(data), cw = u * 0.5;
  let ms = 1800;
  if (d.style === "crawl") {
    let w = viewportPx;
    for (const it of d.items) w += it.text.length * cw + it.label.length * cw * 0.85 + u * 3.2;
    return ms + (w / crawlPxps(u, d.speed)) * 1000;
  }
  for (const it of d.items) {
    if (d.look === "wire") { // pisanie maszynowe: czas pisania + krótkie trzymanie (długie teksty przesuwają się z karetką)
      const n = it.text.length + (it.label ? it.label.length + 3 : 0);
      ms += 700 + (n / typeCps(d.speed)) * 1000 + typedHoldMs(it.text.length, d.speed);
      continue;
    }
    const over = it.text.length * cw - (viewportPx - it.label.length * cw - u * 3);
    ms += 700 + (over > 0 ? (1400 + 1800) / d.speed + (over / crawlPxps(u, d.speed)) * 1000 : readHoldMs(it.text.length, d.speed));
  }
  return ms;
}



/* ================================================================ kolizje z dolnym UI innych modułów */
/** Znane dolne paski innych modułów — tylko podpowiedź (gdy siedzą głębiej w DOM); resztę znajduje przegląd ogólny. */
export const KNOWN_BOTTOM_UI = ["#mm-dir-bar", "#invincible-party"];
/** Nie są przeszkodą: sam pasek, okna aplikacji (rysują się nad paskiem i tak), dymki, menu, nakładki tego modułu. */
const NOT_OBSTACLE = ".srn, .application, .app, .window-app, #tooltip, .locked-tooltip, #context-menu, #notifications, .sketch-reveal-overlay, .sr-sync-hud";
const MIN_BAND = 320;

/** Kandydaci: dzieci <body> i #interface (tam moduły dokładają pływające paski) oraz znane selektory. */
function bottomCandidates(extra) {
  const out = new Set();
  const add = (el) => { if (el instanceof HTMLElement) out.add(el); };
  for (const el of document.body?.children ?? []) add(el);
  for (const el of document.getElementById("interface")?.children ?? []) add(el);
  for (const sel of extra) { try { document.querySelectorAll(sel).forEach(add); } catch { /* zły selektor */ } }
  return out;
}

/** Prostokąty widocznych, pływających (fixed / absolute / sticky) elementów UI w dolnej części ekranu. */
export function bottomObstacles(extra = KNOWN_BOTTOM_UI) {
  const W = innerWidth, H = innerHeight, boxes = [];
  for (const el of bottomCandidates(extra)) {
    if (el.matches(NOT_OBSTACLE)) continue;
    const cs = getComputedStyle(el);
    if (!/^(fixed|absolute|sticky)$/.test(cs.position) || cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= H) continue;
    if (r.width * r.height > W * H * 0.25) continue; // tło, płótno, nakładka pełnoekranowa
    if (r.bottom < H * 0.7) continue;                // nie sięga dołu ekranu (np. baner pauzy na środku)
    boxes.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, el });
  }
  return boxes;
}

/**
 * Odstępy paska {left, right, bottom} poprawione tak, żeby pasek nie zachodził na pływające dolne UI innych modułów:
 * przeszkoda w pasie paska → pasek wjeżdża nad nią; gdy to wymagałoby podniesienia o więcej niż `maxRise` wysokości okna
 * (wysoki panel przy krawędzi), pasek zwęża się od tej strony. Wynik nigdy nie jest niżej niż wejście (pasek makr zostaje
 * odsłonięty). `barHeight` — wysokość paska w px (z belką tytułu).
 */
export function avoidBottomUi(b, { barHeight = 0, gap = 8, maxRise = 0.42, obstacles = null } = {}) {
  const W = innerWidth, H = innerHeight;
  const out = { left: b.left, right: b.right, bottom: b.bottom };
  const boxes = obstacles ?? bottomObstacles();
  const h = Math.max(barHeight, 24);
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (const r of boxes) {
      const x0 = out.left, x1 = W - out.right, yTop = H - out.bottom - h, yBot = H - out.bottom;
      if (r.right <= x0 || r.left >= x1 || r.bottom <= yTop || r.top >= yBot) continue; // nie zachodzi
      const rise = H - r.top + gap;
      if (rise + h <= H * maxRise + b.bottom) { out.bottom = Math.max(out.bottom, rise); moved = true; continue; }
      // za wysoko, żeby nad tym wjechać: zwęź pasek od strony, przy której przeszkoda stoi
      const fromLeft = r.left - x0 < x1 - r.right;
      const left = fromLeft ? r.right + gap : out.left, right = fromLeft ? out.right : W - r.left + gap;
      if (W - left - right >= MIN_BAND) { out.left = left; out.right = right; moved = true; }
    }
    if (!moved) break;
  }
  return out;
}

/* ================================================================ pasek */
export class NewsBar {
  /**
   * @param {object} o
   * @param {object} o.data           konfiguracja (sanitizeTicker)
   * @param {HTMLElement} [o.host]    rodzic (domyślnie body); pasek ma position: fixed
   * @param {boolean} [o.reduced]     ograniczony ruch (domyślnie wg prefers-reduced-motion)
   * @param {boolean} [o.lite]        bez połysku przy wejściu i bez przebiegu światła (ustawienie wydajności)
   * @param {{live:string, stop:string, region:string}} [o.strings]
   * @param {(() => void)|null} [o.onStop]   przycisk „zdejmij” (tylko gdy podany — GM / podgląd)
   * @param {(() => void)|null} [o.onFinish] tryb „jeden przebieg”: wszystkie pozycje pokazane (przed zejściem)
   */
  constructor({ data, host = document.body, reduced = prefersReducedMotion(), lite = false, strings = {}, onStop = null, onFinish = null }) {
    this.data = sanitizeTicker(data);
    this.host = host; this.reduced = !!reduced; this.lite = !!lite;
    this.strings = { live: "LIVE", stop: "Take down", region: "News", ...strings };
    this.onStop = onStop; this.onFinish = onFinish;
    this.state = "idle"; this._gen = 0; this._timers = new Set(); this._raf = 0; this._wake = null; this._stale = new Set();
    this._ro = null; this._slotW = 0; this._exitT = 0;
    this._cur = null; this._frame = null; this._lastIdx = 0; this._shown = new Set(); this._bounds = null;
    this.finished = new Promise((res) => { this._resolveFinished = res; });
  }

  get look() { return LOOKS[this.data.look] ?? BROADCAST; }

  /* ---- DOM */
  _build() {
    const root = this.el = mk("section", `srn srn-${this.data.look}`);
    root.setAttribute("role", "region");
    root.setAttribute("aria-roledescription", this.strings.region);
    this._lookId = this.data.look;
    this.stopBtn = null; this.rail = null; this.scan = null; this.shadow = null; this.sheen = null;
    this.look.build(this);
    this._applyLook(this.data);
    if (this._bounds) this.setBounds(this._bounds);
    this.host.append(root);
    this._observe();
  }

  /** Przycisk „zdejmij” (tylko GM / podgląd): jedyne miejsce paska, które łapie wskaźnik. */
  _stopButton(parent) {
    if (!this.onStop) return;
    const b = this.stopBtn = mk("button", "srn-stop");
    b.type = "button"; b.innerHTML = STOP_SVG;
    b.setAttribute("aria-label", this.strings.stop); b.title = this.strings.stop;
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); this.onStop?.(); });
    parent.append(b);
  }

  /** Kolory, rozmiar, kanał, znacznik na żywo, tytuł — bez animacji (wołane przy budowie i przy aktualizacji). */
  _applyLook(d) {
    const s = this.el.style;
    const deep = deepen(d.accent);
    s.setProperty("--srn-accent", d.accent);
    s.setProperty("--srn-on-accent", inkOn(d.accent));
    s.setProperty("--srn-accent-deep", deep);
    s.setProperty("--srn-on-accent-deep", inkOn(deep));
    // akcent jako tekst na podłożu tego wyglądu (pieczątki na papierze, etykiety na ciemnym paśmie)
    s.setProperty("--srn-accent-ink", accentOn(d.accent, GROUND[this._lookId] ?? GROUND.broadcast));
    s.setProperty("--srn-k", String(TICKER_SIZES[d.size] ?? 1));
    this._uAt = 0;
    this.channel.textContent = d.channel;
    this.channel.hidden = !d.channel;
    this.liveTag.hidden = !d.live;
    const hasBrand = !!(d.channel || d.live);
    this.el.classList.toggle("srn-no-brand", !hasBrand);
    this.el.classList.toggle("srn-has-strap", !!d.headline);
    this.el.classList.toggle("srn-reduced", this.reduced);
    this.el.classList.toggle("srn-lite", this.lite);
    this.headline.textContent = d.headline;
    this.el.setAttribute("aria-label", [d.channel, d.headline].filter(Boolean).join(" — ") || this.strings.region);
    this.slot.setAttribute("aria-live", this._style() === "crawl" ? "off" : "polite");
  }

  /** Odstępy od krawędzi okna (UI Foundry): {left, right, bottom} w px. */
  setBounds(b) {
    this._bounds = b;
    if (!this.el || !b) return;
    for (const k of ["left", "right", "bottom"]) {
      const v = `${Math.round(Math.max(0, Number(b[k]) || 0))}px`;
      if (this.el.style.getPropertyValue(`--srn-${k}`) !== v) this.el.style.setProperty(`--srn-${k}`, v);
    }
  }

  /** Jednostka skali paska w px (= font-size paska; rośnie z wysokością okna i rozmiarem presetu). Czytana tylko po
   *  zmianie: wygląd/rozmiar (_applyLook) albo zmiana rozmiaru paska (ResizeObserver) — nie co kilkaset ms. */
  get _u() {
    if (!this._uAt) {
      this._uAt = 1;
      this._uPx = (this.line && parseFloat(getComputedStyle(this.line).fontSize)) || 23;
    }
    return this._uPx;
  }
  /** Szerokość pola tekstu (px) z pamięci — odświeżana po zmianie rozmiaru (ResizeObserver), nie czytana co klatkę przesuwu. */
  get _slotWidth() {
    if (!this._slotW || !this._ro) this._slotW = this.slot?.clientWidth ?? 0;
    return this._slotW;
  }
  /** Obserwator rozmiaru pola tekstu i linii paska: unieważnia zapamiętaną szerokość pola i jednostkę skali. */
  _observe() {
    this._ro?.disconnect(); this._ro = null;
    this._slotW = 0; this._uAt = 0;
    if (typeof ResizeObserver !== "function") return;
    this._ro = new ResizeObserver(() => { this._slotW = 0; this._uAt = 0; });
    if (this.slot) this._ro.observe(this.slot);
    if (this.line && this.line !== this.slot) this._ro.observe(this.line);
  }
  _style() { return this.reduced ? "flip" : this.data.style; }
  _alive(gen) { return gen === this._gen && this.state === "on"; }
  _sleep(ms) {
    return new Promise((res) => { const t = setTimeout(() => { this._timers.delete(t); res(); }, Math.max(0, ms)); this._timers.add(t); });
  }
  /** Czekaj na aktualizację listy (pusta lista w trybie pętli) — albo najwyżej `ms`. */
  _waitUpdate(ms = 4000) { return new Promise((res) => { this._wake = res; this._sleep(ms).then(res); }); }

  /* ---- wejście */
  start() {
    if (this.state !== "idle") return this;
    this._build();
    this.state = "on";
    const gen = ++this._gen;
    this._entry();
    const fonts = document.fonts?.ready ? Promise.race([document.fonts.ready, this._sleep(1500)]) : Promise.resolve();
    fonts.then(() => { if (this._alive(gen)) this._run(gen); });
    return this;
  }

  _entry() {
    if (this.reduced) {
      enter(this.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
      return;
    }
    this.look.entry(this);
  }

  /* ---- przebieg */
  _run(gen) {
    if (this._style() === "crawl") this._crawl(gen); else this._flipLoop(gen);
  }

  _finish(gen) {
    if (!this._alive(gen)) return;
    try { this.onFinish?.(); } catch (e) { console.warn("sketch-reveal | ticker onFinish", e); }
    this.exit();
  }

  /** Następna pozycja do pokazania (klapka) wg BIEŻĄCEJ listy — edycje na żywo działają od następnej zmiany. */
  _pickNext() {
    const list = this.data.items;
    if (!list.length) return null;
    const at = this._cur ? list.findIndex((x) => x.id === this._cur.id) : -1;
    if (this.data.mode === "once") {
      const start = at >= 0 ? at + 1 : Math.min(this._lastIdx, list.length);
      for (let k = 0; k < list.length; k++) { const it = list[(start + k) % list.length]; if (!this._shown.has(it.id)) return it; }
      return null;
    }
    // bieżąca usunięta: następną jest ta, która wskoczyła na jej miejsce
    const i = at >= 0 ? at + 1 : this._lastIdx;
    return list[i % list.length];
  }

  async _flipLoop(gen) {
    await this._sleep(this.reduced ? 200 : this.data.look === "wire" ? 900 : 640);
    while (this._alive(gen) && this._style() === "flip") {
      const item = this._pickNext();
      if (!item) {
        if (this.data.mode === "once" && this._shown.size) return this._finish(gen);
        await this._flipTo(null, gen);
        await this._waitUpdate();
        continue;
      }
      const same = this._cur && item.id === this._cur.id && item.text === this._cur.text && item.label === this._cur.label && this._frame;
      if (!same) await this._flipTo(item, gen);
      if (!this._alive(gen)) return;
      this._cur = item; this._shown.add(item.id);
      this._lastIdx = Math.max(0, this.data.items.findIndex((x) => x.id === item.id));
      if (same && this.look.dwell) await this._sleep(typedHoldMs(item.text.length, this.data.speed)); // ta sama (jedyna) wiadomość: nie pisz jej od nowa
      else if (this.look.dwell) await this.look.dwell(this, item, gen);
      else await this._dwell(item, gen);
    }
    if (this._alive(gen)) this._run(gen); // zmiana stylu w trakcie
  }

  /** Zmiana pozycji wg wyglądu; ograniczony ruch: przenikanie. */
  async _flipTo(item, gen) {
    const old = this._frame;
    const frame = item ? this.look.frame(this, item) : null;
    this._frame = frame;
    if (!item) this._cur = null;
    if (frame) this.slot.append(frame);
    let anims;
    if (this.reduced) {
      anims = [];
      if (old) anims.push(leave(old, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-in" }));
      if (frame) anims.push(enter(frame, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: old ? 120 : 0, easing: "ease-out" }));
    } else anims = this.look.swap(this, old, frame);
    await Promise.all(anims.map(settle));
    old?.remove();
    void gen;
  }

  /** Pozycja na pasku: krótka — czas czytania; długa — chwila, przewinięcie do końca stałą prędkością, chwila. */
  async _dwell(item, gen) {
    const frame = this._frame;
    const vp = frame?.querySelector(".srn-viewport"), tx = frame?.querySelector(".srn-text");
    const sp = this.data.speed;
    const over = !this.reduced && vp && tx ? tx.scrollWidth - vp.clientWidth : 0;
    if (over > 4) {
      frame.classList.add("srn-over");
      await this._sleep(1400 / sp);
      if (!this._alive(gen) || this._frame !== frame) return;
      const u = this._u, dist = over + u * 0.9;
      const a = tx.animate([{ transform: "none" }, { transform: `translateX(${-dist}px)` }], { duration: (dist / crawlPxps(u, sp)) * 1000, easing: "linear", fill: "forwards" });
      await settle(a);
      if (!this._alive(gen)) return;
      frame.classList.remove("srn-over");
      await this._sleep(1800 / sp);
    } else {
      await this._sleep(readHoldMs(item.text.length + item.label.length * 0.5, sp));
    }
  }

  /* ---- przesuw (crawl) */
  _segment(item) {
    const s = this.look.segment(this, item);
    s.setAttribute("aria-hidden", "true");
    return s;
  }

  _pickCrawl() {
    const list = this.data.items;
    if (!list.length) return null;
    if (this.data.mode === "once") {
      const at = this._cur ? list.findIndex((x) => x.id === this._cur.id) : -1;
      const start = at >= 0 ? at + 1 : Math.min(this._lastIdx, list.length);
      for (let k = 0; k < list.length; k++) { const it = list[(start + k) % list.length]; if (!this._shown.has(it.id)) return it; }
      return null;
    }
    return this._pickNext();
  }

  async _crawl(gen) {
    if (this._frame) { const f = this._frame; this._frame = null; await settle(leave(f, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 })); f.remove(); }
    await this._sleep(this._cur ? 0 : 560);
    if (!this._alive(gen)) return;
    const track = this._track = mk("div", "srn-track");
    this.slot.append(track);
    const segs = [];
    let offset = 0, spawnX = this._slotWidth, last = performance.now();
    const step = (now) => {
      if (!this._alive(gen)) return;
      if (this._style() !== "crawl") { // zmiana stylu: przesuw gaśnie, startuje klapka
        settle(leave(track, [{ opacity: 1 }, { opacity: 0 }], { duration: 220 })).then(() => track.remove());
        this._track = null; this._cur = null;
        return this._flipLoop(gen);
      }
      const dt = Math.min(1, Math.max(0, (now - last) / 1000)); last = now;
      const W = this._slotWidth;
      offset -= crawlPxps(this._u, this.data.speed) * dt;
      if (!segs.length && spawnX + offset < W) spawnX = W - offset; // pusto: następna pozycja wjeżdża od prawej krawędzi
      while (spawnX + offset < W + 16) {
        const it = this._pickCrawl();
        if (!it) break;
        this._cur = it; this._shown.add(it.id);
        this._lastIdx = Math.max(0, this.data.items.findIndex((x) => x.id === it.id));
        const el = this._segment(it);
        track.append(el);
        const w = el.offsetWidth;
        el.style.transform = `translate3d(${spawnX}px,0,0)`;
        segs.push({ el, x: spawnX, w });
        spawnX += w;
      }
      while (segs.length && segs[0].x + segs[0].w + offset < 0) segs.shift().el.remove();
      if (-offset > 50000 && segs.length) { // przesunięcie bazy: duże współrzędne tracą precyzję w transformacjach
        const base = segs[0].x;
        for (const s of segs) { s.x -= base; s.el.style.transform = `translate3d(${s.x}px,0,0)`; }
        spawnX -= base; offset += base;
      }
      track.style.transform = `translate3d(${offset}px,0,0)`;
      if (this.data.mode === "once" && !segs.length && this._shown.size && !this._pickCrawl()) return this._finish(gen);
      this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  }

  /* ---- aktualizacja na żywo */
  update(data) {
    const prev = this.data, d = sanitizeTicker(data);
    this.data = d;
    if (!this.el || this.state === "exiting" || this.state === "gone") return;
    if (d.look !== this._lookId) return this._relook();
    const strapWas = !!prev.headline, strapNow = !!d.headline;
    const hlChanged = strapWas && strapNow && prev.headline !== d.headline;
    this._applyLook(d);
    if (!strapWas && strapNow && !this.reduced) this.look.strapIn(this, 0);
    if (hlChanged && !this.reduced) this.look.headlineSwap(this, prev.headline);
    this._wake?.(); this._wake = null;
  }

  /** Zmiana wyglądu na antenie: stary pasek gaśnie, nowy wchodzi swoją choreografią i leci dalej od następnej wiadomości. */
  _relook() {
    if (this.state !== "on") return;
    const gen = ++this._gen;
    cancelAnimationFrame(this._raf);
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
    this._wake?.(); this._wake = null;
    this._scanAnim?.cancel(); this._scanAnim = null;
    const old = this.el;
    // stary pasek: usunięty po zejściu albo najpóźniej po 1,2 s (karta w tle); destroy() i koniec zejścia zdejmują go od razu
    this._stale.add(old);
    const drop = () => { clearTimeout(t); old.remove(); this._stale.delete(old); };
    const t = setTimeout(drop, 1200);
    settle(leave(old, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-in" })).then(drop);
    this._frame = null; this._track = null; this._cur = null;
    this._build();
    this._entry();
    this._sleep(this.reduced ? 0 : 200).then(() => { if (this._alive(gen)) this._run(gen); });
  }

  /* ---- zejście */
  /** Zdejmij pasek z animacją zejścia. Idempotentne; rozwiązuje się po usunięciu z DOM. */
  exit() {
    if (this.state === "idle") { this.state = "gone"; this._resolveFinished(); return this.finished; }
    if (this.state !== "on") return this.finished;
    this.state = "exiting";
    this._gen++;
    cancelAnimationFrame(this._raf);
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
    this._wake?.();
    if (this.stopBtn) this.stopBtn.disabled = true;
    let done;
    if (this.reduced) {
      this._scanAnim?.cancel();
      done = [leave(this.el, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-in" })];
    } else done = this.look.exit(this);
    const finalize = () => {
      clearTimeout(this._exitT); this._exitT = 0;
      if (this.state === "gone") return;
      this._scanAnim?.cancel();
      this._teardown();
      this.state = "gone";
      this._resolveFinished();
    };
    Promise.all(done.map(settle)).then(finalize);
    // karta w tle wstrzymuje animacje (finished nie przychodzi) — pasek i tak znika najpóźniej po chwili
    this._exitT = setTimeout(finalize, 1600);
    return this.finished;
  }

  /** Natychmiastowe usunięcie (bez animacji) — np. przy przeładowaniu modułu. */
  destroy() {
    this._gen++;
    cancelAnimationFrame(this._raf);
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
    clearTimeout(this._exitT); this._exitT = 0;
    this._scanAnim?.cancel();
    this._teardown();
    this.state = "gone";
    this._resolveFinished();
  }

  /** Zdejmij pasek z DOM razem z niedokończonymi starymi paskami (zmiana wyglądu) i obserwatorem rozmiaru. */
  _teardown() {
    this._ro?.disconnect(); this._ro = null;
    for (const old of this._stale) old.remove();
    this._stale.clear();
    this.el?.remove();
  }
}
