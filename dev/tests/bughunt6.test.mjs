// Bughunt 6 (2026-12-15): testy regresji synchronizacji bez przeglądarki.
//   node --test "dev/tests/*.test.mjs"   (z folderu modułu)
// - BH6-SR1: odpowiedź tsync dla innej karty tego samego użytkownika nie może ustawić różnicy zegara tej karty;
// - BH6-SR2: barierę wspólnego startu przejścia uruchamia tylko karta, która wysłała aktywację (nie każda karta tego GM-a);
// - BH6-SR3: panorama zamknięta w trakcie pobierania warstwy nie zostawia żywego blob URL.
import { test } from "node:test";
import assert from "node:assert/strict";

// timery modułu (limity 60–90 s) nie mogą trzymać procesu testów
const _st = globalThis.setTimeout, _si = globalThis.setInterval;
globalThis.setTimeout = (...a) => { const t = _st(...a); t?.unref?.(); return t; };
globalThis.setInterval = (...a) => { const t = _si(...a); t?.unref?.(); return t; };

/* ---------------------------------------------------------------- atrapy Foundry */
const hooks = new Map(); // nazwa → [fn]
globalThis.Hooks = {
  on(name, fn) { if (!hooks.has(name)) hooks.set(name, []); hooks.get(name).push(fn); return hooks.get(name).length; },
  once(name, fn) { return this.on(name, fn); },
  off() {}, callAll() {}, call() { return true; },
};
const fire = (name, ...args) => { for (const fn of hooks.get(name) ?? []) fn(...args); };

const users = [{ id: "gm", isGM: true, active: true, name: "GM" }, { id: "p1", isGM: false, active: true, name: "P1" }];
Object.assign(users, { get: (id) => users.find((u) => u.id === id), activeGM: users[0] });
const sent = [];
let socketHandler = null;
globalThis.game = {
  user: users[0], users, modules: new Map([["sketch-reveal", { id: "sketch-reveal", active: true }]]), macros: [],
  settings: { get() {}, set: async () => {}, register() {}, registerMenu() {} },
  i18n: { localize: (k) => k, format: (k) => k, has: () => false },
  socket: { emit: (_ch, msg) => sent.push(msg), on: (_ch, fn) => { socketHandler = fn; } },
  scenes: [],
};
globalThis.foundry = {
  utils: { randomID: () => Math.random().toString(36).slice(2, 12), deepClone: (o) => structuredClone(o), escapeHTML: (s) => String(s) },
  data: { fields: { BooleanField: class {} } },
  applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: (B) => class extends B {} } },
};
globalThis.CONFIG = { queries: {} };
globalThis.canvas = {};
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.Worker = class { postMessage() {} terminate() {} };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.document = {
  createElement: () => ({ style: { setProperty() {} }, append() {}, addEventListener() {}, classList: { add() {}, remove() {}, contains: () => false } }),
  body: { append() {} }, addEventListener() {}, removeEventListener() {}, visibilityState: "visible",
};

await import("../../scripts/main.mjs"); // hooki modułu (life) w atrapie Hooks
const SS = await import("../../scripts/splash-sync.mjs");
fire("ready"); // registerSocket → game.socket.on
assert.ok(socketHandler, "gniazdo modułu zarejestrowane");

const epoch = () => performance.timeOrigin + performance.now();
const deliver = (msg, senderId = "gm") => socketHandler(msg, senderId);
const sleep = (ms) => new Promise((r) => _st(r, ms));

/* ---------------------------------------------------------------- BH6-SR1 */
test("BH6-SR1: inicjator odsyła tsync z id strony nadawcy", async () => {
  sent.length = 0;
  // inicjator: trwająca bariera (gracz p1 jeszcze niegotowy)
  SS.runTransitionBarrier("S1", "t:S1").catch(() => {});
  deliver({ action: "tsync", id: "t:S1", userId: "p1", page: "page-x", c0: 123 }, "p1");
  const r = sent.find((m) => m.action === "tsync-r" && m.id === "t:S1");
  assert.ok(r, "odpowiedź tsync");
  assert.equal(r.to, "p1");
  assert.equal(r.page, "page-x");
});

test("BH6-SR1: odpowiedź tsync dla drugiej karty tego samego użytkownika nie przesuwa startu tej karty", async () => {
  sent.length = 0;
  SS.prepareTransitionSync("t:S2");
  const ping = sent.find((m) => m.action === "tsync" && m.id === "t:S2");
  assert.ok(ping, "ta karta wysłała tsync");
  // odpowiedź na ping DRUGIEJ karty tego użytkownika (inny komputer: zegar inicjatora widziany 1,5 s wstecz)
  deliver({ action: "tsync-r", id: "t:S2", to: game.user.id, page: "sibling-page", c0: epoch() - 5, g: epoch() - 1500 });
  deliver({ action: "splash", id: "t:S2", phase: "tgo", startAt: epoch() + 150 });
  const t0 = performance.now();
  const keep = _si(() => {}, 1000);
  try { await SS.awaitTransitionGo("t:S2", () => false); } finally { clearInterval(keep); }
  const waited = performance.now() - t0;
  assert.ok(waited < 800, `start nie może czekać na cudzą różnicę zegara (czekał ${Math.round(waited)} ms)`);
});

test("BH6-SR1: własna odpowiedź tsync nadal ustawia wspólny start", async () => {
  sent.length = 0;
  SS.prepareTransitionSync("t:S3");
  const ping = sent.find((m) => m.action === "tsync" && m.id === "t:S3");
  // inicjator odsyła (jak busOn("tsync")): pola z pingu, swój zegar 400 ms wstecz
  deliver({ action: "tsync-r", id: ping.id, to: ping.userId, page: ping.page, c0: ping.c0, g: epoch() - 400 });
  deliver({ action: "splash", id: "t:S3", phase: "tgo", startAt: epoch() + 100 });
  const t0 = performance.now();
  const keep = _si(() => {}, 1000); // timery modułu są unref — test sam trzyma proces przy życiu na czas czekania
  try { await SS.awaitTransitionGo("t:S3", () => false); } finally { clearInterval(keep); }
  const waited = performance.now() - t0;
  assert.ok(waited >= 300, `wspólny start przeliczony zegarem inicjatora (czekał ${Math.round(waited)} ms)`);
});

/* ---------------------------------------------------------------- BH6-SR2 */
const sceneOf = (id) => ({ id, active: true, flags: { "sketch-reveal": { enabled: true, presetId: "builtin-miasto" } } });
const barrierRuns = (syncId) => {
  sent.length = 0;
  deliver({ action: "tsync", id: syncId, userId: "p1", page: "probe", c0: 1 }, "p1");
  return sent.some((m) => m.action === "tsync-r" && m.id === syncId);
};

test("BH6-SR2: druga karta tego samego GM-a (bez wysłania aktywacji) nie uruchamia bariery", () => {
  const scene = sceneOf("B1");
  // updateScene dociera do każdej karty z userId aktywującego GM-a; ta karta NIE wołała update (brak preUpdateScene)
  fire("updateScene", scene, { active: true }, {}, "gm");
  assert.equal(barrierRuns("t:B1"), false, "bariera tylko u strony, która aktywowała");
});

test("BH6-SR2: karta, która wysłała aktywację, uruchamia barierę", () => {
  const scene = sceneOf("A1");
  fire("preUpdateScene", scene, { active: true }, {}, "gm");
  fire("updateScene", scene, { active: true }, {}, "gm");
  assert.equal(barrierRuns("t:A1"), true);
});

test("BH6-SR2: znacznik aktywacji jest jednorazowy", () => {
  SS.noteLocalActivation("C1");
  assert.equal(SS.takeLocalActivation("C1"), true);
  assert.equal(SS.takeLocalActivation("C1"), false);
  assert.equal(SS.takeLocalActivation("never"), false);
});

/* ---------------------------------------------------------------- BH6-SR3 */
test("BH6-SR3: PanoramaPlayer zamknięty w trakcie pobierania nie zostawia blob URL", async () => {
  const { PanoramaPlayer } = await import("../../scripts/panorama-play.mjs");
  let release;
  const gate = new Promise((r) => { release = r; });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { await gate; return { ok: true, headers: { get: () => "image/webp" }, arrayBuffer: async () => new ArrayBuffer(8) }; };
  const live = new Set();
  const { createObjectURL: c0, revokeObjectURL: r0 } = URL;
  URL.createObjectURL = (b) => { const u = c0(b); live.add(u); return u; };
  URL.revokeObjectURL = (u) => { live.delete(u); r0(u); };
  globalThis.Image ??= class { decode() { return Promise.resolve(); } };
  try {
    // bez konstruktora (efekt panoramy potrzebuje DOM): stan jak po `new`, efekt-atrapa
    const p = Object.create(PanoramaPlayer.prototype);
    Object.assign(p, { urls: [], fx: { dispose() {} } });
    const loading = p._load("worlds/x/layer-unique-sr3.webp").catch(() => null);
    await sleep(5);
    p.dispose();      // Esc / „Zamknij u wszystkich” w trakcie pobierania
    release();
    await loading;
    assert.equal(live.size, 0, "żaden blob URL nie przeżył zamknięcia");
  } finally {
    globalThis.fetch = origFetch; URL.createObjectURL = c0; URL.revokeObjectURL = r0;
  }
});

await sleep(0);
