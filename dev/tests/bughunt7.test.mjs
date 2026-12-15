// Bughunt 7 (2026-12-15): testy regresji synchronizacji bez przeglądarki.
//   node --test "dev/tests/*.test.mjs"   (z folderu modułu)
// - BH7-SR1: porzucone czekanie na „tgo” (scena B → C → B) nie kasuje różnicy zegara nowej aktywacji tej samej sceny.
import { test } from "node:test";
import assert from "node:assert/strict";

// timery modułu (limity 60–90 s) nie mogą trzymać procesu testów
const _st = globalThis.setTimeout, _si = globalThis.setInterval;
globalThis.setTimeout = (...a) => { const t = _st(...a); t?.unref?.(); return t; };

/* atrapy Foundry (tylko to, czego dotyka splash-sync) */
const hooks = new Map();
globalThis.Hooks = {
  on(name, fn) { if (!hooks.has(name)) hooks.set(name, []); hooks.get(name).push(fn); },
  once(name, fn) { this.on(name, fn); }, off() {}, callAll() {}, call() { return true; },
};
const sent = [];
let socketHandler = null;
const users = [{ id: "gm", isGM: true, active: true }, { id: "p1", isGM: false, active: true }];
Object.assign(users, { get: (id) => users.find((u) => u.id === id), activeGM: users[0] });
globalThis.game = {
  user: users[1], users, modules: new Map(), macros: [], scenes: [],
  settings: { get() {}, set: async () => {}, register() {}, registerMenu() {} },
  i18n: { localize: (k) => k, format: (k) => k, has: () => false },
  socket: { emit: (_ch, msg) => sent.push(msg), on: (_ch, fn) => { socketHandler = fn; } },
};
globalThis.foundry = {
  utils: { randomID: () => Math.random().toString(36).slice(2, 12), deepClone: (o) => structuredClone(o) },
  data: { fields: { BooleanField: class {} } },
  applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: (B) => class extends B {} } },
};
globalThis.CONFIG = { queries: {} };
globalThis.canvas = {};
globalThis.addEventListener ??= () => {};
globalThis.Worker = class { postMessage() {} terminate() {} };
globalThis.document = { createElement: () => ({ style: {} }), body: { append() {} }, addEventListener() {}, removeEventListener() {} };

const SS = await import("../../scripts/splash-sync.mjs");
SS.registerSocket();
assert.ok(socketHandler, "gniazdo modułu zarejestrowane");

const epoch = () => performance.timeOrigin + performance.now();
const deliver = (msg) => socketHandler(msg, "gm");
/** Odpowiedź inicjatora na ostatni ping tej karty: jego zegar `behind` ms wstecz. */
const replyTsync = (id, behind) => {
  const p = sent.filter((m) => m.action === "tsync" && m.id === id).at(-1);
  deliver({ action: "tsync-r", id, to: p.userId, page: p.page, c0: p.c0, g: epoch() - behind });
};

test("BH7-SR1: porzucone czekanie nie zabiera nowej aktywacji wspólnego startu", async () => {
  const keep = _si(() => {}, 1000);
  try {
    const id = "t:B";
    SS.prepareTransitionSync(id);                       // scena B: pierwsza aktywacja
    const first = SS.awaitTransitionGo(id, () => false); // czeka na „tgo” (GM czeka na wolnego gracza)
    SS.prepareTransitionSync(id);                        // B → C → B: nowa aktywacja tej samej sceny
    replyTsync(id, 400);
    const t0 = performance.now();
    const second = SS.awaitTransitionGo(id, () => false); // canvasReady nowej B
    await first;                                          // stare czekanie kończy się od razu
    deliver({ action: "splash", id, phase: "tgo", startAt: epoch() + 100 });
    await second;
    const waited = performance.now() - t0;
    assert.ok(waited >= 300, `wspólny start przeliczony zegarem inicjatora (czekał ${Math.round(waited)} ms)`);
  } finally { clearInterval(keep); }
});

test("BH7-SR1: porzucone czekanie nie zgłasza fazy „started” za nową aktywację", async () => {
  const keep = _si(() => {}, 1000);
  try {
    const id = "t:D";
    SS.prepareTransitionSync(id);
    const first = SS.awaitTransitionGo(id, () => false);
    SS.prepareTransitionSync(id);
    sent.length = 0;
    const second = SS.awaitTransitionGo(id, () => false);
    await first;
    assert.equal(sent.filter((m) => m.action === "phase").length, 0);
    deliver({ action: "splash", id, phase: "tgo", startAt: epoch() });
    await second;
    assert.equal(sent.filter((m) => m.action === "phase" && m.phase === "started").length, 1);
  } finally { clearInterval(keep); }
});
