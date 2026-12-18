// Bughunt 9 (2026-12-18): przejście wstrzymujące rysowanie nowej sceny.
//   node --test "dev/tests/*.test.mjs"   (z folderu modułu)
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdingDraw, wrapView } from "../../scripts/draw-hold.mjs";

/* płótno jak w rdzeniu: draw() czyta poziom z `_viewOptions` */
function rig({ gone } = {}) {
  const drawn = [], state = { left: 0 };
  const A = { id: "A", levels: new Set(["a1", "a2"]) };
  const cv = { _viewOptions: {}, level: { id: "a2" } };
  const draw = holdingDraw(async function (scene = A) { drawn.push([scene.id, this._viewOptions.level]); }, {
    current: () => A,
    prepare: () => new Promise((r) => { state.release = r; }),
    abandoned: () => { state.left++; },
    gone,
  });
  return { A, cv, draw, drawn, state };
}

test("BH9-SR1: przerysowanie oglądanej sceny w trakcie wstrzymania nie bierze poziomu czekającej", async () => {
  const { cv, draw, drawn, state } = rig();
  cv._viewOptions = { level: "b7" };              // view({level}) sceny B
  const toB = draw.call(cv, { id: "B" });
  await draw.call(cv);                            // pogoda na A
  state.release(); await toB;
  assert.deepEqual(drawn, [["A", "a2"], ["B", "b7"]]);
});

test("BH9-SR1: po powrocie na oglądaną scenę opcje czekającej nie zostają w płótnie", async () => {
  const { cv, draw, state } = rig();
  cv._viewOptions = { level: "b7" };
  const toB = draw.call(cv, { id: "B" });
  draw.abandon("A");
  state.release(); await toB;
  assert.deepEqual(cv._viewOptions, { level: "a2" });
});

test("BH9-SR2: żeton, który sam zmienia poziom, nie porzuca wstrzymanej sceny", async () => {
  const { A, cv, draw, drawn, state } = rig();
  const proto = { view() {} };
  wrapView("sketch-reveal", proto, draw, undefined);
  const toB = draw.call(cv, { id: "B" });
  cv._viewOptions = { level: "a1", controlledTokens: ["t"] };
  proto.view.call(A, cv._viewOptions);            // rdzeń: schody
  await draw.call(cv, A);
  state.release(); await toB;
  assert.deepEqual(drawn, [["A", "a1"], ["B", undefined]]);
  assert.equal(state.left, 0);
});

test("BH9-SR3: scena usunięta w trakcie przygotowania nie jest rysowana", async () => {
  let deleted = false;
  const { cv, draw, drawn, state } = rig({ gone: () => deleted });
  const toB = draw.call(cv, { id: "B" });
  deleted = true;
  state.release(); await toB;
  assert.deepEqual(drawn, []);
  assert.equal(state.left, 1);
});
