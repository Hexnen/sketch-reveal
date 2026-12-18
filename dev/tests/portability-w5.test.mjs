// Portability (wave 9, round 5): a picture stored as a full URL (S3, Forge, external host) is fetched from that URL.
//   node --test "dev/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";

const seen = [];
const api = { apiVersion: 1, generateImage() {}, estimateGeneration() {}, registerImageType() {} };
globalThis.game = { user: { isGM: true }, modules: { get: () => ({ active: true, api }) }, i18n: { localize: (k) => k, format: (k) => k }, world: { id: "w" } };
globalThis.foundry = { utils: { getRoute: (p) => "/vtt/" + p.replace(/^\/+|\/+$/g, ""), escapeHTML: (s) => s }, applications: { api: {} } };
globalThis.ui = { notifications: { warn() {}, error() {}, info() {} } };
globalThis.fetch = async (url) => { seen.push(url); return { ok: false }; };

const { registerAiTypes, aiGenerateSketch } = await import("../../scripts/ai-image.mjs");

test("the aspect of a painted picture is read from its own URL, a Data path goes through the route prefix", async () => {
  assert.equal(registerAiTypes(api), true);
  const warn = console.warn, error = console.error;
  console.warn = console.error = () => {};                 // the dialog is not stubbed: the call ends right after the read
  try {
    await aiGenerateSketch({ name: "a", painted: "https://bucket.example/worlds/w/a.webp" });
    await aiGenerateSketch({ name: "b", painted: "worlds/w/b.webp" });
  } finally { console.warn = warn; console.error = error; }
  assert.deepEqual(seen, ["https://bucket.example/worlds/w/a.webp", "/vtt/worlds/w/b.webp"]);
});
