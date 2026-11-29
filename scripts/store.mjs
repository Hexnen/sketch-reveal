/* Magazyn: presety (ustawienie świata + wbudowane przykłady) i konfiguracja per scena (flagi sceny). */
import { LIGHT_HINT_KINDS } from "../vendor/reveal-core.js";
import { MODULE_ID, defaultConfig, deepMerge, sanitizeConfig } from "./config.mjs";
import { sanitizeTicker } from "./fx/ticker.mjs";
import { applyNewspaperOverride, sanitizeNewspaper } from "./fx/newspaper.mjs";

const SAMPLES = `modules/${MODULE_ID}/samples`;

/** Wbudowane przykłady (para testowa z repo roleplay) — tylko do odczytu, można je zduplikować. */
export const BUILTIN_PRESETS = [
  { id: "builtin-ulica", name: "Ulica nocą (neony)", kind: "splash", builtin: true,
    sketch: `${SAMPLES}/ulica/sketch.png`, painted: `${SAMPLES}/ulica/painted.png`,
    config: { effectId: "spread", title: { enabled: true, text: "Neonowa ulica", place: "bottom" } } },
  { id: "builtin-miasto", name: "Miasto za dnia", kind: "transition", builtin: true,
    sketch: `${SAMPLES}/miasto/sketch.png`, painted: `${SAMPLES}/miasto/painted.png`,
    config: { effectId: "speedpaint" } },
  { id: "builtin-baza", name: "Podziemna baza (ekrany)", kind: "transition", builtin: true,
    sketch: `${SAMPLES}/baza/sketch.png`, painted: `${SAMPLES}/baza/painted.png`,
    config: { effectId: "watercolor", intro: { enabled: true, seconds: 6, colorAt: 80 } } },
  { id: "builtin-news", name: "Serwis informacyjny (przykład)", kind: "ticker", builtin: true, sketch: "", painted: "",
    ticker: sanitizeTicker({ channel: "Kanał 7", headline: "Smok nad Kamiennym Mostem", accent: "#c8102e", live: true, mode: "loop", style: "flip", items: [
      { id: "n1", label: "Pilne", text: "Smok widziany nad Kamiennym Mostem — straż miejska zamyka przeprawę do odwołania" },
      { id: "n2", label: "Gospodarka", text: "Ceny zboża w Dolnym Grodzie wzrosły o 30 procent" },
      { id: "n3", label: "", text: "Karawana z Południa spóźniona o trzy dni" },
      { id: "n4", label: "Pogoda", text: "Nad Marchiami Północnymi zbiera się burza — żeglarze zostają w portach" },
    ] }) },
  { id: "builtin-gazeta", name: "Wirująca gazeta (przykład)", kind: "newspaper", builtin: true, sketch: "", painted: "",
    // teksty puste = domyślne amerykańskie teksty wyglądu („The Harbor City Clarion”, EXTRA…), MG wpisuje własne w edytorze
    newspaper: sanitizeNewspaper({ style: "classic", spinSec: 2.4, turns: 3, direction: "cw" }) },
  { id: "builtin-tabloid", name: "Wirujący tabloid (przykład)", kind: "newspaper", builtin: true, sketch: "", painted: "",
    newspaper: sanitizeNewspaper({ style: "modern", accent: "#d0121b", spinSec: 2.2, turns: 3, direction: "ccw" }) },
];

export const PRESET_KINDS = ["splash", "transition", "ticker", "newspaper"];
export const isTicker = (p) => p?.kind === "ticker";
/** Gazeta: przejście sceny bez obrazów (zrzut widoku gracza), własna konfiguracja w `newspaper`. */
export const isNewspaper = (p) => p?.kind === "newspaper";

export function registerStore() {
  // onChange (u wszystkich klientów): pasek na antenie i otwarte okna odświeżają się po zapisie presetu
  game.settings.register(MODULE_ID, "presets", { scope: "world", config: false, type: Object, default: {},
    onChange: () => Hooks.callAll("sketchReveal.presets") });
  // jeden pisarz presetów: operacje (zapis/usunięcie jednego klucza) idą do aktywnego GM-a (S6 worldStore)
  CONFIG.queries[PRESET_QUERY] = handlePresetQuery;
}

const userPresets = () => foundry.utils.deepClone(game.settings.get(MODULE_ID, "presets") ?? {});

/** Wszystkie presety: wbudowane + użytkownika (lista). */
export function listPresets() {
  return [...BUILTIN_PRESETS, ...Object.values(userPresets())];
}

export function getPreset(id) {
  if (typeof id !== "string") return null;
  const mine = userPresets();
  // hasOwn: id typu "constructor"/"__proto__" (np. z flagi obcej sceny) nie może zwrócić prototypu obiektu
  return BUILTIN_PRESETS.find((p) => p.id === id) ?? (Object.hasOwn(mine, id) ? mine[id] : null);
}

/** Ładunek dla odtwarzacza z presetu (obrazy + konfiguracja + podpowiedzi AI). */
export function presetPayload(preset, config = preset.config) {
  return { sketchUrl: preset.sketch, paintedUrl: preset.painted, config: sanitizeConfig(config), name: preset.name,
    hints: preset.hints?.length ? preset.hints : null, hintsStrict: !!preset.hintsStrict };
}

const str = (v, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");
const unit = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

/**
 * Walidacja już znormalizowanych podpowiedzi świateł (LightHint[]): zły kształt/zakres odpada, najwyżej MAX_HINTS.
 * Import z pliku nie może wsadzić do presetu wpisów, które wywaliłyby fazę rozbłysku u wszystkich.
 */
export function validHints(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const h of arr) {
    if (!h || typeof h !== "object" || !LIGHT_HINT_KINDS.includes(h.kind)) continue;
    if (!unit(h.x) || !unit(h.y) || typeof h.r !== "number" || !(h.r >= 0.003 && h.r <= 0.5)) continue;
    if (!Array.isArray(h.color) || h.color.length !== 3 || !h.color.every(unit) || !unit(h.intensity) || !unit(h.confidence)) continue;
    const e = { kind: h.kind, x: h.x, y: h.y, r: h.r, color: [...h.color], intensity: h.intensity, confidence: h.confidence };
    if (unit(h.flicker)) e.flicker = h.flicker;
    if (typeof h.label === "string") e.label = h.label.slice(0, 60);
    out.push(e);
    if (out.length >= 48) break;
  }
  return out;
}

/** Rekord presetu z surowych danych i ustalonego już id (deterministyczne: każda strona pisarza zbuduje to samo). */
function buildPresetRecord(p, id) {
  const kind = PRESET_KINDS.includes(p.kind) ? p.kind : "splash";
  const name = str(p.name, 120).trim() || (kind === "ticker" ? "News" : kind === "newspaper" ? "Newspaper" : "Reveal");
  // pasek wiadomości i gazeta nie mają obrazów ani efektu — tylko własną konfigurację
  return kind === "ticker"
    ? { id, name, kind, sketch: "", painted: "", ticker: sanitizeTicker(p.ticker) }
    : kind === "newspaper"
    ? { id, name, kind, sketch: "", painted: "", newspaper: sanitizeNewspaper(p.newspaper) }
    : { id, name, kind, sketch: str(p.sketch), painted: str(p.painted), config: sanitizeConfig(p.config),
      // podpowiedzi świateł z AI (wykrywa GM w edytorze, gracze tylko je czytają)
      hints: validHints(p.hints), hintsStrict: !!p.hintsStrict };
}

/*
 * Zapis presetów (SR-5, P2): ustawienie świata to jeden string JSON, każdy zapis zastępuje całość. Dawniej każdy GM
 * robił read-modify-write całego `presets` — dwa zapisy blisko siebie (2 GM-ów albo 2 karty) gubiły jeden preset.
 * Teraz operacja na JEDNYM kluczu idzie zapytaniem do aktywnego GM-a; tam kolejka, świeży odczyt tuż przed zapisem
 * i zmiana tylko tego klucza. Zapytanie trafia do każdej karty aktywnego GM-a, więc operacje są idempotentne
 * (id ustala wołający, rekord budowany deterministycznie): każda karta pisarza stosuje wszystkie operacje na świeżym
 * stanie, a ostatni zapis każdej z nich zawiera wszystkie zmiany.
 */
const PRESET_QUERY = `${MODULE_ID}.presetOp`;
const PRESET_QUERY_TIMEOUT = 15_000;
let presetQueue = Promise.resolve();

/** Czysta operacja na kopii mapy presetów: { op: "save", id, data } | { op: "delete", id }. */
export function applyPresetOp(all, msg) {
  const id = msg?.id;
  if (typeof id !== "string" || !id || id.startsWith("builtin-")) throw new Error("bad preset id");
  if (msg.op === "delete") { delete all[id]; return null; }
  if (msg.op !== "save") throw new Error("bad preset op");
  all[id] = buildPresetRecord(msg.data ?? {}, id);
  return all[id];
}

/** U pisarza: kolejka → świeży odczyt → zmiana jednego klucza → zapis (następna operacja czeka na wylądowanie). */
function runPresetOp(msg) {
  const run = presetQueue.then(async () => {
    const all = userPresets();
    const out = applyPresetOp(all, msg);
    await game.settings.set(MODULE_ID, "presets", all);
    return out;
  });
  presetQueue = run.catch(() => {});
  return run;
}

async function handlePresetQuery(msg, { user } = {}) {
  if (!user?.isGM || !game.user.isGM) throw new Error("GM only");
  return runPresetOp(msg);
}

async function sendPresetOp(msg) {
  if (!game.user.isGM) throw new Error("GM only");
  const writer = game.users.activeGM;
  if (!writer) throw new Error("no active GM");
  return writer.query(PRESET_QUERY, msg, { timeout: PRESET_QUERY_TIMEOUT });
}

export async function savePreset(p) {
  if (!game.user.isGM) throw new Error("GM only");
  const all = userPresets();
  // id ustala wołający (nie pisarz): każda karta pisarza musi zapisać ten sam klucz
  const id = typeof p.id === "string" && p.id && !p.id.startsWith("builtin-") && Object.hasOwn(all, p.id) ? p.id : foundry.utils.randomID();
  const data = foundry.utils.deepClone({ ...p, id });
  return sendPresetOp({ op: "save", id, data });
}

export async function deletePreset(id) {
  if (!game.user.isGM) return;
  if (typeof id !== "string" || !id || id.startsWith("builtin-")) return;
  await sendPresetOp({ op: "delete", id });
}

/* ---------------------------------------------------------------- scena */
export const sceneFlags = (scene) => scene?.flags?.[MODULE_ID] ?? {};

/** Obraz tła sceny (malowany) — v14: poziom początkowy (ten, który widzą gracze po aktywacji), potem pierwszy; stare dane: scene.background. */
export function sceneBackground(scene) {
  return scene?.initialLevel?.background?.src || scene?.firstLevel?.background?.src || scene?.background?.src || "";
}

/**
 * Rozstrzyga konfigurację sceny: preset + obrazy (flaga sceny nadpisuje preset; brak malunku → tło sceny)
 * + nadpisania konfiguracji. null = scena bez reveal.
 */
export function resolveScene(scene) {
  const f = sceneFlags(scene);
  if (!f.enabled) return null;
  return resolveSceneWith(scene, f);
}

/**
 * To samo co resolveScene, ale z podanych wartości flagi (bez warunku „włączone”): zakładka sceny rozstrzyga tak
 * swoje NIEZAPISANE pola do podglądu, miniatur i eksportu.
 */
export function resolveSceneWith(scene, f) {
  if (!f?.presetId) return null;
  const preset = getPreset(f.presetId);
  if (!preset || isTicker(preset) || isNewspaper(preset)) return null;
  const sketchUrl = f.sketch || preset.sketch;
  const paintedUrl = f.painted || preset.painted || sceneBackground(scene);
  if (!sketchUrl || !paintedUrl) return null;
  const config = sanitizeConfig(deepMerge(sanitizeConfig(preset.config), f.override ?? {}));
  // podpowiedzi AI wykryto na obrazie presetu — przy innym obrazie malowanym (scena / tło) byłyby w złych miejscach
  const hintsFit = paintedUrl === preset.painted && preset.hints?.length;
  return { preset, hints: hintsFit ? preset.hints : null, hintsStrict: hintsFit ? !!preset.hintsStrict : false, sketchUrl, paintedUrl, config, trigger: f.trigger === "view" ? "view" : "activate", name: preset.name };
}

/**
 * Scena z presetem „gazeta”: { preset, newspaper, trigger, name } albo null. Teksty strony z flag sceny
 * (`flags.sketch-reveal.newspaper` — winieta, nagłówki, podpis…) nadpisują preset; puste pole = tekst presetu.
 */
export function resolveNewspaper(scene) {
  const f = sceneFlags(scene);
  if (!f.enabled || !f.presetId) return null;
  const preset = getPreset(f.presetId);
  if (!isNewspaper(preset)) return null;
  return { preset, newspaper: applyNewspaperOverride(preset.newspaper, f.newspaper), trigger: f.trigger === "view" ? "view" : "activate", name: preset.name };
}

export { defaultConfig };

/* ---------------------------------------------------------------- wydajność (per klient) */
import { PREVIEW_RES, sanitizePerf } from "./fx/perf.mjs";

export function registerPerfSettings() {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, { scope: "client", config: true, ...data });
  const choices = (pairs) => Object.fromEntries(pairs.map(([v, l]) => [String(v), l]));
  reg("perfPreview", { name: "SKETCHREVEAL.Perf.Preview.Name", hint: "SKETCHREVEAL.Perf.Preview.Hint", type: String, default: "full",
    choices: Object.fromEntries(PREVIEW_RES.map(([v]) => [v, `SKETCHREVEAL.Perf.Preview.Choice.${{ full: "Full", "1.5": "Screen15", "1": "Screen1" }[v]}`])) });
  reg("perfFpsLimit", { name: "SKETCHREVEAL.Perf.FpsLimit.Name", hint: "SKETCHREVEAL.Perf.FpsLimit.Hint", type: String, default: "0",
    choices: choices([[0, "—"], [60, "60"], [30, "30"], [24, "24"]]) });
  reg("perfLiteTitle", { name: "SKETCHREVEAL.Perf.LiteTitle.Name", hint: "SKETCHREVEAL.Perf.LiteTitle.Hint", type: Boolean, default: false });
  reg("perfFpsMeter", { name: "SKETCHREVEAL.Perf.FpsMeter.Name", hint: "SKETCHREVEAL.Perf.FpsMeter.Hint", type: Boolean, default: false });
  reg("perfAutoQuality", { name: "SKETCHREVEAL.Perf.AutoQuality.Name", hint: "SKETCHREVEAL.Perf.AutoQuality.Hint", type: Boolean, default: false });
}

/** Ustawienia wydajności tego klienta (domyślnie: pełna jakość, bez limitu). */
export function clientPerf() {
  const g = (k) => game.settings.get(MODULE_ID, k);
  return sanitizePerf({ preview: g("perfPreview"), fpsLimit: Number(g("perfFpsLimit")), liteTitle: g("perfLiteTitle"), fpsMeter: g("perfFpsMeter"), autoQuality: g("perfAutoQuality") });
}
