/* Rozgrzewka shaderów (dev/perf-audit.md F4). Pierwsza kompilacja programów WebGL efektu na świeżym profilu przeglądarki
   blokuje wątek główny na ~1 s (synchroniczne getShaderParameter/getProgramParameter zaraz po kompilacji). Tu te same
   programy (te same źródła — ta sama funkcja create() rdzenia) kompilują się zawczasu i właściwe przygotowanie trafia już w
   pamięć programów GPU przeglądarki. Nic nie jest rysowane ani pokazywane.
   Od 2026-12-03 (stall-audit): create() rdzenia biegnie na NAGRYWAJĄCEJ atrapie kontekstu (żadnego wywołania GL, żadnego
   nowego kontekstu w wątku głównym — dawniej osobny kontekst WebGL2 na każdy rodzaj, getContext 150–170 ms przy zajętym GPU),
   a zebrane źródła programów kompiluje JEDEN wątek roboczy (shader-warm-worker.mjs) na własnym kontekście OffscreenCanvas.
   Bez workera, OffscreenCanvas albo KHR_parallel_shader_compile rozgrzewka nic nie robi (stan jak bez niej). */
import * as Core from "../../vendor/reveal-core.js";
import { workerClient } from "./worker-client.mjs";

const done = new Map(); // rodzaj → { p: Promise<boolean>, start(), at } (partia rozgrzewki, start idempotentny; at = koniec partii)
/** Partia starsza niż tyle ms jest przy `now` powtarzana: pamięć programów GPU jest wspólna dla całej przeglądarki i ograniczona,
 *  więc rozgrzewki innych modułów (np. moinen-maps: pogoda, ogień) potrafią wyrzucić z niej nasze programy (zmierzone 2026-12-04:
 *  po rozgrzewce map link efektu znów 0,1–0,9 s w wątku głównym). Ponowna partia trafia w pamięć dysku/GPU i kosztuje niewiele. */
const STALE_MS = 5000;
/** Diagnostyka (harness): czasy i liczba programów na partię. */
export const stats = [];

const warmWorker = workerClient(new URL("./shader-warm-worker.mjs", import.meta.url), { idleMs: 0, needs: ["OffscreenCanvas"] });

/**
 * Atrapa WebGL2RenderingContext: stałe z prototypu, każda metoda bez skutku, a źródła shaderów i powiązania atrybutów są
 * zapisywane przy linkProgram. Zapytania o stan odpowiadają jak sprawny kontekst (kompilacja/link OK, rozszerzenia są).
 */
function recordingGl(canvas, progs) {
  const P = globalThis.WebGL2RenderingContext?.prototype ?? {};
  const C = (k) => P[k];
  const params = { [C("MAX_TEXTURE_SIZE")]: 4096, [C("MAX_RENDERBUFFER_SIZE")]: 4096, [C("MAX_TEXTURE_IMAGE_UNITS")]: 16,
    [C("MAX_COMBINED_TEXTURE_IMAGE_UNITS")]: 32, [C("MAX_VERTEX_ATTRIBS")]: 16, [C("MAX_DRAW_BUFFERS")]: 8, [C("MAX_COLOR_ATTACHMENTS")]: 8 };
  const ext = new Proxy({}, { get: (t, k) => (typeof k === "string" && /^[A-Z0-9_]+$/.test(k) ? 0x9000 : () => null) });
  const fns = {
    createShader: (type) => ({ type, src: "" }),
    shaderSource: (sh, src) => { if (sh) sh.src = String(src); },
    createProgram: () => ({ sh: [], attribs: [], tfv: null }),
    attachShader: (p, sh) => { p?.sh.push(sh); },
    bindAttribLocation: (p, i, n) => { p?.attribs.push([i, n]); },
    transformFeedbackVaryings: (p, v, mode) => { if (p) p.tfv = [[...v], mode]; },
    linkProgram: (p) => {
      const vs = p?.sh.find((s) => s?.type === C("VERTEX_SHADER")), fs = p?.sh.find((s) => s?.type === C("FRAGMENT_SHADER"));
      if (vs?.src && fs?.src) progs.push({ vs: vs.src, fs: fs.src, attribs: [...p.attribs], tfv: p.tfv });
    },
    getShaderParameter: () => true,
    getProgramParameter: (p, pn) => (pn === C("LINK_STATUS") || pn === 0x91b1 ? true : 0),
    getShaderInfoLog: () => "", getProgramInfoLog: () => "",
    getParameter: (pn) => params[pn] ?? 0,
    getExtension: () => ext,
    getSupportedExtensions: () => [],
    getError: () => C("NO_ERROR"),
    isContextLost: () => false,
    checkFramebufferStatus: () => C("FRAMEBUFFER_COMPLETE"),
    getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
    getUniformLocation: () => ({}),
    getAttribLocation: () => 0,
    getUniformBlockIndex: () => 0,
    getContextAttributes: () => ({}),
    getSyncParameter: () => C("SIGNALED"),
    clientWaitSync: () => C("ALREADY_SIGNALED"),
  };
  const noop = () => {};
  const obj = () => ({});
  return new Proxy({}, {
    get(t, k) {
      if (k === "canvas") return canvas;
      if (k === "drawingBufferWidth") return canvas.width;
      if (k === "drawingBufferHeight") return canvas.height;
      if (k in fns) return fns[k];
      if (typeof k !== "string") return undefined;
      const v = P[k];
      if (typeof v === "number") return v;
      if (/^create/.test(k)) return obj; // tekstury, bufory, VAO… — nieprzezroczyste uchwyty
      return noop;
    },
  });
}

/** Źródła programów, które create() rodzaju `kind` (efekt, "glow" albo "intro" — nakładka szkicu) linkuje (bez żadnego wywołania GL). */
function recordPrograms(kind) {
  const progs = [];
  const c = document.createElement("canvas");
  c.width = 16; c.height = 16;
  let gl = null;
  c.getContext = (type) => (type === "webgl2" ? (gl ??= recordingGl(c, progs)) : null);
  let inst = null;
  try {
    inst = kind === "glow" ? Core.createGlow(c, {}) : kind === "intro" ? Core.createSketchIntro(c) : Core.getEffect(kind).create(c);
  } catch { /* rozgrzewka częściowa: to, co zdążyło się zlinkować, i tak się przyda */ }
  try { inst?.dispose?.(); } catch { /* */ }
  return progs;
}

/** Jedna partia rodzajów: nagraj programy (każdy rodzaj w osobnym zadaniu), skompiluj je wszystkie w workerze. */
async function warmBatch(kinds) {
  const rec = { kinds, recordMs: 0, progs: 0, ms: 0, ok: 0, error: null };
  stats.push(rec);
  if (!warmWorker.available) { rec.error = "worker"; return false; }
  const seen = new Set(), progs = [];
  for (const [i, k] of kinds.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 0));
    const t0 = performance.now();
    for (const p of recordPrograms(k)) {
      const key = `${p.vs}\u0000${p.fs}\u0000${JSON.stringify(p.attribs)}\u0000${JSON.stringify(p.tfv)}`;
      if (!seen.has(key)) { seen.add(key); progs.push(p); }
    }
    rec.recordMs += Math.round(performance.now() - t0);
  }
  rec.progs = progs.length;
  if (!progs.length) return false;
  const r = await warmWorker.call({ progs, maxMs: 30000 });
  rec.ms = r.ms ?? 0; rec.ok = r.ok ?? 0; rec.error = r.error ?? null;
  return !r.error;
}

/** MAX_TEXTURE_SIZE z kontekstu w wątku roboczym (bez tworzenia kontekstu WebGL w wątku głównym — przy zajętym GPU to
 *  synchroniczne czekanie, sekundy na starcie świata); null = worker niedostępny. */
export function gpuMaxTextureSize() {
  return warmWorker.call({ limits: true }).then((r) => (r.maxTex > 0 ? r.maxTex : null));
}

const idleTask = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 200));

/**
 * Rozgrzej programy efektów `effectIds` (i rozbłysku, gdy `glow`; nakładki szkicu, gdy `intro`) — w tle: nagranie w czasie bezczynności, kompilacja w
 * wątku roboczym; rodzaje z jednego wywołania idą jedną partią. Bezpieczne do wołania wielokrotnie (każdy rodzaj raz na
 * sesję; trwająca rozgrzewka rodzaju jest współdzielona; z `now` partia starsza niż STALE_MS jest powtarzana). `now` — partia (także czekająca już na bezczynność) startuje w
 * następnym zadaniu (odtwarzacz czeka na nią przed budową warstw). Obietnica: true = programy w pamięci GPU.
 */
export function warmShaders(effectIds = [], { glow = false, intro = false, now = false } = {}) {
  const kinds = [...new Set(effectIds.filter((id) => { try { return !!Core.getEffect(id); } catch { return false; } }))];
  if (glow) kinds.push("glow");
  if (intro) kinds.push("intro");
  const stale = (d) => now && d.at > 0 && performance.now() - d.at > STALE_MS;
  const fresh = kinds.filter((k) => !done.has(k) || stale(done.get(k)));
  if (fresh.length) {
    let started = false, resolve;
    const entry = { p: new Promise((r) => { resolve = r; }), start: () => {}, at: 0 };
    const end = (ok) => { entry.at = performance.now(); resolve(ok); };
    entry.start = () => { if (started) return; started = true; warmBatch(fresh).then(end, () => end(false)); };
    if (now) setTimeout(entry.start, 0); else idleTask(entry.start);
    for (const k of fresh) done.set(k, entry);
  }
  if (now) for (const k of kinds) setTimeout(done.get(k).start, 0);
  return Promise.all(kinds.map((k) => done.get(k).p));
}
