/* Panorama (splash kinowy z warstw z paralaksą): schemat konfiguracji, wartości domyślne i sanityzacja.
   Czysty moduł (bez Foundry): używa go magazyn presetów, formularz, odtwarzacz i harness. Wszystko serializowalne (JSON).
   Warstwy idą od tyłu (niebo) do przodu (pierwszy plan); głębia 0 = stoi, 1 = rusza się najmocniej. Warstwa z prostokątem
   (w > 0) to „duszek” (np. sterowiec) — mały obraz w kadrze warstwy, opcjonalnie kołyszący się. */
import { DEFAULT_TITLE, sanitizeTitle } from "./title.mjs";

export const PANORAMA_LIMITS = Object.freeze({ layers: 8, lamps: 12, src: 500 });
export const PANORAMA_IN = Object.freeze(["fade", "rise"]);
export const PANORAMA_OUT = Object.freeze(["fade", "black"]);
export const PANORAMA_BARS = Object.freeze(["slide", "open", "static"]);

const HEX = /^#[0-9a-f]{6}$/i;
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, d, lo, hi) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const bool = (v, d) => (typeof v === "boolean" ? v : d);
const hex = (v, d) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);
/** Ścieżka obrazu: tylko względna albo z tego samego źródła (jak import presetu) — sprawdza to wołający przy imporcie; tu typ i długość. */
const src = (v) => (typeof v === "string" ? v.trim().slice(0, PANORAMA_LIMITS.src) : "");

export const DEFAULT_PANORAMA = Object.freeze({
  layers: [],
  duration: 11,     // s całego splasha (z wejściem i wyjściem); napis może go wydłużyć
  inSec: 1.6, inStyle: "fade",   // fade = z czerni; rise = plany teatralne wjeżdżają od dołu jeden po drugim
  outSec: 1.6, outStyle: "fade", // fade = rozpłynięcie w scenę; black = ściemnienie
  titleAt: 1.4,     // s od startu do pojawienia się napisu
  title: { ...DEFAULT_TITLE, enabled: true, text: "", subtitle: "", place: "center", appearAt: 0, stay: 3, scale: 0.85 },
  bars: { on: true, aspect: 2.35, motion: "slide", color: "#000000" },
  camera: { drift: 1, push: 4, cursor: false },
  atmos: {
    clouds: true,
    haze: { on: true, color: "#fff0cd", alpha: 0.2 },
    fog: { on: true, color: "#ffecc8", alpha: 0.1 },
    wisps: { on: true, color: "#fff4dc", alpha: 0.16 },
    rays: { on: false, x: 68, y: 28, w: 40, h: 70 },
    glint: { on: false, layer: 1, top: 48, height: 22, x: 68, y: 22, w: 30, h: 55 },
    signal: { on: false, x: 62, y: 15.6, size: 12 },
    lamps: [],
    rain: 0,
    grain: { color: "#281e14", alpha: 0.4 },
    backdrop: 0.7,  // jasność rozmytego tła za paskami (widać je tylko, gdy paski wjeżdżają / zjeżdżają)
  },
  playerSkip: false,
});

function sanitizeLayer(raw) {
  if (!isObj(raw)) return null;
  const s = src(raw.src);
  if (!s) return null;
  const l = { src: s, depth: num(raw.depth, 0.5, 0, 1.5) };
  const w = num(raw.w, 0, 0, 100);
  if (w > 0) Object.assign(l, { x: num(raw.x, 0, -50, 150), y: num(raw.y, 0, -50, 150), w, h: num(raw.h, 0, 0, 100), bob: bool(raw.bob, false) });
  return l;
}

function sanitizeLamps(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const l of raw) {
    if (!isObj(l)) continue;
    out.push({ x: num(l.x, 50, 0, 100), y: num(l.y, 50, 0, 100), size: num(l.size, 7, 1, 30) });
    if (out.length >= PANORAMA_LIMITS.lamps) break;
  }
  return out;
}

/** Dowolny obiekt → poprawna konfiguracja panoramy (nigdy nie rzuca). */
export function sanitizePanorama(raw) {
  const d = DEFAULT_PANORAMA, r = isObj(raw) ? raw : {};
  const a = isObj(r.atmos) ? r.atmos : {}, da = d.atmos;
  const tone = (x, def) => { const o = isObj(x) ? x : {}; return { on: bool(o.on, def.on), color: hex(o.color, def.color), alpha: num(o.alpha, def.alpha, 0, 1) }; };
  const rect = (x, def, extra = {}) => {
    const o = isObj(x) ? x : {};
    const out = { on: bool(o.on, def.on) };
    for (const k of Object.keys(def)) if (k !== "on") out[k] = num(o[k], def[k], extra[k]?.[0] ?? 0, extra[k]?.[1] ?? 100);
    return out;
  };
  const bars = isObj(r.bars) ? r.bars : {}, cam = isObj(r.camera) ? r.camera : {}, gr = isObj(a.grain) ? a.grain : {};
  const title = sanitizeTitle({ ...d.title, ...(isObj(r.title) ? r.title : {}) });
  return {
    layers: (Array.isArray(r.layers) ? r.layers : []).map(sanitizeLayer).filter(Boolean).slice(0, PANORAMA_LIMITS.layers),
    duration: num(r.duration, d.duration, 3, 60),
    inSec: num(r.inSec, d.inSec, 0, 6), inStyle: pick(r.inStyle, PANORAMA_IN, d.inStyle),
    outSec: num(r.outSec, d.outSec, 0, 6), outStyle: pick(r.outStyle, PANORAMA_OUT, d.outStyle),
    titleAt: num(r.titleAt, d.titleAt, 0, 30),
    title,
    bars: { on: bool(bars.on, d.bars.on), aspect: num(bars.aspect, d.bars.aspect, 1.6, 3), motion: pick(bars.motion, PANORAMA_BARS, d.bars.motion), color: hex(bars.color, d.bars.color) },
    camera: { drift: num(cam.drift, d.camera.drift, 0, 2), push: num(cam.push, d.camera.push, 0, 12), cursor: bool(cam.cursor, d.camera.cursor) },
    atmos: {
      clouds: bool(a.clouds, da.clouds),
      haze: tone(a.haze, da.haze), fog: tone(a.fog, da.fog), wisps: tone(a.wisps, da.wisps),
      rays: rect(a.rays, da.rays),
      glint: rect(a.glint, da.glint, { layer: [0, PANORAMA_LIMITS.layers - 1] }),
      signal: rect(a.signal, da.signal, { size: [1, 40] }),
      lamps: sanitizeLamps(a.lamps),
      rain: num(a.rain, da.rain, 0, 1),
      grain: { color: hex(gr.color, da.grain.color), alpha: num(gr.alpha, da.grain.alpha, 0, 1) },
      backdrop: num(a.backdrop, da.backdrop, 0, 1),
    },
    playerSkip: bool(r.playerSkip, d.playerSkip),
  };
}

/** Lampy jako tekst formularza: „x,y[,rozmiar]; …” (procenty kadru pierwszego planu) ↔ tablica. */
export const lampsToText = (lamps) => lamps.map((l) => [l.x, l.y, l.size].join(",")).join("; ");
export function lampsFromText(s) {
  if (typeof s !== "string") return [];
  return sanitizeLamps(s.split(/[;\n]/).map((p) => p.split(",").map((v) => Number(v.trim()))).filter((v) => v.length >= 2 && v.every(Number.isFinite))
    .map(([x, y, size]) => ({ x, y, size: size ?? 7 })));
}

/** Adresy wszystkich obrazów panoramy (rozgrzewka, ikona makra). */
export const panoramaUrls = (p) => sanitizePanorama(p).layers.map((l) => l.src);

/**
 * Długość osi (s): czas splasha, ale nie krócej niż napis potrzebuje do końca zaniku (titleDur = własny zegar napisu)
 * plus wyjście; najwyżej +20 s ponad ustawiony czas.
 */
export function panoramaTotal(p, titleDur = 0) {
  const need = titleDur > 0 ? p.titleAt + titleDur * 0.8 + p.outSec : 0;
  return Math.max(p.duration, Math.min(need, p.duration + 20), p.inSec + p.outSec + 0.5);
}

/** Proporcje kadru obrazu między paskami: na wąskim / pionowym ekranie kadr ma co najmniej 56% wysokości okna. */
export const BAND_MIN = 0.56;
export function bandRect(vw, vh, bars) {
  if (!bars?.on) return { top: 0, height: vh };
  const h = Math.min(vh, Math.max(vw / bars.aspect, vh * BAND_MIN));
  return { top: (vh - h) / 2, height: h };
}
