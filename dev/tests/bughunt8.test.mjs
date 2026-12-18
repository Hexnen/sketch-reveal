// Bughunt 8 (2026-12-17): przejście wstrzymujące rysowanie nowej sceny (Canvas#draw).
//   node --test "dev/tests/*.test.mjs"   (z folderu modułu)
// - BH8-SR1: przerysowanie oglądanej sceny w trakcie wstrzymania nie gubi przełączenia na nową.
// - BH8-SR2: bariera GM-a nie odlicza po 5 s klienta, który jeszcze przygotowuje nową scenę.
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdingDraw, wrapView } from "../../scripts/draw-hold.mjs";

test("BH8-SR1: draw() oglądanej sceny nie porzuca wstrzymanej zmiany", async () => {
  const drawn = [];
  let viewed = { id: "A" }, release;
  const draw = holdingDraw(async (scene) => { drawn.push(scene?.id ?? "current"); }, {
    current: () => viewed,
    prepare: (scene) => (scene.id === "B" ? new Promise((r) => { release = r; }) : Promise.resolve()),
  });
  const toB = draw({ id: "B" });
  await draw();               // np. zmiana pogody na A
  await draw({ id: "A" });    // np. zmiana poziomu na A
  release(); await toB;
  assert.deepEqual(drawn, ["current", "A", "B"]);
});

test("BH8-SR1: nowsza zmiana sceny (także na pustą) porzuca wstrzymaną", async () => {
  for (const next of [{ id: "C" }, null]) {
    const drawn = [];
    let release;
    const draw = holdingDraw(async (scene) => { drawn.push(scene?.id ?? "blank"); }, {
      current: () => ({ id: "A" }),
      prepare: (scene) => (scene.id === "B" ? new Promise((r) => { release = r; }) : Promise.resolve()),
    });
    const toB = draw({ id: "B" });
    await draw(next);
    release(); await toB;
    assert.deepEqual(drawn, [next?.id ?? "blank"]);
  }
});

/* atrapy Foundry dla splash-sync (strona GM-a) */
const _st = globalThis.setTimeout;
globalThis.setTimeout = (...a) => { const t = _st(...a); t?.unref?.(); return t; };
globalThis.Hooks = { on() {}, once() {}, off() {}, callAll() {}, call: () => true };
const sent = [];
let socketHandler = null;
const users = [{ id: "gm", isGM: true, active: true, viewedScene: "B" }, { id: "p1", isGM: false, active: true, viewedScene: "A" }];
Object.assign(users, { get: (id) => users.find((u) => u.id === id), activeGM: users[0] });
globalThis.game = {
  user: users[0], users, modules: new Map(), scenes: [], settings: { get() {} }, i18n: { localize: (k) => k, has: () => false },
  socket: { emit: (_ch, msg) => sent.push(msg), on: (_ch, fn) => { socketHandler = fn; } },
};
globalThis.foundry = {
  utils: { randomID: () => "id", deepClone: (o) => structuredClone(o) },
  data: { fields: { BooleanField: class {} } },
  applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: (B) => class extends B {} } },
};
globalThis.CONFIG = { queries: {} };
globalThis.canvas = {};
globalThis.document = { createElement: () => ({ style: {} }), body: { append() {} }, addEventListener() {}, removeEventListener() {} };

test("BH8-SR2: klient wstrzymujący rysowanie zostaje w barierze; po porzuceniu już nie", async () => {
  const SS = await import("../../scripts/splash-sync.mjs");
  SS.registerSocket();
  const real = performance.now.bind(performance);
  let skew = 0;
  performance.now = () => real() + skew;
  const tick = () => new Promise((r) => _st(r, 700));
  const tgo = () => sent.filter((m) => m.action === "splash" && m.phase === "tgo").length;
  try {
    const barrier = SS.runTransitionBarrier("B", "t:B");
    socketHandler({ action: "holding", id: "t:B", userId: "p1", on: true }, "p1");
    SS.transitionReadyOnly("t:B");                 // GM gotowy
    skew = 6000; await tick();
    assert.equal(tgo(), 0, "p1 jeszcze przygotowuje — bez startu");
    socketHandler({ action: "holding", id: "t:B", userId: "p1", on: false }, "p1");
    await barrier;
    assert.equal(tgo(), 1);
  } finally { performance.now = real; }
});

// BH9W5: klient bez płótna (tryb „no canvas”, przerwa techniczna) nie ma viewedScene i nie wstrzymuje startu innych.
test("BH9W5: bariera przejścia nie czeka 60 s na klienta bez płótna", async () => {
  const SS = await import("../../scripts/splash-sync.mjs");
  const real = performance.now.bind(performance);
  let skew = 0;
  performance.now = () => real() + skew;
  const before = users[1].viewedScene;
  users[1].viewedScene = null;
  sent.length = 0;
  try {
    const barrier = SS.runTransitionBarrier("B", "t:B2");
    SS.transitionReadyOnly("t:B2");                // GM gotowy
    skew = 6000;
    const done = await Promise.race([barrier.then(() => true), new Promise((r) => _st(r, 1500, false))]);
    assert.equal(done, true, "start po 5 s");
    assert.equal(sent.filter((m) => m.action === "splash" && m.phase === "tgo").length, 1);
  } finally { performance.now = real; users[1].viewedScene = before; }
});

// BH8W2-SR1: Scene#view oglądanej sceny rdzeń załatwia bez draw() (płótno jeszcze na niej stoi), więc powrót
// do niej w czasie wstrzymania musi sam porzucić przełączenie.
test("BH8W2-SR1: powrót do oglądanej sceny porzuca wstrzymaną", async () => {
  const drawn = [];
  let release, left = 0;
  const draw = holdingDraw(async (scene) => { drawn.push(scene.id); }, {
    current: () => ({ id: "A" }),
    prepare: () => new Promise((r) => { release = r; }),
    abandoned: () => { left++; },
  });
  assert.equal(draw.abandon("A"), false);   // nic nie czeka
  const toB = draw({ id: "B" });
  assert.equal(draw.abandon("B"), false);   // view() sceny, na którą idziemy
  assert.equal(draw.abandon("A"), true);
  release(); await toB;
  assert.deepEqual(drawn, []);
  assert.equal(left, 1);
  const again = draw({ id: "B" });          // następne przełączenie działa jak zwykle
  release(); await again;
  assert.deepEqual(drawn, ["B"]);
  assert.equal(draw.abandon("A"), false);   // po narysowaniu nic nie czeka
});

// Bughunt 8 live: bezpośrednie nadpisanie Scene#view obok libWrappera innego modułu dawało ostrzeżenie o konflikcie.
test("BH8L-SR: view() opakowany przez libWrapper, gdy jest", () => {
  const calls = [], proto = { view(x) { return `view ${x}`; } }, original = proto.view;
  const draw = { abandon: (id) => calls.push(id) };
  let registered;
  wrapView("sketch-reveal", proto, draw, { register: (...a) => { registered = a; } });
  assert.equal(proto.view, original);
  assert.deepEqual([registered[0], registered[1], registered[3]], ["sketch-reveal", "CONFIG.Scene.documentClass.prototype.view", "WRAPPER"]);
  assert.equal(registered[2].call({ id: "A" }, original, 1), "view 1");
  wrapView("sketch-reveal", proto, draw, undefined);
  assert.equal(proto.view.call({ id: "B" }, 2), "view 2");
  assert.deepEqual(calls, ["A", "B"]);
});
