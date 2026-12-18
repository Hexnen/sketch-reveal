/* Synchronizacja nakładek między klientami: splash dla wszystkich (fazy GM-a, bariera gotowości, zegar)
   i wspólny start przejść scen. Wydzielone z play.mjs (C7); nakładki (splash, przejście) zostają w play.mjs.
   SR-4 (2026-12-02): fazy prepare/go/tgo/close nie idą już przez ustawienie świata `splashState` (zapis do bazy przy każdej
   fazie, dokument Setting na zawsze, `settings.set` bez odpowiedzi nigdy się nie kończył — F18 — i wieszał barierę), tylko
   wiadomością `splash` na gnieździe modułu (S4: efekt chwilowy, nie stan). Uwierzytelnienie jak dotąd: przyjmowane tylko od
   GM-a, nadawcę podaje serwer (F3). Nadawca stosuje fazę u siebie sam (serwer nie odsyła rozgłoszenia nadawcy), karty-siostry
   GM-a dostają ją jak dotąd. Spóźniony klient nadal nie dostaje trwającego splasha (jak przy onChange). Wszyscy klienci muszą
   mieć tę samą wersję modułu (stary klient słucha ustawienia). */
import { MODULE_ID } from "./config.mjs";
import { getPreset, presetPayload, providedPayload } from "./store.mjs";
import { busEmit, busListen, busOn, fromGM, scope } from "./sync.mjs";
import { createSyncHud } from "./sync-hud.mjs";
import { closeCurrent, preloadImages, stageSplash } from "./play.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// moinens-obs-director: the recording "Kamera" client is a spectator, not a seat at the table. The barriers do not wait for it (it still plays
// the reveal from the shared state when it is ready, like a late client). With that module off nothing changes.
const isRecordingCamera = (u) => { const m = game.modules.get("moinens-obs-director"); try { return !!(m?.active && m.api?.isCamera?.(u, "barrier")); } catch { return false; } };
const READY_TIMEOUT_MS = 90000; // zimna wektoryzacja szkicu (faza rysowania) potrafi trwać dziesiątki sekund; potem cache w IndexedDB
const CLIENT_WAIT_MS = READY_TIMEOUT_MS + 20000; // klient czekający na „go” dłużej niż to zamyka splash sam (GM zniknął)
// F10: klient, który od wysłania „prepare” nie odezwał się WCALE (ani fazą, ani gotowością), nie blokuje startu dłużej
// niż SILENT_DROP_MS (brak modułu, martwe gniazdo, sesja-widmo: żywy klient wysyła fazę „start” w milisekundach).
// Klient, którego ostatni raport mówi „karta ukryta”, przestaje być oczekiwany HIDDEN_GRACE_MS po tym, jak wszyscy
// pozostali są gotowi (ukryta karta może nie dokończyć przygotowania, dopóki ktoś do niej nie wróci). Obaj dostają „go”
// i startują sami, gdy skończą (późny start jak dotąd). Klient powolny, ale raportujący i widoczny — czekamy do limitu.
const SILENT_DROP_MS = 8000;
const HIDDEN_GRACE_MS = 3000;
const START_LEAD_MS = 500; // „go” niesie czas startu = teraz + 500 ms (zegar GM-a) — tyle ma dojść do wszystkich klientów
/** Czas epokowy w ms z wysoką rozdzielczością (monotoniczny; różnice między klientami wyznacza syncClock). */
const epoch = () => performance.timeOrigin + performance.now();
/** Id TEJ strony (karty). Odpowiedź tsync adresowana po użytkowniku trafia do każdej jego karty — gracz z PC i telefonem
 *  liczyłby różnicę zegara z cudzego c0 (inny komputer, inny zegar) i startował przesunięty (BH6-SR1). */
const PAGE = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
/* ---------------------------------------------------------------- splash dla wszystkich (z barierą gotowości) */
// Klienci rozwiązują preset lokalnie po `presetId` (stan świata), więc gracz nie wymusi splasha z własnym obrazem ani nie
// zamknie cudzego. Podrobione „ready” z gniazda skraca najwyżej barierę GM-a (kosmetyka).
const staged = new Map(); // id sesji → s (po stronie klienta)
const runs = new Map();   // id sesji → { ready, failed, expected, wake() } (po stronie GM-inicjatora)

/** GM: faza splasha / przejścia do wszystkich klientów: u siebie od razu, innym (także swoim kartom-siostrom) gniazdem. */
function sendPhase(v) {
  if (!game.user.isGM) return;
  const msg = { ...v, at: Date.now() };
  try { onSplashState(msg); } finally { busEmit({ ...msg, action: "splash" }); }
}

function onSplashState(v) {
  if (!v || typeof v.id !== "string" || typeof v.phase !== "string") return;
  if (v.phase === "prepare") {
    const payload = sourcePayload(v.ref ?? v.presetId);
    if (payload) clientPrepare(v.id, payload);
  } else if (v.phase === "go") clientGo(v.id, v.startAt);
  else if (v.phase === "tgo") { transitionGoSeen.set(v.id, v.startAt); transitionGoWaiters.get(v.id)?.(v.startAt); } // wspólny start przejścia sceny
  else if (v.phase === "close") closeCurrent();
}

/**
 * Co gra „dla wszystkich”: id presetu albo odnośnik innego modułu (zwykły obiekt), który KAŻDY klient rozwiązuje sam ze
 * stanu świata: `Hooks.on("sketchReveal.resolveSplash", (ref, out) => { out.reveal ??= { sketchUrl, paintedUrl, config, name, scene } })`.
 */
function sourcePayload(source) {
  if (typeof source === "string") { const preset = getPreset(source); return preset ? presetPayload(preset) : null; }
  if (!source || typeof source !== "object") return null;
  const out = { reveal: null };
  Hooks.callAll("sketchReveal.resolveSplash", source, out);
  return providedPayload(out.reveal);
}

const clockOffset = new Map(); // id sesji → { offset: zegar GM minus mój [ms], rtt }
const tsyncPending = new Map(); // id sesji → próbki
const tsyncSession = new Map(); // id sesji → numer pomiaru (id przejścia jest stały per scena: każda aktywacja mierzy od nowa)

/**
 * Różnica zegara względem inicjatora (GM): kilka rund ping–pong przez gniazdo, wybieramy próbkę o najmniejszym RTT
 * (offset = g + rtt/2 − c1). Inicjator ma offset 0. Bez odpowiedzi klient startuje od razu po „go” (bez wspólnego czasu).
 */
function syncClock(id) {
  tsyncSession.set(id, (tsyncSession.get(id) ?? 0) + 1);
  if (runs.has(id)) { clockOffset.set(id, { offset: 0, rtt: 0 }); return; }
  tsyncPending.set(id, []);
  let n = 0;
  const send = () => {
    if (n++ >= 6 || !tsyncPending.has(id)) return;
    busEmit({ action: "tsync", id, userId: game.user.id, page: PAGE, c0: epoch() });
    setTimeout(send, 70);
  };
  send();
  setTimeout(() => tsyncPending.delete(id), CLIENT_WAIT_MS);
}
function onTsyncReply(msg) {
  const samples = tsyncPending.get(msg.id);
  if (!samples || msg.to !== game.user.id || msg.page !== PAGE || typeof msg.c0 !== "number" || typeof msg.g !== "number") return;
  const c1 = epoch(), rtt = c1 - msg.c0;
  if (!(rtt >= 0 && rtt < 5000)) return;
  samples.push({ rtt, offset: msg.g + rtt / 2 - c1 });
  const best = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
  clockOffset.set(msg.id, best);
}

function clientPrepare(id, payload) {
  syncClock(id);
  // fazy przygotowania lecą do GM (diagnostyka: na którym kroku klient stoi)
  const s = stageSplash(payload, (phase, ms) => {
    const msg = { action: "phase", id, userId: game.user.id, phase, ms, visible: document.visibilityState };
    if (runs.has(id)) Hooks.callAll("sketchReveal.phase", msg); else busEmit(msg); // inicjator = ten, kto ma `run`
  });
  staged.set(id, s);
  // watchdog: GM zniknął w trakcie bariery → „go” nie przyjdzie; nie trzymaj gracza za zasłoną w nieskończoność
  setTimeout(() => { if (staged.get(id) === s) { staged.delete(id); if (!s.isStarted()) s.close(); } }, CLIENT_WAIT_MS);
  s.ready.then((ok) => {
    const msg = { action: "ready", id, userId: game.user.id, ok };
    // inicjator (ma `run`) liczy siebie lokalnie; KAŻDY inny klient — także drugi GM — odpowiada przez gniazdo
    if (runs.has(id)) onReady(msg); else busEmit(msg);
  });
}
function clientGo(id, startAt) {
  const s = staged.get(id);
  staged.delete(id);
  if (!s) return;
  // wspólny start: czas GM-a przeliczony na mój zegar; bez wiarygodnej synchronizacji (brak odpowiedzi / duży RTT) — od razu
  const info = clockOffset.get(id);
  let delay = 0;
  if (typeof startAt === "number" && info && info.rtt < 1000) delay = Math.max(0, Math.min(5000, startAt - info.offset - epoch()));
  clockOffset.delete(id); tsyncPending.delete(id);
  const begin = () => {
    s.start();
    // diagnostyka: kiedy faktycznie wystartowałem, w zegarze GM-a (różnice między klientami = rozbieżność startu)
    const msg = { action: "phase", id, userId: game.user.id, phase: "started", gmAt: epoch() + (info?.offset ?? 0), delay: Math.round(delay), rtt: Math.round(info?.rtt ?? -1) };
    if (runs.has(id)) Hooks.callAll("sketchReveal.phase", msg); else busEmit(msg);
  };
  if (delay > 0) setTimeout(begin, delay); else begin();
}
function onReady({ id, userId, ok }) {
  const r = runs.get(id);
  if (!r || typeof userId !== "string" || !r.expected.has(userId)) return;
  (ok ? r.ready : r.failed).add(userId);
  if (r.heard && !r.heard.has(userId)) r.heard.set(userId, { at: performance.now(), visible: undefined });
  r.wake();
}

/**
 * GM: pokaż preset wszystkim aktywnym użytkownikom. Najpierw wszyscy przygotowują się za zasłoną; start dopiero,
 * gdy każdy aktywny klient zgłosi gotowość (klienci, którzy w międzyczasie wypadną, nie blokują; limit czasu →
 * ostrzeżenie, kogo zabrakło; spóźnieni startują, gdy skończą).
 */
export async function showSplashToAll(source) {
  if (!game.user.isGM) return;
  if (!sourcePayload(source)) return ui.notifications.warn(game.i18n.localize("SKETCHREVEAL.Macro.Missing"));
  const what = typeof source === "string" ? { presetId: source } : { ref: source };
  const id = foundry.utils.randomID();
  const expected = new Set(game.users.filter((u) => u.active && !isRecordingCamera(u)).map((u) => u.id));
  const run = { ready: new Set(), failed: new Set(), expected, wake: () => {}, heard: new Map() };
  runs.set(id, run);
  // klient, który wypadł (zamknął kartę) w trakcie, przestaje być oczekiwany
  const waiting = () => [...expected].filter((u) => game.users.get(u)?.active && !run.ready.has(u) && !run.failed.has(u));
  // F10: kogo czekamy naprawdę — bez milczących (po SILENT_DROP_MS) i ukrytych (HIDDEN_GRACE_MS po gotowości reszty)
  let t0 = 0, othersDoneAt = 0;
  const blocking = () => {
    const w = waiting();
    if (!t0) return w;
    const now = performance.now();
    const silent = (u) => !run.heard.has(u) && now - t0 >= SILENT_DROP_MS;
    const hidden = (u) => run.heard.get(u)?.visible === "hidden";
    const rest = w.filter((u) => !silent(u) && !hidden(u));
    if (rest.length) { othersDoneAt = 0; return w.filter((u) => !silent(u)); }
    othersDoneAt ||= now;
    return now - othersDoneAt >= HIDDEN_GRACE_MS ? [] : w.filter((u) => !silent(u));
  };
  const allDone = new Promise((res) => { run.wake = () => { if (!blocking().length) res(true); }; });
  const hooks = scope();
  hooks.on("sketchReveal.phase", (m) => {
    if (m?.id !== id || typeof m.userId !== "string" || !expected.has(m.userId)) return;
    run.heard.set(m.userId, { at: performance.now(), visible: m.visible });
  });
  let hud, ticker;
  const state = (phase, extra = {}) => sendPhase({ id, ...what, phase, ...extra });
  try {
    state("prepare");
    t0 = performance.now();
    hud = createSyncHud(expected, run);
    ticker = setInterval(() => run.wake(), 500);
    const done = await Promise.race([allDone, sleep(READY_TIMEOUT_MS).then(() => false)]);
    const late = waiting(); // done = nikt nie blokuje; ci, którzy jeszcze nie są gotowi, startują sami po „go”
    if (!done || late.length) {
      const names = late.map((u) => foundry.utils.escapeHTML(game.users.get(u)?.name ?? u)).join(", ");
      ui.notifications.warn(game.i18n.format("SKETCHREVEAL.Sync.Timeout", { names }));
      console.info(`${MODULE_ID} | start bez: ${late.map((u) => `${game.users.get(u)?.name ?? u} (${run.heard.has(u) ? run.heard.get(u).visible : "silent"})`).join(", ")} po ${Math.round(performance.now() - t0)} ms`);
    }
    const failed = [...run.failed].map((u) => game.users.get(u)?.name).filter(Boolean).map(foundry.utils.escapeHTML);
    if (failed.length) ui.notifications.warn(game.i18n.format("SKETCHREVEAL.Sync.Failed", { names: failed.join(", ") }));
    state("go", { startAt: epoch() + START_LEAD_MS });
  } catch (e) {
    console.error(`${MODULE_ID} | pokaż wszystkim`, e);
    try { state("close"); } catch { /* */ } // nie zostawiaj klientów za zasłoną po wyjątku
    throw e;
  } finally {
    clearInterval(ticker); hud?.dispose(); hooks.dispose();
    // wpis sesji żyje jeszcze przez okno startu: raporty „started”/tsync i własny start inicjatora go potrzebują
    setTimeout(() => runs.delete(id), START_LEAD_MS + 3000);
  }
}

/** GM: poproś wszystkich klientów o wstępne załadowanie obrazów (cache), bez pokazywania czegokolwiek. */
export function preloadForAll(urls) {
  busEmit({ action: "preload", urls });
  return preloadImages(urls);
}

/** GM: zamknij splash (i przejście) u wszystkich (faza przyjmowana tylko od GM-a). */
export function broadcastClose() {
  closeCurrent();
  sendPhase({ id: foundry.utils.randomID(), phase: "close" });
}

export function registerSocket() {
  // fazy splasha / przejścia: tylko od GM-a (nadawca od serwera); typy pól sprawdza onSplashState / clientGo
  busOn("splash", (msg, senderId) => { if (fromGM(senderId)) onSplashState(msg); });
  busOn("ready", (msg) => { if (typeof msg.id === "string" && runs.has(msg.id)) onReady(msg); });
  // synchronizacja zegara: inicjator odpowiada swoim czasem
  busOn("tsync", (msg) => { if (typeof msg.id === "string" && typeof msg.userId === "string" && typeof msg.page === "string" && runs.has(msg.id)) busEmit({ action: "tsync-r", id: msg.id, to: msg.userId, page: msg.page.slice(0, 64), c0: msg.c0, g: epoch() }); });
  busOn("tsync-r", (msg) => { if (typeof msg.id === "string") onTsyncReply(msg); });
  busOn("holding", (msg) => { if (typeof msg.id === "string") onHolding(msg); });
  busOn("preload", (msg) => { preloadImages(msg.urls); });
  // gniazdo nie jest uwierzytelnione: faza/userId nie-string wywaliłyby panel GM-a (phaseLabel → startsWith) co 500 ms
  busOn("phase", (msg) => { if (typeof msg.id === "string" && typeof msg.userId === "string" && typeof msg.phase === "string" && runs.has(msg.id)) Hooks.callAll("sketchReveal.phase", msg); });
  busListen();
}

/* ---- wspólny start przejść scen aktywowanych przez GM-a */
// Aktywacja sceny dociera do wszystkich klientów hookiem updateScene, ale każdy ładuje płótno we własnym tempie. Aktywujący GM
// (inicjator) czeka, aż każdy klient zgłosi „scena narysowana i przejście przygotowane”, i wysyła wspólny czas startu.
// Klient, który dołączył później albo nie widział aktywacji, nie czeka (gra od razu). Brak sygnału „tgo” → start po limicie.
const TRANSITION_SYNC_WAIT_MS = 60000;
const activations = new Map();           // sceneId → performance.now() ostatniej aktywacji widzianej przez TEN klient
const transitionGoWaiters = new Map();   // syncId → resolve(startAt)

/** Id sesji przejścia: wspólne dla wszystkich klientów (po scenie), bo każdy widzi aktywację w innym momencie. */
export const transitionSyncId = (sceneId) => `t:${sceneId}`;
const transitionGoSeen = new Map(); // syncId → startAt „tgo”, które dotarło, zanim klient zgłosił gotowość (np. po limicie czasu)

/** Hook updateScene (każdy klient): zapamiętaj, że scena została właśnie aktywowana. */
export function noteSceneActivation(sceneId) {
  activations.set(sceneId, performance.now());
  // „tgo” z POPRZEDNIEJ aktywacji tej sceny, którego ten klient nie zużył (nie grał przejścia) — inaczej przy tej
  // aktywacji wystartowałby od razu, nie czekając na wspólny start (syncId jest stały dla sceny).
  transitionGoSeen.delete(transitionSyncId(sceneId));
}

/* Inicjator wspólnego startu = STRONA, która wysłała aktywację, nie użytkownik (BH6-SR2): updateScene niesie tylko userId, więc
   ten sam GM z dwiema kartami (PC + tablet) uruchamiał dwie bariery — dwa „tgo” i odpowiedzi tsync z dwóch różnych zegarów
   u każdego klienta. preUpdateScene leci tylko u klienta, który woła update [K] (client-backend.mjs), więc tam znakujemy. */
const localActivations = new Map(); // sceneId → performance.now() aktywacji wysłanej z tej strony
const LOCAL_ACTIVATION_TTL_MS = 30000;
/** Hook preUpdateScene (tylko strona wołająca update): ta strona aktywuje scenę. */
export function noteLocalActivation(sceneId) { localActivations.set(sceneId, performance.now()); }
/** Hook updateScene: czy aktywację wysłała ta strona (zużywa znacznik). */
export function takeLocalActivation(sceneId) {
  const at = localActivations.get(sceneId);
  localActivations.delete(sceneId);
  return at !== undefined && performance.now() - at < LOCAL_ACTIVATION_TTL_MS;
}

/** Ten klient widział aktywację sceny w ciągu ostatnich 2 minut. Tylko sprawdza — wpis zużywa syncIdForScene. */
export function sawSceneActivation(sceneId) {
  const at = activations.get(sceneId);
  return at !== undefined && performance.now() - at < 120000;
}

/** syncId dla przejścia sceny, jeśli ten klient widział aktywację w ciągu ostatnich 2 minut; inaczej null (bez synchronizacji). */
export function syncIdForScene(sceneId) {
  const seen = sawSceneActivation(sceneId);
  activations.delete(sceneId);
  return seen ? transitionSyncId(sceneId) : null;
}

function reportTransitionReady(id) {
  const msg = { action: "ready", id, userId: game.user.id, ok: true };
  if (runs.has(id)) onReady(msg); else busEmit(msg);
}

/* Klient, który wstrzymuje rysowanie nowej sceny (holdTransition), ma w `viewedScene` wciąż starą — bez tego zgłoszenia
   bariera odliczałaby go po 5 s i wolniej przygotowujący się startowaliby osobno. */
function onHolding({ id, userId, on }) {
  const r = runs.get(id);
  if (!r?.holding || typeof userId !== "string" || !r.expected.has(userId)) return;
  if (on) r.holding.add(userId); else r.holding.delete(userId);
}
function reportHolding(id, on) {
  const msg = { action: "holding", id, userId: game.user.id, on };
  if (runs.has(id)) onHolding(msg); else busEmit(msg);
}

/** Klient: zgłoś gotowość, poczekaj na „tgo” i odczekaj do wspólnego czasu startu. */
async function transitionStart(id, isClosed) {
  let waiter = null;
  const session = tsyncSession.get(id);
  const startAt = await new Promise((resolve) => {
    if (transitionGoSeen.has(id)) { resolve(transitionGoSeen.get(id)); return; } // „tgo” już było
    const timer = setTimeout(() => resolve(null), TRANSITION_SYNC_WAIT_MS);
    // poprzednie czekanie na ten sam syncId (ponowna aktywacja sceny) kończy się bez startu — inaczej jego limit
    // usunąłby później oczekiwanie bieżącej sesji
    transitionGoWaiters.get(id)?.(null);
    waiter = (v) => { clearTimeout(timer); resolve(v); };
    transitionGoWaiters.set(id, waiter);
    reportTransitionReady(id);
  });
  if (!waiter || transitionGoWaiters.get(id) === waiter) { transitionGoWaiters.delete(id); transitionGoSeen.delete(id); }
  // scena aktywowana ponownie, zanim to czekanie się skończyło: różnica zegara należy już do nowego przejścia
  if (isClosed() || tsyncSession.get(id) !== session) return;
  const info = clockOffset.get(id);
  let delay = 0;
  if (typeof startAt === "number" && info && info.rtt < 1000) delay = Math.max(0, Math.min(5000, startAt - info.offset - epoch()));
  clockOffset.delete(id); tsyncPending.delete(id);
  if (delay > 0) await sleep(delay);
  // moment faktycznego startu (po odczekaniu) w zegarze GM-a — diagnostyka rozbieżności między klientami
  const msg = { action: "phase", id, userId: game.user.id, phase: "started", gmAt: epoch() + (info?.offset ?? 0), delay: Math.round(delay), rtt: Math.round(info?.rtt ?? -1) };
  if (runs.has(id)) Hooks.callAll("sketchReveal.phase", msg); else busEmit(msg);
}

/* ---- te same kroki dla przejść spoza RevealPlayer (gazeta: newspaper-play.mjs) */
/** Zacznij mierzyć różnicę zegara względem aktywującego GM-a (wołać, gdy klient wie, że zagra przejście z tym syncId). */
export function prepareTransitionSync(id) { syncClock(id); }
/** Zgłoś gotowość i poczekaj na wspólny czas startu (albo limit). `isClosed()` przerywa czekanie po stronie klienta. */
export function awaitTransitionGo(id, isClosed) { return transitionStart(id, isClosed); }
/** Klient bez efektu (np. brak zrzutu przy pierwszym wejściu): tylko zgłoś gotowość, żeby nie blokować bariery innych. */
export function transitionReadyOnly(id) { reportTransitionReady(id); }

/**
 * Inicjator (GM, który aktywował scenę): czeka na gotowość klientów oglądających tę scenę i wysyła wspólny start.
 * Klient, który nie ogląda tej sceny (inny widok) przestaje być oczekiwany po 5 s; limit całości 60 s.
 */
export async function runTransitionBarrier(sceneId, syncId) {
  const expected = new Set(game.users.filter((u) => u.active && !isRecordingCamera(u)).map((u) => u.id));
  const run = { ready: new Set(), failed: new Set(), holding: new Set(), expected, wake: () => {}, cancelled: false };
  // syncId jest stały dla sceny: ponowna aktywacja tej samej sceny, zanim poprzednia bariera skończyła, zastępuje ją
  // (stara nie może wysłać „tgo” nowej sesji ani usunąć jej wpisu)
  const prev = runs.get(syncId);
  if (prev && prev.cancel) prev.cancel();
  runs.set(syncId, run);
  syncClock(syncId); // inicjator: offset 0
  const t0 = performance.now();
  const stillWaiting = () => [...expected].filter((u) => {
    const user = game.users.get(u);
    if (!user?.active || run.ready.has(u)) return false;
    // inna scena albo żadna: klient bez płótna (tryb „no canvas”, gracz zablokowany przerwą techniczną) nigdy nie zgłosi gotowości
    if (performance.now() - t0 > 5000 && user.viewedScene !== sceneId && !run.holding.has(u)) return false;
    return true;
  });
  const allDone = new Promise((res) => {
    run.wake = () => { if (!stillWaiting().length) res(true); };
    run.cancel = () => { run.cancelled = true; res(false); };
  });
  const ticker = setInterval(() => run.wake(), 500);
  try {
    await Promise.race([allDone, sleep(TRANSITION_SYNC_WAIT_MS).then(() => false)]);
    if (run.cancelled) return;
    transitionGoSeen.delete(syncId);
    sendPhase({ id: syncId, phase: "tgo", startAt: epoch() + START_LEAD_MS });
  } finally {
    clearInterval(ticker);
    run.cancel = null;
    setTimeout(() => { if (runs.get(syncId) === run) runs.delete(syncId); }, run.cancelled ? 0 : START_LEAD_MS + 3000);
  }
}

export { sleep, READY_TIMEOUT_MS, syncClock, reportTransitionReady, transitionStart, reportHolding };
