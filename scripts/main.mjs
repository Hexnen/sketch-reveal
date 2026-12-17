import { T } from "./util.mjs";
import { MODULE_ID, sanitizeConfig } from "./config.mjs";
import { holdingDraw } from "./draw-hold.mjs";
import {
  armTransition, cancelTransition, noteLocalActivation, noteSceneActivation, preloadImages, takeLocalActivation, registerSocket, runTransition, playSplash, showSplashToAll, holdTransition, joinTransition, pendingSceneId, pendingElsewhere, whenNoTransition,
  runTransitionBarrier, sawSceneActivation, syncIdForScene, transitionReadyOnly, transitionSyncId,
} from "./play.mjs";
import { onAirPresetId, onPresetsChanged, onUserConnected, previewTicker, registerTickerState, restoreTicker, startTicker, stopTicker, tickerDebug, toggleTicker } from "./ticker-play.mjs";
import { attachNewspaper, cancelNewspaper, newspaperDebug, onTearDownNewspaper, previewNewspaper, resolveNewspaperFor, runNewspaper, warmNewspaperFont } from "./newspaper-play.mjs";
import { registerAiTypes } from "./ai-image.mjs";
import { registerPerfSettings } from "./store.mjs";
import { openKeys, registerKeysMenu } from "./keys-app.mjs";
import { getPreset, providedPayload, listPresets, migrateSamplePaths, registerStore, resolveNewspaper, resolveScene, SCENE_HOOK } from "./store.mjs";
import { warmShaders } from "./fx/shader-warm.mjs";
import { getSetting, life } from "./sync.mjs";

/* Okna GM-a (menedżer, edytor, eksport, formularze, zakładka sceny) ładowane dopiero, gdy są potrzebne — gracze ich nigdy
   nie otwierają, więc nie pobierają ich przy każdym wejściu do świata (dev/perf-audit.md F8). GM dostaje je w tle po `ready`. */
const apps = () => import("./apps.mjs");
let sceneTab = null, sceneTabMod = null;
const loadSceneTab = () => (sceneTab ??= import("./scene-tab.mjs").then((m) => (sceneTabMod = m)));

/**
 * Które sceny mają przejście i kiedy: tylko gdy rozstrzygnięcie sceny jest ważne (preset, obrazy). `fresh` = ten klient
 * widział aktywację albo to pierwsze rysowanie płótna po wejściu (spóźniony gracz) — wyzwalacz „przy aktywacji” nie gra
 * przy zwykłym powrocie do już aktywnej sceny.
 */
function resolveFor(scene, { fresh = true } = {}) {
  const r = resolveScene(scene);
  if (!r) return null;
  if (!getSetting("transitions")) return null;
  if (r.trigger === "activate" && (!scene.active || !fresh)) return null;
  return r;
}

let lastSceneId = null;
let firstDraw = true; // pierwsze canvasInit po wejściu do świata / przeładowaniu

life.once("init", () => {
  registerStore();
  game.settings.register(MODULE_ID, "transitions", {
    name: "SKETCHREVEAL.Settings.Transitions.Name", hint: "SKETCHREVEAL.Settings.Transitions.Hint",
    scope: "client", config: true, type: new foundry.data.fields.BooleanField({ initial: true }),
  });
  game.settings.register(MODULE_ID, "preload", {
    name: "SKETCHREVEAL.Settings.Preload.Name", hint: "SKETCHREVEAL.Settings.Preload.Hint",
    scope: "client", config: true, type: new foundry.data.fields.BooleanField({ initial: true }),
  });
  registerTickerState();
  registerPerfSettings();
  // config: false — v14 pokazuje graczom ustawienia KLIENTA w „Konfiguruj ustawienia” (`restricted` działa tylko dla świata),
  // więc klucz edytuje się w oknie tylko dla GM (keys-app.mjs: menu restricted, pole password). Klucz i zakres bez zmian.
  game.settings.register(MODULE_ID, "openrouterKey", {
    name: "SKETCHREVEAL.Settings.Key.Name", hint: "SKETCHREVEAL.Settings.Key.Hint",
    scope: "client", config: false, restricted: true, type: String, default: "",
  });
  registerKeysMenu();
  foundry.applications.handlebars.loadTemplates([`modules/${MODULE_ID}/templates/editor.hbs`, `modules/${MODULE_ID}/templates/manager.hbs`]);
  try { addSceneTab(); } catch (e) { console.warn(`${MODULE_ID} | zakładka sceny`, e); }
});

/* Zakładka „Reveal” jako prawdziwa zakładka v14: wpis w SceneConfig.TABS (zaraz po „Różne”) i część w SceneConfig.PARTS
   (pusty szablon przed stopką). Foundry sam ją przełącza, pamięta i rysuje; hook renderSceneConfig (scene-tab.mjs) ją
   wypełnia, gdy jest pusta — częściowy render, który jej nie dotyczy, zostawia ją z niezapisanymi wartościami. */
const SCENE_TAB = "sketchreveal";
function addSceneTab() {
  const SC = foundry.applications?.sheets?.SceneConfig;
  if (!SC?.TABS?.sheet?.tabs || !SC.PARTS) return;
  const tabs = SC.TABS.sheet.tabs;
  if (!tabs.some((t) => t.id === SCENE_TAB)) {
    const misc = tabs.findIndex((t) => t.id === "misc");
    tabs.splice(misc < 0 ? tabs.length : misc + 1, 0, { id: SCENE_TAB, icon: "fa-solid fa-paintbrush", label: "SKETCHREVEAL.Scene.Tab" });
  }
  if (!(SCENE_TAB in SC.PARTS)) {
    // kolejność części ma znaczenie: stopka zostaje ostatnia (usuń i dodaj ten sam obiekt za naszą częścią)
    const footer = SC.PARTS.footer;
    if (footer) delete SC.PARTS.footer;
    SC.PARTS[SCENE_TAB] = { template: `modules/${MODULE_ID}/templates/scene-tab.hbs`, scrollable: [""] };
    if (footer) SC.PARTS.footer = footer;
  }
}

life.once("ready", () => {
  registerSocket();
  const mod = game.modules.get(MODULE_ID);
  mod.api = {
    sceneHook: SCENE_HOOK, // inne moduły podają obrazy na wejście na scenę (store.mjs providedScene)
    openManager: () => apps().then((m) => m.RevealManager.open()),
    openKeys, // okno klucza OpenRouter (tylko GM)
    // edytor konfiguracji reveal dla innych modułów (tylko GM): { title, note, name, scene, config, sketch, painted, onSave(config) }
    editConfig: (custom) => (game.user.isGM ? apps().then((m) => new m.RevealEditor({ custom }).render({ force: true })) : Promise.resolve(null)),
    // obrazy innego modułu: próba u siebie ({ sketchUrl, paintedUrl, config, name, scene }) i start u wszystkich (odnośnik
    // rozwiązywany hookiem sketchReveal.resolveSplash, splash-sync.mjs)
    playSplash: (reveal) => { const p = providedPayload(reveal); return p && playSplash(p); },
    showRefToAll: (ref) => showSplashToAll(ref),
    // pasek wiadomości: „pokaż wszystkim” działa jak przełącznik (na antenie ↔ zdjęty)
    showToAll: (presetId) => (getPreset(presetId)?.kind === "ticker" ? toggleTicker(presetId) : apps().then((m) => m.showPresetToAll(presetId))),
    ticker: { start: startTicker, stop: stopTicker, toggle: toggleTicker, onAir: onAirPresetId, preview: previewTicker },
    // gazeta: podgląd na bieżącym widoku (preset id albo obiekt konfiguracji; bez argumentu — domyślna), diagnostyka
    newspaper: { preview: previewNewspaper },
    // diagnostyka z konsoli: stan paska wiadomości i ostatniej gazety
    dev: { ticker: tickerDebug, newspaper: newspaperDebug },
  };
  // rozgrzewka gazety (fonty + pierwsze malowanie strony) tylko tam, gdzie gazeta może zagrać: GM (podgląd, edytor) albo
  // świat ma scenę z gazetą; scena, która dostanie gazetę później, rozgrzewa ją w updateScene
  if (game.user.isGM || game.scenes.some((s) => resolveNewspaper(s))) whenNoTransition().then(warmNewspaperFont);
  if (game.user.isGM) migrateSamplePaths().catch((e) => console.warn(`${MODULE_ID} | migracja ścieżek przykładów`, e)); // SR-13, raz na świat
  if (game.user.isGM) {
    const later = () => { apps().catch(() => {}); loadSceneTab().catch(() => {}); };
    if (globalThis.requestIdleCallback) requestIdleCallback(later, { timeout: 5000 }); else setTimeout(later, 1000);
  }
  life.on("sketchReveal.presets", onPresetsChanged);
  life.on("userConnected", onUserConnected); // dyżurny GM wyszedł → następny GM przejmuje limity paska
  restoreTicker(); // pasek, który leci, widzą też klienci, którzy weszli później / przeładowali stronę
  // AI Image Gen (opcjonalnie): nasze typy obrazów trafiają do jego okna konfiguracji; kolejność startu modułów jest dowolna
  registerAiTypes();
  life.on("aiImageGen.ready", (api) => { if (game.user.isGM) registerAiTypes(api); });
  if (getSetting("preload")) preloadScenes();
  // F4: programy WebGL efektów używanych w presetach/scenach kompilowane w tle (pierwszy reveal bez ~1 s zamrożenia)
  whenNoTransition().then(() => sleep(3000)).then(() => {
    try {
      const cfgs = listPresets().filter((p) => p.config && p.kind !== "ticker" && p.kind !== "newspaper").map((p) => sanitizeConfig(p.config));
      for (const scene of game.scenes) { const r = resolveScene(scene); if (r) cfgs.push(r.config); }
      warmShaders(cfgs.map((c) => c.effectId), { glow: cfgs.some((c) => c.glow?.enabled), intro: cfgs.some((c) => c.intro?.enabled) }).catch(() => {});
    } catch (e) { console.warn(`${MODULE_ID} | rozgrzewka shaderów`, e); }
  });
});

/** Rozgrzej cache obrazami scen z włączonym reveal (aktywna + przeglądana), żeby start był natychmiastowy. */
function preloadScenes() {
  const urls = [];
  for (const scene of game.scenes) {
    if (!scene.active && !scene.isView) continue;
    const r = resolveScene(scene);
    if (r) urls.push(r.sketchUrl, r.paintedUrl);
  }
  if (urls.length) preloadImages(urls);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- przejścia sceny: przygotowanie przed rysowaniem nowej sceny (Canvas#draw), odtwarzanie w canvasReady */
function wrapDraw() {
  const proto = foundry.canvas.Canvas.prototype;
  const draw = proto.draw = holdingDraw(proto.draw, {
    current: () => canvas?.scene,
    abandoned: cancelTransition,
    prepare: async (scene) => {
      const fresh = scene.id !== lastSceneId && !resolveNewspaperFor(scene);
      const r = fresh && resolveFor(scene, { fresh: firstDraw || sawSceneActivation(scene.id) });
      if (r) await holdTransition(scene, r);
    },
  });
  // view() oglądanej sceny nie woła draw(), gdy płótno na niej stoi: powrót w czasie wstrzymania porzuca przełączenie
  const sceneProto = CONFIG.Scene.documentClass.prototype, view = sceneProto.view;
  sceneProto.view = function (...args) { draw.abandon(this.id); return view.apply(this, args); };
}
life.once("setup", wrapDraw);
life.on("canvasInit", () => {
  const scene = canvas.scene;
  const sameScene = scene?.id === lastSceneId;
  lastSceneId = scene?.id ?? null;
  const first = firstDraw;
  firstDraw = false;
  // przejście przygotowane przed rysowaniem tej sceny (holdTransition) zostaje; każde inne znika
  const prepared = !!scene && !sameScene && pendingSceneId() === scene.id;
  if (prepared) { cancelNewspaper(); joinTransition(syncIdForScene(scene.id)); return; }
  // przerysowanie oglądanej sceny nie anuluje przejścia, które czeka na inną (holdTransition)
  if (!(sameScene && pendingElsewhere(scene.id))) cancelTransition();
  if (!scene || sameScene) { // przeładowanie tej samej sceny (np. zmiana ustawień) nie odpala przejścia
    cancelNewspaper();
    // ...ale aktywacja tej sceny i tak zgłasza gotowość, żeby bariera GM-a nie czekała na ten klient 60 s
    const syncId = scene ? syncIdForScene(scene.id) : null;
    if (syncId) transitionReadyOnly(syncId);
    return;
  }
  // gazeta: zasłona i zrzut już leżą od canvasTearDown — tu tylko id wspólnego startu
  if (resolveNewspaperFor(scene)) { attachNewspaper(scene, syncIdForScene(scene.id)); return; }
  cancelNewspaper();
  const r = resolveFor(scene, { fresh: first || sawSceneActivation(scene.id) });
  const syncId = syncIdForScene(scene.id);
  // aktywacja sceny widziana przez ten klient → przejście startuje wspólnie z innymi (syncId), inaczej od razu po przygotowaniu
  if (r) armTransition(r, syncId);
  // ten klient nie gra przejścia (np. wyłączył je w ustawieniach) — zgłoś gotowość, żeby bariera GM-a nie czekała na niego 60 s
  else if (syncId) transitionReadyOnly(syncId);
});
life.on("canvasReady", () => { runTransition(); runNewspaper(); });
// v14: canvasTearDown leci, zanim warstwy starej sceny zostaną zburzone, i zna następną scenę — moment na zrzut „gazety”
life.on("canvasTearDown", (cv, options) => {
  // puste płótno (scena zdjęta, brak poziomu): v14 pomija wtedy canvasInit — powrót do tej samej sceny to nowe wejście
  if (!options?.nextScene || !options?.nextLevel) lastSceneId = null;
  const redraw = !!options?.nextScene && options.nextScene.id === cv.scene?.id && pendingElsewhere(cv.scene.id);
  if (!redraw && (pendingSceneId() !== (options?.nextScene?.id ?? null) || !pendingSceneId())) cancelTransition();
  onTearDownNewspaper(options);
});

/* ---- zmiana flag sceny / aktywacja: rozgrzej nowe obrazy */
// tylko strona, która wysyła aktywację (preUpdate* leci wyłącznie u wołającego) — inicjator bariery to strona, nie użytkownik
life.on("preUpdateScene", (scene, changes) => { if (changes?.active === true) noteLocalActivation(scene.id); });
life.on("updateScene", (scene, changes, options, userId) => {
  if (changes.active === true) {
    noteSceneActivation(scene.id); // każdy klient: ta scena właśnie została aktywowana
    // aktywujący GM jest inicjatorem wspólnego startu przejścia (czeka na gotowość klientów i wysyła czas startu).
    // Niezależnie od JEGO ustawienia „transitions” (ustawienie klienta): gracze z włączonymi przejściami czekają na „tgo”,
    // więc bez bariery siedzieliby za zasłoną do limitu 60 s; sam GM bez przejścia zgłasza gotowość w canvasInit.
    // Druga karta tego samego GM-a (ten sam userId) jest zwykłym klientem (BH6-SR2).
    const sentHere = takeLocalActivation(scene.id);
    if (sentHere && userId === game.user.id && game.user.isGM && (resolveScene(scene) || resolveNewspaper(scene))) {
      runTransitionBarrier(scene.id, transitionSyncId(scene.id)).catch((e) => console.error(`${MODULE_ID} | wspólny start przejścia`, e));
    }
    // v14: hook leci przed Scene._onUpdateOperation → view(); klient, który już ogląda tę scenę (albo nie ma płótna), nie
    // dostanie canvasInit — zgłoś gotowość od razu, żeby bariera GM-a nie czekała na niego do limitu
    if (!canvas?.initialized || canvas.scene?.id === scene.id) {
      const syncId = syncIdForScene(scene.id);
      if (syncId) transitionReadyOnly(syncId);
    }
  }
  if ((MODULE_ID in (changes.flags ?? {}) || changes.active === true) && resolveNewspaper(scene)) warmNewspaperFont(); // jednorazowe
  if (!getSetting("preload")) return;
  if (!(MODULE_ID in (changes.flags ?? {})) && changes.active !== true) return;
  const r = resolveScene(scene);
  if (r && (scene.active || scene.isView)) preloadImages([r.sketchUrl, r.paintedUrl]);
});

/* ---- UI */
// Przycisk menedżera w lewym pasku narzędzi sceny, tuż pod „Journal Notes” (order notes = 8, nasz 8,5). Klik otwiera menedżer
// i wraca do poprzedniej warstwy (przycisk działa jak „akcja”, nie jak nowa warstwa).
let prevControl = null;
// v14 nie ma hooka „activateSceneControls” — każda aktywacja kończy się renderem, a hook renderu leci po onChange kontrolki
life.on("renderSceneControls", (app) => { if (app.control?.name && app.control.name !== MODULE_ID) prevControl = app.control.name; });
life.on("getSceneControlButtons", (controls) => {
  if (!game.user.isGM) return;
  controls[MODULE_ID] = {
    name: MODULE_ID, order: 8.5, title: "SKETCHREVEAL.Manager.Button", icon: "fa-solid fa-paintbrush", visible: true, activeTool: "manager",
    onChange: (event, active) => {
      if (!active) return;
      apps().then((m) => m.RevealManager.open());
      // wróć do poprzedniej warstwy (zapamiętanej, a gdy brak — pierwszej innej); odroczone, by nie wchodzić w trwającą aktywację
      const back = prevControl && ui.controls.controls[prevControl] ? prevControl : Object.keys(ui.controls.controls).find((k) => k !== MODULE_ID);
      if (back) setTimeout(() => ui.controls.activate({ control: back }), 0);
    },
    tools: { manager: { name: "manager", order: 1, title: "SKETCHREVEAL.Manager.Title", icon: "fa-solid fa-paintbrush", button: true, onChange: () => apps().then((m) => m.RevealManager.open()) } },
  };
});
// zakładka sceny: moduł zwykle już załadowany w tle po `ready` (GM) — wtedy wstawienie jest synchroniczne jak dotąd
life.on("renderSceneConfig", (...args) => {
  const [, html] = args;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!game.user.isGM) {
    // gracz-właściciel sceny nie widzi pustej zakładki (i nie pobiera modułu zakładki)
    root?.querySelectorAll(`nav [data-tab="${SCENE_TAB}"], .tab[data-tab="${SCENE_TAB}"]`).forEach((el) => el.remove());
    return;
  }
  if (sceneTabMod) return sceneTabMod.onRenderSceneConfig(...args);
  loadSceneTab().then((m) => m.onRenderSceneConfig(...args)).catch((e) => console.error(`${MODULE_ID} | zakładka sceny`, e));
});


/* ---- przeciągnięcie obrazka presetu z menedżera na pasek makr → makro „pokaż wszystkim” */
// hook-veto: our preset drop type is handled here, core must not touch it
life.on("hotbarDrop", (bar, data, slot) => {
  if (data?.type !== "SketchRevealPreset") return;
  if (!game.user.isGM) return false; // gracze nie dostają powiadomień modułu
  // zablokowany pasek nie przyjmie przypisania — makro i tak powstaje (katalog makr), a GM dostaje jasny komunikat
  const locked = bar.locked;
  apps().then((m) => m.createPresetMacro(data.presetId, locked ? null : slot))
    .then((macro) => { if (macro && locked) ui.notifications.warn(T("Macro.BarLocked", { name: foundry.utils.escapeHTML(macro.name) })); })
    .catch((e) => { console.error(`${MODULE_ID} | makro z presetu`, e); ui.notifications.error(T("Macro.Failed", { error: foundry.utils.escapeHTML(String(e?.message ?? e)) })); });
  return false; // własny typ — resztą (dokument) nie ma się zajmować pasek
});
