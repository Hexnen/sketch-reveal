/* Odtwarzacz reveal w czystym DOM/WebGL (bez Reacta i Foundry): port useRevealTimeline + useEffectCanvas +
   useSketchIntro + useGlow + kamera/ślad szkicu/napis z harnessu (roleplay, gałąź feat/foundry-sketch-reveal).
   Oś czasu: [faza szkicu 0..sec] → kolor startuje w colorAt% szkicu i trwa `duration` efektu → rozbłysk od from% koloru.
   Warstwy w wrapperze kamery (stacking context): efekt, ślad szkicu, rozbłysk, nakładka szkicu; napis poza kamerą. */
import * as Core from "../vendor/reveal-core.js";
import { effectParamsOf, samplePath } from "./config.mjs";
import { CINEMA_IN, getEffect, isPlain } from "./fx/plain.mjs";
import { cameraActive, cameraMax, createCamera, oversampleStyle, swayActive } from "./fx/camera.mjs";
import { GLOW_DEFAULT_OPTS, createCoverageProvider, createGlowLayer, glowAt, sanitizeGlow } from "./fx/glow.mjs";
import {
  DEFAULT_PERF, createAutoQuality, createFpsBadge, createFpsMeter, createFrameGate, previewSide, sanitizePerf,
} from "./fx/perf.mjs";
import { createResidue, sceneIsolation } from "./fx/residue.mjs";
import { gpuMaxTextureSize, warmShaders } from "./fx/shader-warm.mjs";
import { createTitle } from "./fx/title.mjs";
import { workerClient } from "./fx/worker-client.mjs";

/** Teksty znaczników FPS / auto-jakości z lang (poza Foundry, np. w harnessach: domyślne z perf.mjs). */
function perfBadgeStrings() {
  const i18n = globalThis.game?.i18n;
  if (!i18n) return {};
  const L = (k) => i18n.localize(`SKETCHREVEAL.Perf.Badge.${k}`);
  return { idle: L("Idle"), frames: L("Frames"), limit: L("Limit"), autoFull: L("AutoFull"), autoPrefix: L("AutoPrefix"),
    autoWatching: L("AutoWatching"), autoLastChange: L("AutoLastChange"), steps: { lite: L("StepLite"), "1.5": L("Step15"), "1": L("Step1") } };
}

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------------------------------------------------------------- obrazy */
let maxSideCache = 0;
export function revealMaxSide() {
  if (maxSideCache) return maxSideCache;
  maxSideCache = 4096;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (gl) { maxSideCache = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)); gl.getExtension("WEBGL_lose_context")?.loseContext(); }
  } catch { /* zostaje 4096 */ }
  return maxSideCache;
}

let maxSideP = null;
/** revealMaxSide() bez kontekstu WebGL w wątku głównym (limit z wątku roboczego); bez workera — revealMaxSide(). */
function revealMaxSideAsync() {
  if (maxSideCache) return Promise.resolve(maxSideCache);
  return (maxSideP ??= gpuMaxTextureSize().catch(() => null).then((m) => {
    if (!maxSideCache) { if (m > 0) maxSideCache = Math.min(4096, m); else revealMaxSide(); }
    return maxSideCache;
  }));
}

async function loadImage(src) {
  const img = new Image();
  img.decoding = "async";
  img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode();
  return img;
}

const imgW = (s) => s.naturalWidth || s.width;
const imgH = (s) => s.naturalHeight || s.height;

/* Obrazy (dev/perf-audit.md F2/F3/F6). Źródłem dla wszystkich warstw zostaje <img> jak dawniej (rysunki 2D w analizach
   i skalowaniu dają z <img> inne piksele niż z ImageBitmap przy dużym pomniejszeniu), ale:
   - plik jest pobierany raz (fetch → Blob, pamięć niżej) i <img> dekoduje go z blob URL — bez drugiego żądania;
   - dla obrazów, których tekstura z ImageBitmap jest bajt w bajt ta sama (bitmapSafe), rdzeń dostaje bliźniaka do
     texImage2D (setUploadTwin): upload 7–8× szybszy, bo Chromium konwertuje <img> przy KAŻDYM texImage2D. */
const BMP_OPTS = { premultiplyAlpha: "none", colorSpaceConversion: "default", imageOrientation: "from-image" };

/* Pamięć pobranych plików (Blob, nie zdekodowane piksele): rozgrzewka (preloadImages) i powtórki tego samego obrazu nie
   pobierają go ponownie (Foundry wysyła `Cache-Control: no-store`, więc cache HTTP nie pomaga). Ten sam obiekt Blob =
   te same bajty, więc służy też za identyfikator zawartości (tusz szkicu liczony raz — F7). */
const BLOB_TTL_MS = 10 * 60_000, BLOB_MAX_BYTES = 160 * 1024 * 1024;
const blobCache = new Map(); // absolutny URL → { p: Promise<Blob>, at, size }
const absUrl = (u) => { try { return new URL(u, location.href).href; } catch { return String(u); } };
function pruneBlobs() {
  const now = performance.now();
  let total = 0;
  for (const [k, e] of [...blobCache].reverse()) { // od najnowszych
    if (now - e.at > BLOB_TTL_MS || (total += e.size) > BLOB_MAX_BYTES) blobCache.delete(k);
  }
}
/** Plik obrazu jako Blob (z pamięci, gdy świeży). Te same zasady co <img crossOrigin="anonymous">: CORS, ciasteczka tylko same-origin. */
export function fetchImageBlob(url) {
  const key = absUrl(samplePath(url)); // stara ścieżka PNG wbudowanego przykładu → WebP
  const cacheable = /^https?:/i.test(key);
  if (cacheable) {
    pruneBlobs();
    const hit = blobCache.get(key);
    if (hit) { blobCache.delete(key); blobCache.set(key, hit); return hit.p; }
  }
  const e = { at: performance.now(), size: 0, p: null };
  e.p = fetch(key, { mode: "cors", credentials: "same-origin" })
    // arrayBuffer → Blob zamiast r.blob(): duże odpowiedzi (> ~10 MB) w r.blob() kończyły się „Failed to fetch” (Edge headless)
    .then(async (r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return new Blob([await r.arrayBuffer()], { type: r.headers.get("content-type") || "" }); })
    .then((b) => { e.size = b.size; if (cacheable) pruneBlobs(); return b; }, (err) => { if (blobCache.get(key) === e) blobCache.delete(key); throw err; });
  if (cacheable) blobCache.set(key, e);
  return e.p;
}

/**
 * Czy tekstura z ImageBitmap tego pliku jest bajt w bajt ta sama co z <img>? Zmierzone (readPixels tekstury, ANGLE D3D11):
 * - nieprzezroczysty PNG bez zarządzania kolorem (iCCP/cHRM/gAMA/cICP/tRNS);
 * - prosty WebP bez alfy: stratny „VP8 ” (wbudowane przykłady, q80/q95) i bezstratny „VP8L” z bitem alfy = 0 (2026-12-03).
 *   Rozszerzony „VP8X” (profil ICC, EXIF, alfa, animacja) — bez bliźniaka.
 * JPEG (także bez EXIF i ICC), PNG z alfą lub profilem, AVIF, GIF, SVG… — bez bliźniaka (tam ImageBitmap dawał inne piksele:
 * dekoder, premultiplikacja, konwersja koloru).
 */
export async function bitmapSafe(blob) {
  try {
    const b = new Uint8Array(await blob.slice(0, Math.min(blob.size, 256 * 1024)).arrayBuffer());
    const u32 = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    // WebP: RIFF....WEBP + pierwszy fragment; VP8L: bajt 20 = 0x2f, potem 14+14 bitów rozmiaru i bit alfy (bit 4 bajtu 24)
    if (tag(0) === "RIFF" && tag(8) === "WEBP") return tag(12) === "VP8 " || (tag(12) === "VP8L" && b[20] === 0x2f && !(b[24] & 0x10));
    if (!(b[0] === 0x89 && tag(1).startsWith("PNG")) || tag(12) !== "IHDR" || b[25] === 4 || b[25] === 6) return false; // PNG bez kanału alfa
    for (let o = 8; o + 8 <= b.length;) {
      const n = u32(o), t = tag(o + 4);
      if (t === "iCCP" || t === "cHRM" || t === "gAMA" || t === "cICP" || t === "tRNS") return false;
      if (t === "IDAT" || t === "IEND") return true;
      o += 12 + n;
    }
  } catch { /* */ }
  return false;
}

/** Obraz odtwarzacza: `src` (<img> dla warstw i śladu szkicu), `up` (bliźniak do uploadu albo null). */
function picOf(img, up) {
  if (up && (up.width !== img.naturalWidth || up.height !== img.naturalHeight)) up = null; // na wszelki wypadek
  if (up) Core.setUploadTwin(img, up);
  return { src: img, up };
}

/* <img> z pliku BMP tych samych pikseli (fx/bmp-worker.mjs), tylko dla obrazów z bliźniakiem (bitmapSafe: dekodowanie
   ImageBitmap = dekodowanie <img>). Rysunki na płótnach CPU z takiego <img> dają bajt w bajt to samo co z <img> oryginału
   (każda skala — zmierzone 2026-12-04; na płótnie GPU <img> WebP szedł przez dekodowanie YUV na GPU: różnice ≤ 2/255 na części
   pikseli, teraz te same piksele co tekstury efektów), a pierwszy rysunek na płótnie CPU (analizy rozbłysku, nakładki szkicu, efektów) nie dekoduje
   WebP/PNG synchronicznie w wątku głównym (~70–100 ms przy 2752 px), tylko kopiuje piksele (~20 ms). Bez workera albo przy
   błędzie zostaje <img> oryginału (jak dawniej). */
const bmpWorker = workerClient(new URL("./fx/bmp-worker.mjs", import.meta.url), { idleMs: 30_000, needs: ["OffscreenCanvas", "createImageBitmap"] });
async function bmpImage(blob, owned) {
  if (!bmpWorker.available) return null;
  let b = null;
  try { b = await createImageBitmap(blob, BMP_OPTS); } catch { return null; }
  const r = await bmpWorker.call({ bmp: b }, [b], 30_000);
  if (!r.blob) return null;
  try { return await loadImage(owned.url(r.blob)); } catch { return null; }
}

async function loadPic(url, owned) {
  url = samplePath(url); // stara ścieżka PNG wbudowanego przykładu → WebP (rozgrzewka trzyma ten sam klucz)
  let blob = null;
  try { blob = await fetchImageBlob(url); } catch { /* np. CORS — dawna droga zgłosi ten sam błąd */ }
  if (!blob) return picOf(await loadImage(url), null);
  const u = owned.url(blob);
  const safe = await bitmapSafe(blob);
  const [img, up] = await Promise.all([
    safe ? bmpImage(blob, owned).then((i) => i ?? loadImage(u)) : loadImage(u),
    safe ? createImageBitmap(blob, BMP_OPTS).then((b) => owned.bmp(b), () => null) : null,
  ]);
  Core.setImageContentId(img, blob);
  return picOf(img, up);
}

/** Płótno → obraz odtwarzacza dawną drogą (PNG → <img>; źródło rysunków 2D bez zmian); bliźniak z płótna, gdy `twin` (nieprzezroczyste — zmierzone bajt w bajt). */
async function picFromCanvas(c, owned, twin) {
  const up = twin ? await createImageBitmap(c, { premultiplyAlpha: "none" }).then((b) => owned.bmp(b), () => null) : null;
  // BMP z wątku roboczego zamiast kodowania PNG (przy 4K to sekundy czekania przed przejściem)
  const img = await bmpImage(c, owned) ?? await canvasToImage(c, owned);
  c.width = 0; c.height = 0;
  return picOf(img, up);
}

/** Obraz > `max` → kopia pomniejszona (wygładzanie „high” jak dawniej); inaczej ten sam obiekt. */
async function fitPic(pic, owned, max = revealMaxSide()) {
  const img = pic.src, W = img.naturalWidth, H = img.naturalHeight, k = max / Math.max(W, H);
  if (!(k < 1)) return pic;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, c.width, c.height);
  return picFromCanvas(c, owned, !!pic.up);
}

async function canvasToImage(c, owned) {
  // OffscreenCanvas.convertToBlob, nie c.toBlob: toBlob koduje w „wolnej chwili” przeglądarki, której przy działającym
  // Foundry brakuje — potrafiło czekać ok. 7 s
  let blob = null;
  if (globalThis.OffscreenCanvas) {
    const o = new OffscreenCanvas(c.width, c.height);
    o.getContext("2d").drawImage(c, 0, 0);
    blob = await o.convertToBlob({ type: "image/png" }).catch(() => null);
  }
  blob ??= await new Promise((r) => c.toBlob(r, "image/png"));
  const url = URL.createObjectURL(blob);
  owned.push(url);
  return loadImage(url);
}

/** Biały arkusz (tryb nakładania): ImageBitmap płótna zamiast PNG (F3) — jednolita biel jest ta sama w każdej drodze (zmierzone). */
async function blankImage(w, h, owned) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  // płótno CPU (willReadFrequently): ImageBitmap z płótna GPU czekał synchronicznie na GPU (~25 ms przy 2752 px, stall-audit 2026-12-04)
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
  try { const b = owned.bmp(await createImageBitmap(c, { premultiplyAlpha: "none" })); c.width = 0; c.height = 0; return b; } catch { /* */ }
  return canvasToImage(c, owned);
}

/** Zdekodowane piksele zwalniane zaraz po dispose (nie czekają na GC); z zapasem na odroczone zadania warstw. */
function closeLater(bitmaps) {
  if (bitmaps.length) setTimeout(() => { for (const b of bitmaps) try { b.close(); } catch { /* */ } }, 2000);
}

/** Ustąp wątkowi głównemu między krokami budowy warstw (F5): bez rAF — karta w tle nie może wstrzymać przygotowania. */
const yieldTask = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield()
  : new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); r(); }; ch.port2.postMessage(0); }));

/** Najdłuższe czekanie przygotowania na rozgrzewkę shaderów efektu (ms). */
const WARM_WAIT_MS = 4000;

/* ---------------------------------------------------------------- odtwarzacz */
export class RevealPlayer {
  /**
   * @param {object} o
   * @param {HTMLElement} o.container  element sceny (position != static, ma rozmiar)
   * @param {string} o.sketchUrl
   * @param {string} o.paintedUrl
   * @param {object} o.config          zsanityzowana konfiguracja (config.mjs)
   * @param {"contain"|"cover"} [o.fit]
   * @param {object} [o.perf]          ustawienia wydajności klienta (fx/perf.mjs)
   * @param {object[]|null} [o.hints]  podpowiedzi świateł z AI (LightHint[])
   * @param {boolean} [o.hintsStrict]
   */
  constructor({ container, sketchUrl, paintedUrl, config, fit = "contain", perf, hints = null, hintsStrict = false, onPhase = null }) {
    this.onPhase = onPhase; this._ph0 = performance.now();
    this.container = container; this.sketchUrl = sketchUrl; this.paintedUrl = paintedUrl;
    if (!sketchUrl && isPlain(config?.effectId)) this.sketchUrl = paintedUrl; // Clean/Cinematic obywają się bez szkicu
    this.cfg = config; this.fit = fit; this.hints = hints; this.hintsStrict = hintsStrict;
    this.perfBase = sanitizePerf(perf ?? DEFAULT_PERF);
    this.perf = this.perfBase;
    this.progress = 0; this.playing = false; this.disposed = false; this._raf = 0; this._over = 0;
    this._owned = {
      disposed: false, urls: [], bitmaps: [],
      push(u) { if (this.disposed) URL.revokeObjectURL(u); else this.urls.push(u); },
      url(blob) { const u = URL.createObjectURL(blob); this.push(u); return u; },
      bmp(b) { if (this.disposed) closeLater([b]); else this.bitmaps.push(b); return b; },
    };
    this._gen = 0; this._done = null; this._side = -1; this._lastM = null; this._liveLast = 0; this._loopOn = false;
    this.meter = createFpsMeter();
    this.finished = new Promise((res) => { this._done = res; });
    this._buildDom();
  }

  /* ---- DOM */
  _buildDom() {
    const mk = (cls) => { const e = document.createElement("div"); e.className = cls; return e; };
    this.frame = mk("sr-frame");          // ramka o proporcjach obrazu (contain/cover względem kontenera)
    this.cam = mk("sr-cam");              // wrapper kamery = stacking context sceny
    this.frame.append(this.cam);
    this.container.append(this.frame);
    this._ro = new ResizeObserver(() => this._layout());
    this._ro.observe(this.container);
  }

  _layout() {
    if (!this.W) return;
    const cw = this.container.clientWidth, ch = this.container.clientHeight;
    if (!cw || !ch) return;
    const k = (this.fit === "cover" ? Math.max : Math.min)(cw / this.W, ch / this.H);
    this.frame.style.width = `${this.W * k}px`;
    this.frame.style.height = `${this.H * k}px`;
    this._layoutBars();
  }

  /* ---- pasy filmowe (Cinematic): wysokość i miejsce liczone od WIDOCZNEJ części ramki (przy `cover` ramka wystaje) */
  _layoutBars() {
    if (!this.barEls) return;
    const fh = this.frame.clientHeight, ch = this.container.clientHeight || fh;
    const off = Math.max(0, (fh - ch) / 2), h = Math.min(fh, ch) * this.bars * this._barsIn;
    for (const [i, el] of this.barEls.entries()) {
      el.style.height = `${h}px`;
      el.style[i ? "bottom" : "top"] = `${off}px`;
    }
    // napis mieści się między pasami („na dole” nie leży na krawędzi pasa)
    const title = this.frame.querySelector(":scope > .sr-title");
    if (title) title.style.top = title.style.bottom = `${off + h}px`;
  }

  /** Wysokość pasów w chwili p osi (wjeżdżają razem z obrazem). */
  _updateBars(p) {
    if (!this.barEls) return;
    const t = Math.max(0, Math.min(1, (p * this.total) / CINEMA_IN)), k = t * t * (3 - 2 * t);
    if (k === this._barsIn) return;
    this._barsIn = k;
    this._layoutBars();
  }

  /** Diagnostyka: raport fazy przygotowania (czas od startu) — np. przez gniazdo do GM. */
  _ph(name) { try { this.onPhase?.(name, Math.round(performance.now() - this._ph0)); } catch { /* */ } }

  /* ---- przygotowanie */
  async prepare() {
    const cfg = this.cfg;
    this._ph("start");
    const [s0, p0] = await Promise.all([loadPic(this.sketchUrl, this._owned), loadPic(this.paintedUrl, this._owned)]);
    this.uploadTwins = [!!s0.up, !!p0.up]; // diagnostyka: czy tekstury idą z ImageBitmap
    this._ph("images-loaded");
    if (this.disposed) return;
    const max = await revealMaxSideAsync();
    if (this.disposed) return;
    // od razu do rozmiaru, którego potrzebuje ekran (jedno zmniejszanie zamiast dwóch: do limitu GPU, potem do podglądu)
    this.W = imgW(p0.src); this.H = imgH(p0.src); this.aspect = this.W / this.H;
    // Clean/Cinematic: obraz stoi albo rusza się tylko ruchem własnego rodzaju
    this.camera = isPlain(cfg.effectId) ? { zoom: null, sway: null } : { zoom: cfg.zoom, sway: cfg.sway };
    this._layout();
    const side = previewSide(this.perf.preview, this.frame.clientWidth ? this.frame : this.container, cameraMax(this.camera, this.aspect));
    const limit = side > 0 ? Math.min(max, side) : max;
    this._baseScale = Math.min(limit, this.W > this.H ? this.W : this.H) / Math.min(max, Math.max(this.W, this.H)); // ziarno papieru jak w pełnym
    const [sketch, painted] = await Promise.all([fitPic(s0, this._owned, limit), fitPic(p0, this._owned, limit)]);
    if (this.disposed) return;
    this.W = imgW(painted.src); this.H = imgH(painted.src);
    // szkic o innym rozmiarze niż malunek: rdzeń zakłada ten sam rozmiar → przeskaluj szkic na rozmiar malunku
    if (imgW(sketch.src) === this.W && imgH(sketch.src) === this.H) this.sketch = sketch;
    else {
      const c = document.createElement("canvas");
      c.width = this.W; c.height = this.H;
      c.getContext("2d").drawImage(sketch.src, 0, 0, this.W, this.H);
      this.sketch = await picFromCanvas(c, this._owned, !!sketch.up);
      if (this.disposed) return;
    }
    this.painted = painted;
    this._ph("images-fitted");
    this._layout();

    this.aspect = this.W / this.H;
    // napis w ramce obrazu (jak w oryginale): rozmiar liter liczony od szerokości obrazu, nie okna; eksport składa go tak samo
    const barsPct = cfg.effectId === "cinematic" ? effectParamsOf(cfg).bars : 0;
    this.bars = Math.max(0, Math.min(20, barsPct || 0)) / 100; this._barsIn = 0;
    if (this.bars > 0) { // przed napisem: napis leży na pasie
      this.barEls = ["top", "bottom"].map((side) => { const e = document.createElement("div"); e.className = `sr-bar sr-bar-${side}`; return e; });
      this.frame.append(...this.barEls);
    }
    this.title = createTitle({ host: this.frame, opts: cfg.title, lite: this.perf.liteTitle });
    this._timeline();
    this.cameraCtl = createCamera({ el: this.cam, camera: this.camera, total: this.total, aspect: this.aspect });

    this._ph("title-camera-ready");
    // programy efektu (rozbłysku, nakładki szkicu) skompilowane poza wątkiem głównym, zanim create() je zlinkuje: wtedy link to trafienie w
    // pamięć programów GPU, a nie ~0,1–1 s synchronicznego czekania (pierwszy splash przed końcem rozgrzewki z `ready`).
    // Za zasłoną/barierą; po WARM_WAIT_MS budowa idzie dalej jak dawniej.
    await Promise.race([warmShaders([cfg.effectId], { glow: this.glowSec > 0, intro: this.sec > 0, now: true }), new Promise((r) => setTimeout(r, WARM_WAIT_MS))]);
    if (this.disposed) return;
    await this._buildLayers(await this._side_for(this.perf));
    this._ph("layers-ready");
    if (this.disposed) return;

    // znaczniki wydajności
    const badgeStrings = perfBadgeStrings();
    if (this.perfBase.fpsMeter) this.fpsBadge = createFpsBadge(this.container, this.meter, this.perfBase.fpsLimit, badgeStrings);
    if (this.perfBase.autoQuality) {
      // tylko podczas animacji: po jej końcu żywe światło tyka celowo ~30/20 fps i nie może obniżać jakości
      this.auto = createAutoQuality({ host: this.container, meter: this.meter, perf: this.perfBase, active: () => this.playing, strings: badgeStrings, onChange: (p) => { this.setPerf(p).catch((e) => console.warn("sketch-reveal | setPerf", e)); } });
    }
    this._apply(0);
  }

  /**
   * Oś czasu: [faza szkicu][kolor][rozbłysk] + ogon napisu (animacje wejścia/zaniku napisu muszą się zmieścić na osi,
   * inaczej przy domyślnych ustawieniach zanik nigdy by się nie odegrał). Wołana też po awarii fazy szkicu.
   */
  _timeline() {
    const cfg = this.cfg, intro = cfg.intro, plain = isPlain(cfg.effectId), glow = this.glowOpts = sanitizeGlow(cfg.glow ?? GLOW_DEFAULT_OPTS);
    const useIntro = intro.enabled && !plain && !this._introFailed;
    this.sec = useIntro ? Math.max(0.2, intro.seconds) : 0;
    this.colorAt = Math.max(0, Math.min(100, intro.colorAt ?? 100)) / 100;
    this.overlap = this.sec > 0 && this.colorAt < 1;
    this.cs = this.sec * this.colorAt;
    const params = effectParamsOf(cfg);
    this.effectDur = typeof params.duration === "number" ? params.duration : 6;
    this.glowSec = glow.enabled && !plain ? Math.max(0.1, glow.params.duration) : 0;
    this.glowStart = this.cs + this.effectDur * Math.max(0, Math.min(100, glow.from ?? 100)) / 100;
    let total = this.glowSec > 0 ? Math.max(this.sec, this.cs + this.effectDur, this.glowStart + this.glowSec) : Math.max(this.sec, this.cs + this.effectDur);
    // napis pojawia się w chwili appearAt × oś bazowa (jak dotąd), a jego własny zegar trwa D s — oś dostaje ogon, żeby zanik
    // zdążył się odegrać (najwyżej +25 s). Opcje napisu dostają appearAt przeliczony na dłuższą oś, więc moment startu się nie zmienia.
    const base = total, D = cfg.title.enabled ? this.title?.duration?.() ?? 0 : 0;
    if (D > 0) total = Math.max(base, Math.min(cfg.title.appearAt * base + D, base + 25));
    this.total = total;
    if (this.title) this.title.setOpts({ ...cfg.title, appearAt: Math.min(0.95, (cfg.title.appearAt * base) / total) });
  }

  /* ---- rozdzielczość podglądu */
  async _side_for(perf) {
    // rozmiar obrazu NA EKRANIE (przy `cover` większy niż okno), z zapasem na ruch: płótno zmniejszane dopiero przez CSS, bez
    // mipmap, „faluje” przy przybliżaniu
    const side = previewSide(perf.preview, this.frame.clientWidth ? this.frame : this.container, cameraMax(this.camera, this.aspect));
    return side > 0 && Math.max(this.W, this.H) > side ? side : 0;
  }

  async _scaledImages(side) {
    if (!side) return { sketch: this.sketch, painted: this.painted, scale: 1 };
    this._scaleCache ??= new Map();
    if (!this._scaleCache.has(side)) {
      const [sketch, painted] = await Promise.all([fitPic(this.sketch, this._owned, side), fitPic(this.painted, this._owned, side)]);
      this._scaleCache.set(side, { sketch, painted, scale: imgW(painted.src) / imgW(this.painted.src) });
    }
    return this._scaleCache.get(side);
  }

  /* ---- warstwy */
  _teardownLayers() {
    // najpierw odpiąć płótna od DOM (F1): rozbłysk i nakładka szkicu zwalniają kontekst WebGL po 1 s, gdy płótno jest
    // odłączone w chwili dispose(), a po 10 s, gdy wisi w DOM — kilka szybkich powtórek dobijało do limitu 16 kontekstów
    this.cam.replaceChildren();
    for (const k of ["effect", "intro", "glow", "residue"]) {
      try { this[k]?.dispose?.(); } catch { /* */ }
      this[k] = null;
    }
    this.effectCanvas = this.introCanvas = null;
    this._stage = null;
    if (this._shown) { this._disposeLayers(this._shown); this._shown = null; }
  }

  /** Zabiera bieżący komplet warstw z pól (pola → null) razem z jego węzłami DOM. */
  _takeLayers(nodes) {
    const set = { nodes };
    for (const k of ["effect", "intro", "glow", "residue", "effectCanvas", "introCanvas"]) { set[k] = this[k]; this[k] = null; }
    this._stage = null;
    return set;
  }

  /** Sprząta komplet z _takeLayers: najpierw węzły z DOM (F1), potem dispose(). */
  _disposeLayers(set) {
    for (const n of set.nodes ?? []) n.remove();
    for (const k of ["effect", "intro", "glow", "residue"]) { try { set[k]?.dispose?.(); } catch { /* */ } }
  }

  /** (Re)buduje efekt, ślad szkicu, rozbłysk i nakładkę szkicu na kopii obrazów o boku `side` (0 = pełne). */
  async _buildLayers(side) {
    const gen = ++this._gen; // nowsza przebudowa (auto-jakość) unieważnia starszą: po każdym await `stale()` → wyjście
    const stale = () => this.disposed || gen !== this._gen;
    // F5: pierwsza budowa (za zasłoną, nic jeszcze nie gra) ustępuje wątkowi między krokami — bez jednego długiego zadania.
    // Przebudowa w trakcie odtwarzania (auto-jakość) zostaje jednym zadaniem jak dotąd (żadna klatka bez części warstw).
    const step = this._built ? async () => {} : yieldTask;
    const cfg = this.cfg, pics = await this._scaledImages(side), scale = pics.scale;
    if (stale()) return;
    const sketch = pics.sketch.src, painted = pics.painted.src, pw = imgW(painted), ph = imgH(painted), grain = scale * (this._baseScale ?? 1);
    // Przebudowa w trakcie odtwarzania (auto-jakość): stare warstwy zostają na ekranie i dalej się renderują (_apply czyta
    // `_shown`), a nowe powstają w niewidocznym `stage` i wchodzą na ich miejsce dopiero gotowe (po whenReady) — bez pustej
    // klatki i bez nakładki szkicu cofniętej do p=0 na czas ponownej wektoryzacji.
    let host = this.cam, stage = null;
    if (this._built) {
      if (!this._shown) this._shown = this._takeLayers([...this.cam.children]);
      else this._disposeLayers(this._takeLayers(this._stage ? [this._stage] : [])); // nowsza przebudowa: porzuć niedokończony komplet poprzedniej
      stage = this._stage = document.createElement("div");
      stage.style.cssText = "position:absolute;inset:0;visibility:hidden;pointer-events:none";
      this.cam.append(stage);
      host = stage;
    } else this._teardownLayers();
    this._side = side;
    const sw = (p) => (typeof p.paperScale === "number" ? { ...p, paperScale: p.paperScale * grain } : p); // ziarno papieru w uv jak w oryginale
    const params = effectParamsOf(cfg);
    const mkCanvas = (cls) => { const c = document.createElement("canvas"); c.className = `sr-canvas ${cls}`; return c; };

    // efekt koloru (w trybie nakładania dostaje biały arkusz zamiast szkicu — szkic rysuje nakładka)
    this.effectCanvas = mkCanvas("sr-effect");
    host.append(this.effectCanvas);
    this.effectCanvas.width = pw; this.effectCanvas.height = ph;
    this.effect = getEffect(cfg.effectId).create(this.effectCanvas);
    await step(); // kontekst i programy efektu osobno od uploadu obrazów (stall-audit 2026-12-04: razem 52–87 ms jednego zadania)
    if (stale()) return;
    const effSketch = this.overlap ? await blankImage(pw, ph, this._owned) : sketch;
    if (stale()) return; // warstwy tej przebudowy sprzątnie nowsza (albo dispose)
    this.effect.setImages(effSketch, painted);
    this.effect.setParams(sw(params));
    this._ph("effect-created");
    // szew nakładki z klatką p=0 efektu: odczyt w tym samym zadaniu co setImages (jak dawniej) — późniejsze przerwy (F5)
    // nie mogą zmienić klatki, którą czyta (asynchroniczny preprocessing efektu biegnie dalej między zadaniami)
    // pierwsza budowa: odczyt przez bufor GPU (polecenie odczytu w tym zadaniu, piksele po sygnale fence — bez czekania na GPU
    // w wątku głównym); przebudowa w trakcie odtwarzania — jak dawniej, w jednym zadaniu
    const wantSeam = this.sec > 0 && !this.overlap;
    const seamP = wantSeam ? (this._built ? Promise.resolve(this._seamPixels(pw, ph)) : this._seamPixelsAsync(pw, ph)) : null;
    const eff = this.effect; // pokrycie należy do efektu TEGO kompletu (pole `effect` dostanie nowszy przy przebudowie)
    this.coverage = createCoverageProvider(() => eff, cfg.effectId);
    await step();
    if (stale()) return;

    // ślad szkicu pod malunkiem
    if (cfg.residue > 0 && !isPlain(cfg.effectId)) {
      this.residue = createResidue({ host, sketchImage: sketch, percent: cfg.residue, onBlendChange: () => this._isolate() });
    }
    // rozbłysk
    if (this.glowSec > 0) {
      this.glow = createGlowLayer({
        host, images: { sketch, painted }, params: this.glowOpts.params, effectCanvas: this.effectCanvas,
        coverage: this.coverage, hints: this.hints, hintsStrict: this.hintsStrict,
      });
      await step();
      if (stale()) return;
    }
    // nakładka rysowania szkicu
    if (this.sec > 0) {
      this.introCanvas = mkCanvas("sr-intro");
      host.append(this.introCanvas);
      Object.assign(this.introCanvas.style, oversampleStyle(this.camera, this.aspect) ?? {});
      let it = null;
      try {
        it = Core.createSketchIntro(this.introCanvas);
        const ip = sw({ ...cfg.intro.params, ...cfg.paper, seconds: cfg.intro.seconds });
        if (this.overlap) { ip.paper = false; this.introCanvas.style.mixBlendMode = "multiply"; }
        it.setParams?.(ip);
        it.setSketch(sketch, pw, ph);
        this.intro = it;
      } catch (e) {
        try { it?.dispose?.(); } catch { /* */ }
        this._introFailedWith(e, sketch, painted);
      }
      const seam = seamP ? await seamP : null;
      if (stale()) return;
      if (this.intro && seam) {
        await step(); // cel szwu (upload + odcień papieru) osobno od tworzenia nakładki
        if (stale()) return;
        try { this.intro.setTarget?.(seam, pw, ph); } catch { /* bez szwu nakładka kończy na szkicu */ }
      }
    }
    this._isolate();
    // gotowość asynchronicznych warstw (efekty z preprocessingiem, wektoryzacja szkicu, analiza świateł)
    const waits = [];
    this._ph(`waiting effect=${this.effect.isReady?.()} intro=${this.intro?.isReady?.()} glow=${!!this.glow}`);
    if (this.effect.isReady?.() === false) waits.push(this.effect.whenReady?.().then(() => this._ph("effect-ready")).catch(() => {}));
    if (this.intro?.isReady?.() === false) waits.push(this.intro.whenReady?.().catch(() => {}));
    if (this.glow) waits.push(this.glow.whenReady());
    await Promise.all(waits);
    if (stale()) return;
    if (stage) { // zamiana: nowe węzły do kamery (za starymi), stare precz, potem stage
      for (const n of [...stage.children]) this.cam.append(n);
      stage.remove(); this._stage = null;
      const old = this._shown; this._shown = null;
      if (old) this._disposeLayers(old);
      this._isolate();
      this._lastP = NaN;
    }
    this._built = true;
  }

  /** Faza szkicu niedostępna: bez niej przelicz CAŁĄ oś (total, glowStart, kamera); w trybie nakładania efekt dostał biały arkusz — wróć do prawdziwego szkicu. */
  _introFailedWith(e, sketch, painted) {
    console.warn("sketch-reveal | faza szkicu niedostępna, pomijam", e);
    this.intro = null; this.introCanvas?.remove(); this.introCanvas = null;
    const wasOverlap = this.overlap;
    this._introFailed = true;
    this._timeline();
    this.cameraCtl?.set?.({ total: this.total });
    if (wasOverlap) this.effect.setImages(sketch, painted);
  }

  _isolate() {
    const blend = !!(this._shown ?? this).residue?.blendMode;
    this.cam.style.isolation = sceneIsolation(this.glowSec > 0, blend, this.overlap);
  }

  /** Klatka p=0 efektu (RGBA) do szwu z nakładką szkicu; null = pusta/błąd (wtedy nakładka kończy na szkicu). */
  _seamPixels(w, h) {
    try {
      this.effect.setProgress(0); this.effect.render();
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(this.effectCanvas, 0, 0);
      const d = g.getImageData(0, 0, w, h).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] | d[i + 1] | d[i + 2]) return d;
    } catch { /* */ }
    return null;
  }

  /**
   * Jak _seamPixels, ale bez synchronicznego odczytu z GPU (drawImage płótna WebGL + getImageData: 60–140 ms jednego zadania
   * przy zajętym GPU, stall-audit 2026-12-04): klatka p=0 renderowana i kopiowana do bufora (PIXEL_PACK_BUFFER) w TYM zadaniu,
   * piksele odbierane po sygnale fence. Kontekst efektu bez alfy (alpha: false) i rozmiar 1:1 → te same bajty co dawna droga
   * (sprawdzone w pomiarze). Inne warunki albo błąd → dawna droga.
   */
  async _seamPixelsAsync(w, h) {
    let gl = null;
    try { gl = this.effectCanvas.getContext("webgl2"); } catch { /* */ }
    if (!gl?.fenceSync || gl.isContextLost() || gl.getContextAttributes()?.alpha !== false
      || gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) return this._seamPixels(w, h);
    let buf = null, sync = null;
    const free = () => { try { if (sync) gl.deleteSync(sync); if (buf) gl.deleteBuffer(buf); } catch { /* */ } sync = buf = null; };
    try {
      this.effect.setProgress(0); this.effect.render();
      const fb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), pack = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
      const align = gl.getParameter(gl.PACK_ALIGNMENT);
      buf = gl.createBuffer();
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.pixelStorei(gl.PACK_ALIGNMENT, align);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
    } catch { free(); return this._seamPixels(w, h); }
    try {
      for (const t0 = performance.now(); ;) {
        await new Promise((r) => setTimeout(r, 8));
        if (this.disposed || gl.isContextLost()) { free(); return null; }
        const st = gl.clientWaitSync(sync, 0, 0);
        if (st === gl.ALREADY_SIGNALED || st === gl.CONDITION_SATISFIED) break;
        if (st === gl.WAIT_FAILED || performance.now() - t0 > 10_000) { free(); return null; }
      }
      const raw = new Uint8Array(w * h * 4), out = new Uint8ClampedArray(w * h * 4), row = w * 4;
      const pack = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, raw);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
      free();
      for (let y = 0; y < h; y++) out.set(raw.subarray((h - 1 - y) * row, (h - y) * row), y * row); // GL: wiersze od dołu
      for (let i = 0; i < out.length; i += 4) if (out[i] | out[i + 1] | out[i + 2]) return out;
      return null;
    } catch { free(); return null; }
  }

  /* ---- ustawienia wydajności w trakcie (auto-jakość) */
  async setPerf(perf) {
    if (this.disposed) return;
    this.perf = perf;
    this.title?.setLite(perf.liteTitle);
    if (perf.fpsLimit !== this._gateLimit) { this._gateLimit = perf.fpsLimit; this._gate = createFrameGate(perf.fpsLimit); }
    const side = await this._side_for(perf);
    if (side !== this._side && !this.disposed) {
      try { await this._buildLayers(side); this._lastP = NaN; this._apply(this.progress); } catch (e) { console.warn("sketch-reveal | przebudowa warstw", e); }
    }
  }

  /* ---- oś czasu */
  _at(p) {
    const { sec, cs, effectDur, total, overlap, glowSec, glowStart } = this;
    const t = p * total;
    const effectProgress = Math.max(0, Math.min(1, (t - cs) / effectDur)); // cs = 0 bez fazy szkicu
    const introProgress = sec > 0 ? Math.min(1, t / sec) : 1;
    const introOpacity = overlap ? 1 - smooth(0.85, 1, effectProgress) : 1; // ołówek widać, póki się rysuje
    const introVisible = sec > 0 && (overlap ? introOpacity > 0.001 : t < sec);
    return { effectProgress, introProgress, introOpacity, introVisible, ...glowAt(t, glowStart, glowSec) };
  }

  /** `over` = sekundy po końcu osi (żywe światło, kołysanie live) — wtedy odświeżamy tylko warstwy, które żyją. */
  _apply(p, over = 0) {
    if (this.disposed) return;
    this.progress = p;
    if (p === this._lastP && this._lastM && over > 0) {
      const m = this._lastM;
      try {
        (this._shown ?? this).glow?.update(m.glowProgress, m.glowVisible, m.glowIdle + over, m.effectProgress);
        this.cameraCtl.update(p, over);
      } catch (e) { console.warn("sketch-reveal | live", e); }
      return;
    }
    const m = this._at(p);
    this._lastP = p; this._lastM = m;
    this._updateBars(p);
    const L = this._shown ?? this; // w trakcie przebudowy na żywo rysujemy komplet, który jest na ekranie
    try {
      L.effect.setProgress(m.effectProgress);
      L.effect.render();
      if (L.intro) {
        L.introCanvas.style.opacity = String(m.introOpacity);
        L.introCanvas.style.display = m.introVisible ? "" : "none";
        if (m.introVisible) L.intro.render(m.introProgress); else L.intro.release?.();
      }
      L.residue?.update(m.effectProgress);
      if (L.glow) {
        L.glow.canvas.style.display = m.glowVisible ? "" : "none";
        L.glow.update(m.glowProgress, m.glowVisible, m.glowIdle + over, m.effectProgress);
      }
    } catch (e) { console.warn("sketch-reveal | render", e); }
    this.cameraCtl.update(p, over);
    this.title.update(p, this.total);
    this.onProgress?.(p);
  }

  /* ---- sterowanie */
  _liveWanted() { return !!(this._shown ?? this).glow?.isAlive() || (this.cfg.sway?.live && swayActive(this.cfg.sway) && cameraActive(this.camera)); }

  _ensureLoop() {
    if (this._loopOn || this.disposed) return;
    this._loopOn = true;
    const tick = (now) => {
      if (this.disposed) return;
      if (!this.playing && !(this.progress >= 1 && this._liveWanted())) { this._loopOn = false; return; }
      this._raf = requestAnimationFrame(tick);
      if (this._gate && !this._gate(now)) return; // limit klatek: ten tyk bez pracy
      const t0w = performance.now();
      if (this.playing) {
        // zegar ścienny (nie sumowanie dt): wolny klient gubi klatki, ale nie rozjeżdża się z innymi
        const p = Math.min(1, this._startP + Math.max(0, t0w - this._t0) / 1000 / Math.max(0.1, this.total));
        this._apply(p);
        if (p >= 1) { this.playing = false; this._endAt = t0w; this._done(); }
      } else if (t0w - this._liveLast >= (this.glowOpts.params.quality === "low" ? 50 : 33)) {
        this._liveLast = t0w;
        this._apply(1, (t0w - this._endAt) / 1000);
      } else return;
      this.meter.tick(now, performance.now() - t0w);
    };
    this._raf = requestAnimationFrame(tick);
  }

  setProgress(p) {
    this.playing = false; this._over = 0;
    this._lastP = NaN;
    this._apply(Math.max(0, Math.min(1, p)));
  }

  play() {
    if (this.disposed) return this.finished;
    if (this.playing) return this.finished;
    if (this.progress >= 1) { this._lastP = NaN; this._apply(0); }
    this.playing = true;
    this._startP = this.progress; this._t0 = performance.now();
    this._gateLimit = this.perf.fpsLimit; this._gate = createFrameGate(this.perf.fpsLimit);
    this._ensureLoop();
    return this.finished;
  }

  /** Przeskocz do końca (czysty obraz; żywe światło/kołysanie dalej tykają). */
  skip() {
    if (this.progress >= 1 && !this.playing) return;
    this.playing = false; this._lastP = NaN;
    this._apply(1);
    this._endAt = performance.now();
    this._done();
    this._ensureLoop();
  }

  /** Zanik napisu przy zamykaniu nakładki — napis jest w kontenerze, który i tak się rozpływa; zostawione dla zgodności. */
  setTitleExit() {}

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.playing = false;
    cancelAnimationFrame(this._raf);
    this._ro?.disconnect();
    try { this.auto?.dispose(); this.fpsBadge?.dispose(); } catch { /* */ }
    try { this.title?.dispose(); this.cameraCtl?.dispose(); } catch { /* */ }
    this.frame.remove(); // F1: płótna poza DOM przed dispose() warstw → krótkie zwolnienie kontekstów WebGL
    this._teardownLayers();
    this._owned.disposed = true;
    for (const u of this._owned.urls) URL.revokeObjectURL(u);
    closeLater(this._owned.bitmaps.splice(0));
    this._scaleCache?.clear();
    this._done?.();
  }
}
