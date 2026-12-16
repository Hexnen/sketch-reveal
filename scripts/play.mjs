/* Nakładki: splash (pełny ekran, modalny) i przejście sceny (nakładka nad płótnem, rozpływa się w żywą scenę).
   Splash dla wszystkich: fazy GM-a idą wiadomością `splash` na gnieździe (przyjmowane tylko od GM-a, nadawca od serwera; SR-4),
   odpowiedzi klientów (ready/phase) i diagnostyka (ping/pong) przez gniazdo `module.sketch-reveal`.
   Dwa kroki: "prepare" (każdy klient ładuje obrazy i buduje efekt za zasłoną) → "ready" → GM czeka na wszystkich
   aktywnych (albo na limit czasu) → "go" (wszyscy startują razem). */
import { MODULE_ID, sanitizeConfig } from "./config.mjs";
import { isPlain } from "./fx/plain.mjs";
import { RevealPlayer, fetchImageBlob } from "./player.mjs";
import { PanoramaPlayer } from "./panorama-play.mjs";
import { sanitizePanorama } from "./fx/panorama-config.mjs";
import { clientPerf } from "./store.mjs";
import { canSkipOverlay } from "./sync.mjs";
import { sleep, READY_TIMEOUT_MS, syncClock, reportTransitionReady, transitionStart } from "./splash-sync.mjs";
export { createSyncHud } from "./sync-hud.mjs";
export { showSplashToAll, preloadForAll, broadcastClose, registerSocket, transitionSyncId, noteSceneActivation, noteLocalActivation, takeLocalActivation, sawSceneActivation, syncIdForScene, prepareTransitionSync, awaitTransitionGo, transitionReadyOnly, runTransitionBarrier } from "./splash-sync.mjs";

let currentSplash = null;     // { overlay, player, close() }
let currentTransition = null; // { overlay, player, close() }

function makeOverlay(cls) {
  const o = document.createElement("div");
  o.className = `sketch-reveal-overlay ${cls}`;
  document.body.append(o);
  return o;
}

/** Zamyka bieżący splash (przejście sceny zostaje). */
function closeSplash() { currentSplash?.close(); }
/** Zamyka wszystko, co moduł pokazuje (splash i przejście) — „Zamknij u wszystkich”. */
export function closeCurrent() { currentSplash?.close(); currentTransition?.close(); cancelTransition(); Hooks.callAll("sketchReveal.closeAll"); }

/* ---------------------------------------------------------------- preload */
const sameOrigin = (u) => { try { return typeof u === "string" && new URL(u, location.href).origin === location.origin; } catch { return false; } };
/**
 * Rozgrzej obrazy — ciche, bez nakładki. Pobiera plik do pamięci odtwarzacza (fetchImageBlob, ten sam tryb CORS co
 * przygotowanie), więc start nie pobiera go drugi raz (Foundry: `no-store`); dekodowanie robi przygotowanie poza wątkiem
 * głównym (dev/perf-audit.md F6). Pamięć wygasa sama (10 min / limit rozmiaru) — ponowna rozgrzewka pobiera świeży plik.
 */
export async function preloadImages(urls) {
  // wiadomość z gniazda nie jest uwierzytelniona: tylko tablica stringów, adresy z tego samego źródła, najwyżej 8
  if (!Array.isArray(urls)) return;
  await Promise.all(urls.slice(0, 8).filter((u) => u && sameOrigin(u)).map(async (u) => {
    try { await fetchImageBlob(u); } catch (e) { console.warn(`${MODULE_ID} | preload nieudany`, u, e); }
  }));
}

/* ---------------------------------------------------------------- splash */
/**
 * Przygotuj splash za zasłoną (czarna nakładka ze wskaźnikiem ładowania). `start()` rusza odtwarzanie, gdy
 * przygotowanie skończone; `ready` → true/false (false = błąd, nakładka sama się zamyka).
 */
export function stageSplash({ sketchUrl, paintedUrl, config, hints = null, hintsStrict = false, panorama = null }, onPhase = null) {
  closeSplash();
  // panorama: własna oś (wejście, napis, wyjście) — po końcu nakładka zamyka się sama; reszta splasha (bariera, pominięcie) ta sama
  const pano = panorama ? sanitizePanorama(panorama) : null;
  const cfg = pano ? { holdSec: 0, playerSkip: pano.playerSkip } : sanitizeConfig(config);
  const overlay = makeOverlay(`sr-splash sr-loading${pano ? " sr-panorama" : ""}`);
  const stage = document.createElement("div");
  stage.className = "sr-stage";
  const hint = document.createElement("span");
  hint.className = "sr-hint";
  // gracze mogą pominąć/zamknąć splash tylko gdy preset na to pozwala (GM zawsze); gdy nie ma aktywnego GM-a
  // (zniknął w trakcie), nikt nie zamknie splasha za nich — wtedy mogą go zamknąć sami
  const canSkip = () => canSkipOverlay(cfg);
  hint.textContent = game.i18n.localize("SKETCHREVEAL.Overlay.Hint");
  const syncSkip = () => { const ok = canSkip(); hint.hidden = !ok; overlay.style.cursor = ok ? "pointer" : "default"; };
  syncSkip();
  const skipTimer = setInterval(syncSkip, 1000);
  const spin = document.createElement("span");
  spin.className = "sr-spinner";
  spin.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${game.i18n.localize("SKETCHREVEAL.Overlay.Loading")}`;
  overlay.append(stage, hint);
  if (game.user.isGM) overlay.append(spin); // znaczek „Przygotowywanie…” tylko dla GM (gracze bez żadnych wskaźników)
  const player = pano ? new PanoramaPlayer({ container: stage, data: pano, perf: clientPerf(), onPhase })
    : new RevealPlayer({ container: stage, sketchUrl, paintedUrl, config: cfg, fit: "contain", perf: clientPerf(), hints, hintsStrict, onPhase });
  let closed = false, started = false;
  const s = { overlay, player, close: null, start: null, ready: null, isStarted: () => started };
  const close = async () => {
    if (closed) return; closed = true;
    document.removeEventListener("keydown", onKey, true);
    clearInterval(skipTimer);
    overlay.classList.add("sr-leaving");
    await sleep(350);
    player.dispose(); overlay.remove();
    if (currentSplash === s) currentSplash = null;
  };
  const onKey = (e) => { if (e.key !== "Escape" || closed || overlay.classList.contains("sr-loading") || !canSkip()) return; e.preventDefault(); e.stopPropagation(); close(); };
  document.addEventListener("keydown", onKey, true);
  overlay.addEventListener("click", () => { if (!canSkip()) return; if (started && player.playing) player.skip(); else if (started) close(); });
  s.close = close;
  s.ready = player.prepare().then(() => !closed, (e) => {
    // zamknięcie w trakcie przygotowania (Esc/„Zamknij u wszystkich”) powoduje odrzucenie — to nie błąd
    if (!closed) {
      console.error(`${MODULE_ID} | przygotowanie splasha`, e);
      // gracze nie widzą żadnych powiadomień modułu — błąd tylko w konsoli (GM dostaje też powiadomienie)
      if (game.user.isGM) ui.notifications.error(game.i18n.format("SKETCHREVEAL.Error.Play", { error: foundry.utils.escapeHTML(String(e?.message ?? e)) }));
    }
    close();
    return false;
  });
  s.start = async () => {
    if (started) return; started = true;
    if (!(await s.ready) || closed) return;
    overlay.classList.remove("sr-loading");
    overlay.classList.add("sr-ready");
    await player.play();
    if (closed) return;
    if (pano) { await close(); return; }
    if (cfg.holdSec > 0) { await sleep(cfg.holdSec * 1000); if (!closed) await close(); }
  };
  currentSplash = s;
  return s;
}

/** Lokalnie, od razu (podgląd w edytorze, „Odtwórz u mnie”). */
export function playSplash(payload) { return stageSplash(payload).start(); }

/* ---------------------------------------------------------------- przejście sceny */
// Przejście gra się u każdego klienta osobno (scena ładuje się u każdego we własnym tempie) — ale nakładka startuje
// dopiero po pełnym przygotowaniu, a zasłona wisi od canvasInit, więc nikt nie zobaczy "gołej" sceny ani nie dostanie
// efektu w połowie. Obrazy są rozgrzewane z góry (preloadImages przy ready i przy zmianie flag sceny).
let pending = null; // { overlay, player, ready, cfg, cancel() }

/** canvasInit: natychmiast zasłoń scenę (kolor papieru) i zacznij ładować — bez mignięcia żywej sceny. */
export function armTransition(resolved, syncId = null) {
  cancelTransition();
  if (syncId) syncClock(syncId); // różnica zegara względem aktywującego GM-a (wspólny start przejścia)
  const cfg = resolved.config;
  const overlay = makeOverlay("sr-transition");
  overlay.style.setProperty("--sr-cover", isPlain(cfg.effectId) ? "#000000" : cfg.paper.paper ? cfg.paper.paperColor : "#ffffff");
  const stage = document.createElement("div");
  stage.className = "sr-stage sr-wait"; // płótno przed pierwszą klatką jest czarne: widać samą zasłonę aż do startu
  overlay.append(stage);
  const player = new RevealPlayer({ container: stage, sketchUrl: resolved.sketchUrl, paintedUrl: resolved.paintedUrl, config: cfg, fit: "cover", perf: clientPerf(), hints: resolved.hints, hintsStrict: resolved.hintsStrict });
  let cancelled = false;
  const ready = player.prepare().then(() => !cancelled, (e) => { if (!cancelled) console.error(`${MODULE_ID} | przygotowanie przejścia`, e); return false; });
  const t = { overlay, player, ready, cfg, syncId, cancel() { cancelled = true; clearTimeout(t.guard); player.dispose(); overlay.remove(); if (pending === t) pending = null; } };
  pending = t;
  // zabezpieczenie: nie zostawiaj zasłony na zawsze (np. scena nie dojechała do canvasReady)
  t.guard = setTimeout(() => { if (pending === t) t.cancel(); }, 45000);
}

export function cancelTransition() { pending?.cancel(); }

/** canvasReady: odtwórz przygotowane przejście i rozpłyń nakładkę w żywą scenę. */
export async function runTransition() {
  const t = pending;
  if (!t) return;
  clearTimeout(t.guard);
  const { overlay, player, cfg } = t;
  let closed = false;
  const close = async () => {
    if (closed) return; closed = true;
    document.removeEventListener("keydown", onKey, true);
    overlay.classList.add("sr-fading");
    overlay.style.setProperty("--sr-fade", `${Math.max(0.05, cfg.fadeSec)}s`);
    player.setTitleExit(0);
    await sleep(Math.max(60, cfg.fadeSec * 1000));
    player.dispose(); overlay.remove();
    if (currentTransition?.overlay === overlay) currentTransition = null;
    if (pending === t) pending = null;
  };
  const canSkip = () => canSkipOverlay(cfg);
  // !isConnected: przejście anulowane zmianą sceny (cancel() zdjął nakładkę, ale ten przebieg jeszcze czeka na „tgo”) —
  // niewidoczne przejście nie może połykać Escape rdzenia
  const onKey = (e) => { if (e.key !== "Escape" || closed || !overlay.isConnected || !canSkip()) return; const t = e.target; if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return; e.preventDefault(); e.stopPropagation(); close(); };
  document.addEventListener("keydown", onKey, true);
  overlay.addEventListener("click", () => { if (!canSkip()) return; if (player.playing) player.skip(); else close(); });
  currentTransition = { overlay, player, close };
  try {
    // po canvasReady straż 45 s już nie działa — własny limit, żeby zawieszone przygotowanie nie zostawiło zasłony na zawsze
    // błąd/limit/pominięcie przed wspólnym startem: zgłoś gotowość, żeby bariera GM-a nie czekała na ten klient do limitu
    const bail = () => { if (t.syncId) reportTransitionReady(t.syncId); };
    if (!(await Promise.race([t.ready, sleep(READY_TIMEOUT_MS).then(() => false)]))) { bail(); await close(); return; } // błąd/limit → bez efektu, scena żywa
    if (closed) { bail(); return; }
    if (t.syncId) await transitionStart(t.syncId, () => closed); // wspólny start (albo samodzielny, gdy brak sygnału)
    if (closed) return;
    overlay.classList.add("sr-ready");
    await player.play();
    if (!closed) { if (cfg.holdSec > 0) await sleep(Math.min(cfg.holdSec, 1.5) * 1000); await close(); }
  } catch (e) {
    console.error(`${MODULE_ID} | transition`, e);
    close();
  }
}

