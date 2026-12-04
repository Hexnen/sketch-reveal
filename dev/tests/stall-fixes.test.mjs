// Testy jednostkowe poprawek przestojów wątku głównego (dev-shared/stall-audit-2026-12-03.md, sketch-reveal), bez przeglądarki:
//   node --test "dev/tests/*.test.mjs"   (z folderu modułu)
// - bitmapSafe: które pliki dostają bliźniaka ImageBitmap do uploadu (PNG bez alfy/profilu, prosty WebP bez alfy);
// - workerClient: leniwy start, odpowiedzi po id, limit czasu (+ onLate), awaria, zakończenie po bezczynności;
// - warmShaders: nagranie programów create() rdzenia na atrapie GL (bez kontekstu w wątku głównym), jedna partia do workera.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------- atrapa Worker */
class FakeWorker {
  static all = [];
  constructor(url, opts) { this.url = String(url); this.opts = opts; this.sent = []; this.terminated = false; FakeWorker.all.push(this); }
  postMessage(data, transfer) { this.sent.push({ data, transfer }); FakeWorker.onPost?.(this, data); }
  terminate() { this.terminated = true; }
  reply(data) { this.onmessage?.({ data }); }
}
globalThis.Worker = FakeWorker;
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } };
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });

/* ---------------------------------------------------------------- bitmapSafe */
const { bitmapSafe } = await import("../../scripts/player.mjs");
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const png = (colorType, chunks = []) => {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = [...be32(13), ...Buffer.from("IHDR"), ...be32(16), ...be32(16), 8, colorType, 0, 0, 0, 0, 0, 0, 0];
  const extra = chunks.flatMap((t) => [...be32(0), ...Buffer.from(t), 0, 0, 0, 0]);
  return new Blob([new Uint8Array([...sig, ...ihdr, ...extra, ...be32(0), ...Buffer.from("IDAT"), 0, 0, 0, 0])]);
};
const webp = (fourcc, body) => new Blob([new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP"), ...Buffer.from(fourcc), 0, 0, 0, 0, ...body])]);

test("bitmapSafe: PNG bez alfy i profilu tak; alfa, profil, JPEG nie", async () => {
  assert.equal(await bitmapSafe(png(2)), true);
  assert.equal(await bitmapSafe(png(6)), false);
  assert.equal(await bitmapSafe(png(4)), false);
  assert.equal(await bitmapSafe(png(2, ["iCCP"])), false);
  assert.equal(await bitmapSafe(png(2, ["tRNS"])), false);
  assert.equal(await bitmapSafe(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])])), false);
});

test("bitmapSafe: prosty WebP (VP8, VP8L bez alfy) tak; VP8L z alfą i VP8X nie", async () => {
  for (const set of ["ulica", "miasto", "baza"]) for (const k of ["sketch", "painted"]) {
    const b = new Blob([fs.readFileSync(path.join(ROOT, "samples", set, `${k}.webp`))]);
    assert.equal(await bitmapSafe(b), true, `${set}/${k}`);
  }
  assert.equal(await bitmapSafe(webp("VP8L", [0x2f, 0xff, 0xc3, 0x8e, 0x00])), true);
  assert.equal(await bitmapSafe(webp("VP8L", [0x2f, 0x3f, 0x00, 0x0f, 0x10])), false);
  assert.equal(await bitmapSafe(webp("VP8X", [0, 0, 0, 0, 0])), false);
});

/* ---------------------------------------------------------------- workerClient */
const { workerClient } = await import("../../scripts/fx/worker-client.mjs");

test("workerClient: leniwy start, odpowiedź po id, jeden worker na wiele wywołań", async () => {
  FakeWorker.all = [];
  const c = workerClient("x.mjs");
  assert.equal(FakeWorker.all.length, 0);
  const p1 = c.call({ a: 1 }), p2 = c.call({ a: 2 });
  const [w] = FakeWorker.all;
  assert.equal(FakeWorker.all.length, 1);
  assert.equal(w.opts.type, "module");
  const [m1, m2] = w.sent.map((s) => s.data);
  w.reply({ id: m2.id, v: "two" }); w.reply({ id: m1.id, v: "one" });
  assert.deepEqual([(await p1).v, (await p2).v], ["one", "two"]);
  assert.equal(w.terminated, false);
});

test("workerClient: limit czasu → {error: timeout}, spóźniona odpowiedź do onLate", async () => {
  FakeWorker.all = [];
  const late = [];
  const c = workerClient("x.mjs", { onLate: (d) => late.push(d) });
  const r = await c.call({ q: 1 }, [], 20);
  assert.equal(r.error, "timeout");
  const [w] = FakeWorker.all;
  w.reply({ id: w.sent[0].data.id, bitmap: "b" });
  assert.equal(late.length, 1);
});

test("workerClient: awaria workera kończy oczekujące i wyłącza klienta", async () => {
  FakeWorker.all = [];
  let failed = 0;
  const c = workerClient("x.mjs", { onFail: () => failed++ });
  const p = c.call({});
  FakeWorker.all[0].onerror({ message: "boom" });
  assert.equal((await p).error, "worker");
  assert.equal(failed, 1);
  assert.equal(c.available, false);
  assert.equal((await c.call({})).error, "worker");
  assert.equal(FakeWorker.all.length, 1);
});

test("workerClient: idleMs 0 kończy workera po ostatniej odpowiedzi; idleMs > 0 po bezczynności; needs", async () => {
  FakeWorker.all = [];
  const c0 = workerClient("x.mjs", { idleMs: 0 });
  const p = c0.call({});
  const w0 = FakeWorker.all[0];
  w0.reply({ id: w0.sent[0].data.id });
  await p;
  assert.equal(w0.terminated, true);
  const c1 = workerClient("y.mjs", { idleMs: 30 });
  const q = c1.call({});
  const w1 = FakeWorker.all[1];
  w1.reply({ id: w1.sent[0].data.id });
  await q;
  assert.equal(w1.terminated, false);
  await sleep(60);
  assert.equal(w1.terminated, true);
  assert.equal(workerClient("z.mjs", { needs: ["NoSuchCtor"] }).available, false);
});

/* ---------------------------------------------------------------- warmShaders */
test("warmShaders: programy create() nagrane bez GL, jedna partia (dedupe) do workera, rodzaj raz na sesję", async () => {
  // stałe WebGL2 potrzebne atrapie (w przeglądarce bierze je z prototypu WebGL2RenderingContext)
  globalThis.WebGL2RenderingContext = class {};
  Object.assign(globalThis.WebGL2RenderingContext.prototype, {
    VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, LINK_STATUS: 0x8b82, COMPILE_STATUS: 0x8b81, MAX_TEXTURE_SIZE: 0x0d33,
    TEXTURE_2D: 0x0de1, NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 0x8cd5, SIGNALED: 0x9119, ALREADY_SIGNALED: 0x911a,
  });
  globalThis.document ??= {};
  globalThis.document.createElement = (tag) => ({ tagName: tag, width: 0, height: 0, isConnected: false, addEventListener() {}, removeEventListener() {}, getContext: () => null });
  const posted = [];
  FakeWorker.all = [];
  FakeWorker.onPost = (w, data) => { posted.push(data); queueMicrotask(() => w.reply(data.limits ? { id: data.id, maxTex: 8192 } : { id: data.id, n: data.progs.length, ok: data.progs.length, ms: 1 })); };
  const SW = await import("../../scripts/fx/shader-warm.mjs");
  const ok = await SW.warmShaders(["spread", "spread", "strokes"], { now: true });
  assert.deepEqual(ok, [true, true]);
  assert.equal(posted.length, 1, "jedna partia");
  const progs = posted[0].progs;
  assert.ok(progs.length >= 2, `programy: ${progs.length}`);
  for (const p of progs) { assert.match(p.vs, /void\s+main/); assert.match(p.fs, /void\s+main/); }
  assert.equal(new Set(progs.map((p) => p.vs + p.fs)).size, progs.length, "bez powtórzeń");
  assert.equal(SW.stats.at(-1).progs, progs.length);
  await SW.warmShaders(["spread"], { now: true });
  assert.equal(posted.length, 1, "spread już rozgrzany");
  assert.equal(await SW.gpuMaxTextureSize(), 8192);
  // nakładka szkicu (faza „intro”): jej program też idzie partią do workera (stall-audit 2026-12-04: ~90 ms linku w wątku głównym)
  globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };
  const ok2 = await SW.warmShaders(["spread"], { intro: true, now: true });
  assert.deepEqual(ok2, [true, true]);
  assert.equal(posted.length, 3, "nowa partia tylko z nakładką szkicu (po zapytaniu o limit)");
  assert.ok(posted[2].progs.length === 1 && posted[2].progs.some((p) => /uSketch/.test(p.fs) && /uTarget/.test(p.fs)), "program nakładki szkicu (uSketch, uTarget)");
  // partia starsza niż STALE_MS: przy `now` powtarzana (rozgrzewki innych modułów wyrzucają programy z pamięci GPU); bez `now` nie
  const realNow = performance.now.bind(performance);
  performance.now = () => realNow() + 6000;
  try {
    await SW.warmShaders(["spread"], { intro: true });
    assert.equal(posted.length, 3, "bez now: bez powtórki");
    assert.deepEqual(await SW.warmShaders(["spread"], { intro: true, now: true }), [true, true]);
    assert.equal(posted.length, 4, "z now: jedna powtórna partia");
    assert.ok(posted[3].progs.some((p) => /uSketch/.test(p.fs)), "powtórka zawiera nakładkę szkicu");
    await SW.warmShaders(["spread"], { intro: true, now: true });
    assert.equal(posted.length, 4, "świeża partia nie jest powtarzana");
  } finally { delete performance.now; }
  FakeWorker.onPost = null;
});

/* ---------------------------------------------------------------- moinen-glwarm (rozgrzewka w workerze) */
test("moinen-glwarm: kopia w scripts/shared/glwarm zgodna z MANIFEST; worker rozgrzewki czeka na link przez linkDone biblioteki", async () => {
  const { spawnSync } = await import("node:child_process");
  const tool = path.resolve(ROOT, "../../dev-shared/moinen-glwarm/sync.mjs");
  assert.ok(fs.existsSync(tool), tool);
  const r = spawnSync(process.execPath, [tool, "--check", ROOT], { encoding: "utf8" });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  const src = fs.readFileSync(path.join(ROOT, "scripts/fx/shader-warm-worker.mjs"), "utf8");
  assert.match(src, /import \{ linkDone \} from "\.\.\/shared\/glwarm\/link\.mjs"/);
  assert.doesNotMatch(src, /COMPLETION_STATUS_KHR\)/, "bez własnej pętli odpytywania");
});
